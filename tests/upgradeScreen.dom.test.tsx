// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UpgradeScreen } from "../src/components/UpgradeScreen";
import { TipProvider } from "../src/components/Tip";
import { ApiError, AuthRequiredError } from "../src/lib/api";
import { LanguageProvider } from "../src/lib/i18n";
import type { UpgradeState } from "../src/lib/upgrade";

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  downloadBlob: vi.fn(),
  getUpgradeState: vi.fn(),
  backupBeforeUpgrade: vi.fn(),
  beginUpgrade: vi.fn(),
  resumeUpgrade: vi.fn(),
  runUpgrade: vi.fn()
}));

vi.mock("../src/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/lib/api")>()), login: mocks.login }));
vi.mock("../src/lib/download", () => ({ downloadBlob: mocks.downloadBlob }));
vi.mock("../src/lib/upgrade", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/lib/upgrade")>()), ...mocks }));

const legacy = (memos: number, images = 0) =>
  ({ mode: "legacy", keys: null, remaining: { memos, images }, sealed: { memos: 0, images: 0 } }) as unknown as UpgradeState;
const job = { job: true };

beforeEach(() => {
  mocks.getUpgradeState.mockResolvedValue(legacy(12, 3));
  mocks.beginUpgrade.mockResolvedValue(job);
  mocks.resumeUpgrade.mockResolvedValue(job);
  mocks.runUpgrade.mockResolvedValue(undefined);
  mocks.backupBeforeUpgrade.mockResolvedValue(new Blob(["{}"]));
});
afterEach(() => cleanup());

function open(props: Partial<Parameters<typeof UpgradeScreen>[0]> = {}) {
  const onDone = vi.fn(async () => undefined);
  const onAuthLost = vi.fn();
  render(
    <LanguageProvider>
      <TipProvider>
        <UpgradeScreen signedInWith={{ passcode: "2468", kind: "previous" }} onDone={onDone} onAuthLost={onAuthLost} {...props} />
      </TipProvider>
    </LanguageProvider>
  );
  return { user: userEvent.setup(), onDone, onAuthLost };
}

const heading = (name: string) => screen.findByRole("heading", { name });

describe("moving a notebook to end-to-end encryption", () => {
  it("says what will happen, offers a backup, and starts only after the recovery code is shown", async () => {
    const { user, onDone } = open();
    await heading("Encrypt your notebook");
    expect(screen.getByText("This device will encrypt 12 memos and 3 images, so the server can no longer read them.")).not.toBeNull();
    expect(screen.getByText(/close old MEMO tabs on every device/)).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Save a backup" }));
    await waitFor(() => expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/^memo-backup-\d{4}-\d\d-\d\d\.json$/)));

    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await heading("Choose a new passcode");
    await user.keyboard("short{Enter}");
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
    await user.keyboard("correct-horse-9{Enter}");
    await heading("Enter it again to confirm");
    await user.keyboard("correct-horse-8{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("The passcodes didn’t match. Start again.");
    await user.keyboard("correct-horse-9{Enter}");
    await heading("Enter it again to confirm");
    await user.keyboard("correct-horse-9{Enter}");

    await heading("Save your recovery code");
    const code = screen.getByLabelText("Recovery code").textContent ?? "";
    expect(code.replace(/[^0-9A-Z]/g, "")).toHaveLength(32);
    expect(mocks.beginUpgrade).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "I’ve saved it, encrypt now" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [current, next, saved] = mocks.beginUpgrade.mock.calls[0];
    expect([current, next]).toEqual(["2468", "correct-horse-9"]);
    expect(saved.replace(/[^0-9A-Z]/g, "")).toBe(code.replace(/[^0-9A-Z]/g, ""));
    expect(mocks.runUpgrade).toHaveBeenCalledWith(job, expect.any(Function));
  });

  it("warns when a saved backup includes legacy memos the importer cannot accept", async () => {
    mocks.backupBeforeUpgrade.mockImplementationOnce(async (_progress, warn) => {
      warn({ count: 1, ids: ["legacy-long"] });
      return new Blob(["{}"]);
    });
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Save a backup" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/1 memo.*40,000.*legacy-long/);
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    expect(mocks.beginUpgrade).not.toHaveBeenCalled();
  });

  it("refuses the old passcode as the new one: the server has seen it", async () => {
    const { user } = open({ signedInWith: { passcode: "old-passcode-1", kind: "previous" } });
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await heading("Choose a new passcode");
    await user.keyboard("old-passcode-1{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("The server has seen the old passcode. Choose a different one.");
  });

  it("sets up an empty notebook without talk of memos or a backup", async () => {
    mocks.getUpgradeState.mockResolvedValue(legacy(0));
    open();
    await heading("Set up your notebook");
    expect(screen.queryByText(/0 memos/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Save a backup" })).toBeNull();
    expect(screen.getByRole("button", { name: "Continue" })).not.toBeNull();
  });

  it("says when it stopped part-way, and carries on from there", async () => {
    mocks.runUpgrade.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", 0, "offline"));
    mocks.getUpgradeState.mockResolvedValue({ mode: "migrating", keys: { wrapped: true }, remaining: { memos: 5, images: 0 }, sealed: { memos: 7, images: 3 } });
    const { user, onDone } = open();
    await heading("Finish encrypting your notebook");
    mocks.resumeUpgrade.mockRejectedValueOnce(new ApiError("INVALID_LOGIN", 401, "wrong"));
    await user.keyboard("not-this-one-1{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("That’s neither the new passcode nor the recovery code.");
    await user.keyboard("correct-horse-9{Enter}");
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(onDone).not.toHaveBeenCalled();
    await user.click(retry);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.runUpgrade).toHaveBeenCalledTimes(2);
  });

  it("carries on by itself after signing in with the new passcode", async () => {
    mocks.getUpgradeState.mockResolvedValue({ mode: "migrating", keys: { wrapped: true }, remaining: { memos: 5, images: 0 }, sealed: { memos: 7, images: 3 } });
    const { onDone } = open({ signedInWith: { passcode: "correct-horse-9", kind: "notebook" } });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.resumeUpgrade).toHaveBeenCalledWith({ wrapped: true }, "correct-horse-9");
    expect(mocks.runUpgrade).toHaveBeenCalledWith(job, expect.any(Function));
  });

  it.each(["E2EE_REPLACED", "E2EE_IN_PROGRESS"])("drops what was chosen here once another device's keys are in place (%s)", async (code) => {
    const { user, onDone } = open();
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await user.keyboard("correct-horse-9{Enter}");
    await heading("Enter it again to confirm");
    await user.keyboard("correct-horse-9{Enter}");
    (code === "E2EE_REPLACED" ? mocks.runUpgrade : mocks.beginUpgrade).mockRejectedValueOnce(new ApiError(code, 409, "replaced"));
    mocks.getUpgradeState.mockResolvedValue({ mode: "migrating", keys: { theirs: true }, remaining: { memos: 5, images: 0 }, sealed: { memos: 7, images: 3 } });
    await user.click(await screen.findByRole("button", { name: "I’ve saved it, encrypt now" }));

    await heading("Finish encrypting your notebook");
    expect((await screen.findByRole("alert")).textContent).toMatch(code === "E2EE_REPLACED" ? /Another device started this over/ : /already begun/);
    expect(onDone).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/passcode/i, { selector: "input" }), "their-passcode-1{Enter}");
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.resumeUpgrade).toHaveBeenLastCalledWith({ theirs: true }, "their-passcode-1");
  });

  it("goes straight in when another device finished, and leaves on a lost session", async () => {
    mocks.getUpgradeState.mockResolvedValueOnce({ ...legacy(0), mode: "active" });
    const { onDone } = open();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    cleanup();
    mocks.getUpgradeState.mockRejectedValueOnce(new AuthRequiredError());
    const { onAuthLost } = open();
    await waitFor(() => expect(onAuthLost).toHaveBeenCalled());
  });
});
