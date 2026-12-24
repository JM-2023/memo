// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { PasscodePane } from "../src/components/settings/PasscodePane";
import { LoginScreen } from "../src/components/LoginScreen";
import { TipProvider } from "../src/components/Tip";
import { ApiError, AuthRequiredError } from "../src/lib/api";
import { defaultLanguage, LanguageProvider } from "../src/lib/i18n";
import type { Memo } from "../src/lib/types";
import { InSettings } from "./inSettings";

const mocks = vi.hoisted(() => ({
  getAuthStatus: vi.fn(),
  bootstrap: vi.fn(),
  syncSince: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  verifyPasscode: vi.fn(),
  changePassword: vi.fn(),
  updateMemo: vi.fn(),
  createMemo: vi.fn(),
  clearLocalDeviceData: vi.fn(async () => undefined),
  forgetCacheKey: vi.fn(),
  syncOptions: null as null | { onAuthLost: (revoked: boolean) => void },
  syncApi: {
    setCursor: vi.fn(),
    setSyncEpoch: vi.fn(),
    runSync: vi.fn(async () => undefined),
    notifyPeers: vi.fn(),
    notifyLogout: vi.fn(),
    status: { online: true, degraded: false },
    retryNow: vi.fn()
  }
}));

vi.mock("../src/lib/api", async () => {
  const actual = await vi.importActual<typeof import("../src/lib/api")>("../src/lib/api");
  return {
    ...actual,
    getAuthStatus: mocks.getAuthStatus,
    bootstrap: mocks.bootstrap,
    syncSince: mocks.syncSince,
    login: mocks.login,
    logout: mocks.logout,
    verifyPasscode: mocks.verifyPasscode,
    changePassword: mocks.changePassword,
    updateMemo: mocks.updateMemo,
    createMemo: mocks.createMemo
  };
});

vi.mock("../src/lib/cache", () => ({
  adoptCacheKey: vi.fn(),
  forgetCacheKey: mocks.forgetCacheKey,
  invalidateSnapshot: vi.fn(async () => undefined),
  openSnapshot: vi.fn(async () => null),
  readSealedSnapshot: vi.fn(async () => null),
  saveSnapshot: vi.fn(async () => undefined)
}));

vi.mock("../src/lib/logoutCleanup", () => ({ clearLocalDeviceData: mocks.clearLocalDeviceData }));

vi.mock("../src/lib/useSync", () => ({
  useSync: (options: { onAuthLost: (revoked: boolean) => void }) => {
    mocks.syncOptions = options;
    return mocks.syncApi;
  }
}));

function Providers({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <TipProvider>{children}</TipProvider>
    </LanguageProvider>
  );
}

function memo(index: number): Memo {
  const timestamp = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
  return {
    id: `memo-${index}`,
    content: `memo-${index} original`,
    createdAt: timestamp,
    updatedAt: timestamp,
    pinnedAt: null,
    deletedAt: null,
    seq: index + 1,
    images: []
  };
}

function stubMatchMedia(finePointer = false) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion") || (finePointer && query.includes("pointer: fine")),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
}

beforeEach(() => {
  localStorage.clear();
  mocks.getAuthStatus.mockResolvedValue({ needsSetup: false, setupAllowed: true });
  mocks.bootstrap.mockResolvedValue({
    memos: [memo(0), memo(1)],
    tags: [],
    cursor: 2,
    syncEpoch: "epoch-a",
    serverTime: "2026-01-01T00:02:00.000Z",
    hasMore: false,
    nextAfter: null
  });
  mocks.syncSince.mockResolvedValue({ memos: [], purged: [], tags: [], cursor: 2, syncEpoch: "epoch-a", serverTime: "2026-01-01T00:02:00.000Z" });
  mocks.login.mockResolvedValue({ mode: "active" });
  mocks.logout.mockResolvedValue({ ok: true });
  stubMatchMedia();
  Object.defineProperty(window, "scrollTo", { configurable: true, value: vi.fn() });
  Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: vi.fn(() => []) });
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 20, 20)] as unknown as DOMRectList);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
      readonly root = null;
      readonly rootMargin = "0px";
      readonly thresholds = [0];
    }
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
});

afterEach(() => {
  cleanup();
  delete (Element.prototype as Element & { getAnimations?: () => Animation[] }).getAnimations;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function renderReadyApp() {
  render(
    <Providers>
      <App />
    </Providers>
  );
  await screen.findByText("memo-1 original");
}

function composer(): HTMLTextAreaElement {
  const field = document.querySelector<HTMLTextAreaElement>(".composer textarea");
  if (!field) throw new Error("Composer is not rendered");
  return field;
}

async function signInAgain(user: ReturnType<typeof userEvent.setup>, confirmLabel = "Unlock") {
  await screen.findByRole("button", { name: confirmLabel });
  await user.keyboard("2468{Enter}");
  await screen.findByText("memo-0 original");
}

describe("losing the session mid-use", () => {
  it("treats plain expiry like a cold start and gives the unsent drafts back after sign-in", async () => {
    const user = userEvent.setup();
    await renderReadyApp();

    await user.type(composer(), "unsent thought");
    const card = screen.getByText("memo-1 original").closest("article")!;
    await user.click(within(card).getByRole("button", { name: /^Memo actions/ }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    const edit = await within(card).findByRole("combobox");
    await user.clear(edit);
    await user.type(edit, "half-finished edit");

    act(() => mocks.syncOptions!.onAuthLost(false));

    expect(await screen.findByText("Your session has expired. Enter your passcode again.", { selector: ".toast *" })).not.toBeNull();
    expect(mocks.forgetCacheKey).toHaveBeenCalled();
    expect(mocks.clearLocalDeviceData).not.toHaveBeenCalled();

    await signInAgain(user);
    expect(mocks.login).toHaveBeenCalledWith("2468", "notebook");
    expect(composer().value).toBe("unsent thought");
    const resumed = document.querySelector<HTMLTextAreaElement>(".editor-edit textarea");
    expect(resumed?.value).toBe("half-finished edit");
  });

  it("resumes an edit on its original base, so a change made elsewhere meanwhile still raises the conflict", async () => {
    const user = userEvent.setup();
    await renderReadyApp();

    const card = screen.getByText("memo-1 original").closest("article")!;
    await user.click(within(card).getByRole("button", { name: /^Memo actions/ }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    const edit = await within(card).findByRole("combobox");
    await user.clear(edit);
    await user.type(edit, "half-finished edit");

    act(() => mocks.syncOptions!.onAuthLost(false));
    await screen.findByText("Your session has expired. Enter your passcode again.", { selector: ".toast *" });

    // Another device saved memo-1 while this one sat at the gate.
    mocks.bootstrap.mockResolvedValueOnce({
      memos: [memo(0), { ...memo(1), content: "memo-1 changed elsewhere", seq: 9 }],
      tags: [],
      cursor: 9,
      syncEpoch: "epoch-a",
      serverTime: "2026-01-01T00:09:00.000Z",
      hasMore: false,
      nextAfter: null
    });
    await signInAgain(user);

    expect(await screen.findByText(/This memo changed elsewhere\. Your draft is preserved/, { selector: ".editor-conflict p" })).not.toBeNull();
    const resumed = document.querySelector<HTMLTextAreaElement>(".editor-edit textarea")!;
    expect(resumed.value).toBe("half-finished edit");

    // Nothing goes out over the other device's change until the owner says so.
    const editor = resumed.closest(".editor-edit") as HTMLElement;
    const save = within(editor).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.click(save);
    expect(mocks.updateMemo).not.toHaveBeenCalled();

    // Keeping the draft rebases it on the newer version, on purpose.
    mocks.updateMemo.mockResolvedValueOnce({ memo: { ...memo(1), content: "half-finished edit", seq: 10 } });
    await user.click(within(editor).getByRole("button", { name: "Keep my draft and continue" }));
    await user.click(within(editor).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.updateMemo).toHaveBeenCalledTimes(1));
    expect(mocks.updateMemo.mock.calls[0][0]).toBe("memo-1");
    expect(mocks.updateMemo.mock.calls[0][1]).toMatchObject({ content: "half-finished edit", expectedSeq: 9 });
  });

  it("clears the device only when the session was revoked, and keeps the language", async () => {
    const user = userEvent.setup();
    localStorage.setItem("memo:language", "zh-CN");
    await renderReadyApp();
    await user.type(composer(), "草稿");

    act(() => mocks.syncOptions!.onAuthLost(true));

    expect(await screen.findByText("密码已更改，请输入新密码继续", { selector: ".toast *" })).not.toBeNull();
    expect(mocks.clearLocalDeviceData).toHaveBeenCalledTimes(1);
    expect(document.documentElement.lang).toBe("zh-CN");

    await signInAgain(user, "解锁");
    expect(composer().value).toBe("草稿");
  });
});

describe("logging out", () => {
  it("asks first and names what the device forgets", async () => {
    const user = userEvent.setup();
    await renderReadyApp();

    await user.click(screen.getByRole("button", { name: /My MEMO/ }));
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));
    const dialog = await screen.findByRole("dialog", { name: "Log out of this device?" });
    expect(dialog.textContent).toContain("saved filters");
    expect(dialog.textContent).toContain("semantic search model stay");
    expect(mocks.logout).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Log out" }));
    await waitFor(() => expect(mocks.logout).toHaveBeenCalledTimes(1));
    expect(mocks.clearLocalDeviceData).toHaveBeenCalledTimes(1);
    await screen.findByRole("button", { name: "Unlock" });
  });

  it("takes a send turned away as the session ends for the logout it is, not an expiry", async () => {
    let turnAway: () => void = () => undefined;
    mocks.createMemo.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          turnAway = () => reject(new AuthRequiredError());
        })
    );
    let confirmLogout: () => void = () => undefined;
    mocks.logout.mockImplementation(
      () =>
        new Promise((resolve) => {
          confirmLogout = () => resolve({ ok: true });
        })
    );
    const user = userEvent.setup();
    await renderReadyApp();
    await user.type(composer(), "last words");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(mocks.createMemo).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole("button", { name: /My MEMO/ }));
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));
    const dialog = await screen.findByRole("dialog", { name: "Log out of this device?" });
    await user.click(within(dialog).getByRole("button", { name: "Log out" }));
    await waitFor(() => expect(mocks.logout).toHaveBeenCalledTimes(1));
    await act(async () => turnAway());
    await act(async () => confirmLogout());
    await screen.findByRole("button", { name: "Unlock" });
    expect(screen.queryByText(/session has expired/)).toBeNull();
    expect(mocks.createMemo).toHaveBeenCalledTimes(1);
  });
});

function renderGate(props: Partial<Parameters<typeof LoginScreen>[0]> = {}) {
  const onLogin = vi.fn(async (_passcode: string) => undefined);
  const onSetup = vi.fn(async (_passcode: string) => undefined);
  render(
    <Providers>
      <LoginScreen needsSetup={false} onLogin={onLogin} onSetup={onSetup} {...props} />
    </Providers>
  );
  return { onLogin: props.onLogin ?? onLogin, onSetup: props.onSetup ?? onSetup, field: screen.getByLabelText("Passcode") as HTMLInputElement };
}

describe("the gate while the upgrade is under way", () => {
  it("asks for the new passcode, and for the old one only when told so", async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn(async () => undefined);
    renderGate({ upgrading: true, onLogin });
    expect(screen.getByText("Encryption isn’t finished yet. Enter the new passcode to continue.")).not.toBeNull();
    await user.keyboard("brand-new-1{Enter}");
    await waitFor(() => expect(onLogin).toHaveBeenLastCalledWith("brand-new-1", "notebook"));

    await user.click(await screen.findByRole("button", { name: "Use the old passcode" }));
    expect(screen.getByText("Enter the passcode from before the encryption.")).not.toBeNull();
    const field = screen.getByLabelText("Passcode") as HTMLInputElement;
    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
    await user.keyboard("2468{Enter}");
    await waitFor(() => expect(onLogin).toHaveBeenLastCalledWith("2468", "previous"));
  });

  it("notices that another device began or finished it, and says which passcode it wants now", async () => {
    mocks.bootstrap.mockRejectedValue(new AuthRequiredError());
    mocks.getAuthStatus.mockResolvedValue({ needsSetup: false, setupAllowed: true, mode: "legacy" });
    const user = userEvent.setup();
    render(
      <Providers>
        <App />
      </Providers>
    );
    const field = await screen.findByLabelText("Passcode");
    expect(screen.queryByRole("button", { name: "Use the old passcode" })).toBeNull();

    mocks.getAuthStatus.mockResolvedValue({ needsSetup: false, setupAllowed: true, mode: "migrating" });
    mocks.login.mockRejectedValueOnce(new ApiError("INVALID_LOGIN", 401, "Invalid login"));
    await user.type(field, "2468{Enter}");
    expect(await screen.findByText("Encryption has already begun. Continue with the new passcode chosen then.")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Use the old passcode" })).not.toBeNull();

    mocks.getAuthStatus.mockResolvedValue({ needsSetup: false, setupAllowed: true, mode: "active" });
    mocks.login.mockRejectedValueOnce(new ApiError("INVALID_LOGIN", 401, "Invalid login"));
    await user.keyboard("2468{Enter}");
    expect(await screen.findByText("Your notebook is encrypted now. Sign in with the new passcode chosen for it.")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Use the old passcode" })).toBeNull();
    expect(screen.getByRole("button", { name: "Forgot passcode?" })).not.toBeNull();
  });
});

describe("passcode entry", () => {
  it("takes letters, symbols and a password manager's fill, on a full keyboard", async () => {
    const { onLogin, field } = renderGate();
    expect(field.getAttribute("type")).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("current-password");
    expect(field.hasAttribute("inputmode")).toBe(false);
    expect(document.activeElement).toBe(field);
    expect((screen.getByRole("button", { name: "Unlock" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(field, { target: { value: "Memo-2026-x!" } });
    expect((screen.getByRole("button", { name: "Unlock" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.submit(field.form!);
    await waitFor(() => expect(onLogin).toHaveBeenCalledWith("Memo-2026-x!", "notebook"));
  });

  it("says a passcode was refused, and selects it so the next key replaces it", async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn(async () => {
      throw new ApiError("INVALID_LOGIN", 401, "Invalid login");
    });
    const { field } = renderGate({ onLogin });

    await user.type(field, "abcd{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Incorrect passcode. Please try again.");
    expect(alert.getAttribute("aria-live")).toBe("assertive");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 4]);

    await user.keyboard("x");
    expect(field.value).toBe("x");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field.hasAttribute("aria-invalid")).toBe(false);
  });

  it("shows and hides the passcode without leaving the field", async () => {
    const user = userEvent.setup();
    const { field } = renderGate();
    await user.type(field, "Secret1");
    const toggle = screen.getByRole("button", { name: "Show passcode" });
    await user.click(toggle);
    expect(field.getAttribute("type")).toBe("text");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(field);
    await user.click(toggle);
    expect(field.getAttribute("type")).toBe("password");
  });

  it("warns while Caps Lock is on", () => {
    const { field } = renderGate();
    fireEvent.keyDown(field, { key: "A", modifierCapsLock: true });
    expect(screen.getByRole("status").textContent).toBe("Caps Lock is on.");
    fireEvent.keyUp(field, { key: "CapsLock", modifierCapsLock: false });
    expect(screen.getByRole("status").textContent).toBe("Enter your passcode to unlock your memos.");
  });

  it("sets up a first passcode with letters, refusing spaces and asking twice", async () => {
    const user = userEvent.setup();
    const { onSetup, field } = renderGate({ needsSetup: true });
    expect(screen.getByRole("status").textContent).toBe("10–64 letters, digits or symbols, not digits alone. Case-sensitive.");
    expect(field.getAttribute("autocomplete")).toBe("new-password");

    await user.type(field, "ab cd{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Passcodes can’t contain spaces.");
    expect(screen.getByRole("heading", { name: "Create an access passcode" })).not.toBeNull();

    await user.keyboard("Memo-2026-x{Enter}");
    expect(await screen.findByRole("heading", { name: "Enter it again to confirm" })).not.toBeNull();
    expect(field.value).toBe("");
    await user.keyboard("memo-2026-x{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("The passcodes didn’t match. Start again.");
    expect(screen.getByRole("heading", { name: "Create an access passcode" })).not.toBeNull();
    expect(onSetup).not.toHaveBeenCalled();

    await user.keyboard("Memo-2026-x{Enter}");
    await screen.findByRole("heading", { name: "Enter it again to confirm" });
    await user.keyboard("Memo-2026-x{Enter}");

    // The recovery code comes before anything is created: it is the only way back in.
    expect(await screen.findByRole("heading", { name: "Save your recovery code" })).not.toBeNull();
    const code = screen.getByLabelText("Recovery code").textContent ?? "";
    expect(code).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
    expect(onSetup).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "I’ve saved it" }));
    expect(onSetup.mock.calls).toEqual([["Memo-2026-x", code]]);
  });

  it("refuses a first passcode of digits alone, or a short one", async () => {
    const user = userEvent.setup();
    const { onSetup, field } = renderGate({ needsSetup: true });
    await user.type(field, "Memo-2026{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Use at least 10 characters.");
    await user.keyboard("1234567890{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Digits alone are too easy to guess. Add letters or symbols.");
    expect(onSetup).not.toHaveBeenCalled();
  });

  it("resets a forgotten passcode with the recovery code, checked before a new one is asked for", async () => {
    const user = userEvent.setup();
    const onRecover = vi.fn(async (_code: string, _passcode?: string) => undefined);
    onRecover.mockRejectedValueOnce(new ApiError("RECOVERY_CODE_WRONG", 401, "Wrong recovery code"));
    renderGate({ onRecover });
    await user.click(screen.getByRole("button", { name: "Forgot passcode?" }));

    const field = screen.getByLabelText<HTMLInputElement>("Recovery code");
    expect(field.type).toBe("text");
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.keyboard("WRONG{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("This recovery code doesn’t open the notebook. Check it and try again.");
    await user.keyboard("ABCD-EFGH{Enter}");

    await screen.findByRole("heading", { name: "Choose a new passcode" });
    // The code's field gave way to a new one, which is ready to type in.
    await user.keyboard("Memo-2027-x{Enter}");
    await screen.findByRole("heading", { name: "Enter it again to confirm" });
    await user.keyboard("Memo-2027-x{Enter}");
    await waitFor(() => expect(onRecover.mock.calls).toEqual([["WRONG"], ["ABCD-EFGH"], ["ABCD-EFGH", "Memo-2027-x"]]));
  });

  it("offers no reset where there is no recovery code", () => {
    renderGate();
    expect(screen.queryByRole("button", { name: "Forgot passcode?" })).toBeNull();
  });

  it("explains the deploy step instead of offering a field on a public host", () => {
    render(
      <Providers>
        <LoginScreen needsSetup setupAllowed={false} onLogin={vi.fn()} onSetup={vi.fn()} />
      </Providers>
    );
    expect(screen.getByRole("heading", { name: "Set the passcode at deploy time" })).not.toBeNull();
    expect(screen.getByText(/APP_PASSWORD_HASH/)).not.toBeNull();
    expect(screen.queryByLabelText("Passcode")).toBeNull();
  });
});

describe("changing the passcode", () => {
  function renderChange() {
    const onDone = vi.fn();
    const onClose = vi.fn();
    const onAuthLost = vi.fn();
    render(
      <Providers>
        <InSettings section="security" page="passcode">
          <PasscodePane onBack={onClose} onDone={onDone} onAuthLost={onAuthLost} />
        </InSettings>
      </Providers>
    );
    return {
      onDone,
      onClose,
      onAuthLost,
      current: screen.getByLabelText("Current passcode") as HTMLInputElement,
      next: screen.getByLabelText("New passcode") as HTMLInputElement,
      confirm: screen.getByLabelText("New passcode again") as HTMLInputElement
    };
  }

  it("checks the current passcode as soon as the reader moves on from it", async () => {
    const user = userEvent.setup();
    mocks.verifyPasscode.mockRejectedValueOnce(new ApiError("WRONG_CURRENT_PASSCODE", 401, "Wrong current passcode"));
    const { current } = renderChange();
    expect(document.activeElement).toBe(current);
    expect(current.getAttribute("autocomplete")).toBe("current-password");

    await user.type(current, "1111{Enter}");
    expect(mocks.verifyPasscode).toHaveBeenCalledWith("1111");
    expect(await screen.findByText("That’s not the current passcode.")).not.toBeNull();
    expect(current.getAttribute("aria-invalid")).toBe("true");

    await user.clear(current);
    expect(screen.queryByText("That’s not the current passcode.")).toBeNull();
  });

  it("refuses a new passcode that is the current one, or confirmed differently, without asking the server", async () => {
    const user = userEvent.setup();
    mocks.verifyPasscode.mockResolvedValue({ ok: true });
    const { current, next, confirm } = renderChange();
    expect(screen.getByText("10–64 letters, digits or symbols, not digits alone. Case-sensitive.")).not.toBeNull();

    await user.type(current, "Memo-2025-x");
    await user.type(next, "Memo-2025-x");
    await user.type(confirm, "Memo-2025-x{Enter}");
    expect(await screen.findByText("That’s the current passcode. Choose a different one.")).not.toBeNull();
    expect(document.activeElement).toBe(next);

    await user.keyboard("Memo-2026-x");
    await user.clear(confirm);
    await user.type(confirm, "Memo-2027-x");
    expect(await screen.findByText("The passcodes don’t match.")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Change passcode" }));
    expect(document.activeElement).toBe(confirm);
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });

  it("says a space is refused at once", async () => {
    const user = userEvent.setup();
    const { next } = renderChange();
    await user.type(next, "ab c");
    expect(await screen.findByText("Passcodes can’t contain spaces.")).not.toBeNull();
    expect(next.getAttribute("aria-invalid")).toBe("true");
  });

  it("changes to a passcode with letters, says so, and leaves", async () => {
    const user = userEvent.setup();
    mocks.verifyPasscode.mockResolvedValue({ ok: true });
    mocks.changePassword.mockResolvedValue({ ok: true });
    const { onDone, current, next, confirm } = renderChange();

    await user.type(current, "2468{Enter}");
    expect(document.activeElement).toBe(next);
    await user.type(next, "Memo-2026-x{Enter}");
    expect(document.activeElement).toBe(confirm);
    await user.type(confirm, "Memo-2026-x");
    expect(screen.getByText("The passcodes match.")).not.toBeNull();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(mocks.changePassword).toHaveBeenCalledWith("2468", "Memo-2026-x"));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1), { timeout: 2_000 });
  });

  it("marks the current field when the change itself finds it wrong", async () => {
    const user = userEvent.setup();
    mocks.verifyPasscode.mockResolvedValue({ ok: true });
    mocks.changePassword.mockRejectedValueOnce(new ApiError("WRONG_CURRENT_PASSCODE", 409, "The passcode changed before this request completed. Try again."));
    const { current, next, confirm } = renderChange();
    await user.type(current, "2468");
    await user.type(next, "Memo-2026-x");
    await user.type(confirm, "Memo-2026-x{Enter}");
    expect(await screen.findByText("That’s not the current passcode.")).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(current));
  });
});

describe("default language", () => {
  it("follows the browser's first preferred language when nothing is stored", () => {
    const languages = vi.spyOn(navigator, "languages", "get");
    languages.mockReturnValue(["zh-TW", "en"]);
    expect(defaultLanguage()).toBe("zh-CN");
    languages.mockReturnValue(["en-GB", "zh-CN"]);
    expect(defaultLanguage()).toBe("en");
  });
});
