// @vitest-environment jsdom

import { workspaceSession } from "./workspaceSession";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { TipProvider } from "../src/components/Tip";
import { ApiError, AuthRequiredError, type BootstrapResponse } from "../src/lib/api";
import { LanguageProvider } from "../src/lib/i18n";
import type { Memo } from "../src/lib/types";

workspaceSession();

const mocks = vi.hoisted(() => ({
  getAuthStatus: vi.fn(),
  bootstrap: vi.fn(),
  login: vi.fn(),
  offlineUnlockAvailable: vi.fn(),
  unlockOffline: vi.fn(),
  setCursor: vi.fn(),
  setSyncEpoch: vi.fn()
}));

vi.mock("../src/lib/api", async () => {
  const actual = await vi.importActual<typeof import("../src/lib/api")>("../src/lib/api");
  return { ...actual, getAuthStatus: mocks.getAuthStatus, bootstrap: mocks.bootstrap, login: mocks.login };
});

vi.mock("../src/lib/offlineUnlock", async () => {
  const actual = await vi.importActual<typeof import("../src/lib/offlineUnlock")>("../src/lib/offlineUnlock");
  return { ...actual, offlineUnlockAvailable: mocks.offlineUnlockAvailable, unlockOffline: mocks.unlockOffline };
});

vi.mock("../src/lib/cache", () => ({
  adoptCacheKey: vi.fn(),
  forgetCacheKey: vi.fn(),
  invalidateSnapshot: vi.fn(async () => undefined),
  openSnapshot: vi.fn(async () => null),
  readSealedSnapshot: vi.fn(async () => null),
  saveSnapshot: vi.fn(async () => undefined)
}));

vi.mock("../src/lib/useSync", () => ({
  useSync: () => ({
    setCursor: mocks.setCursor,
    setSyncEpoch: mocks.setSyncEpoch,
    runSync: vi.fn(async () => undefined),
    notifyPeers: vi.fn(),
    notifyLogout: vi.fn(),
    status: { online: false, degraded: false },
    retryNow: vi.fn()
  })
}));

const OFFLINE_LINE = "You’re offline. Your passcode opens the memos last synced here.";
const unreachable = () => new ApiError("NETWORK_ERROR", 0, "The server could not be reached.");

function memo(content: string): Memo {
  const at = "2026-01-01T00:00:00.000Z";
  return { id: content, content, createdAt: at, updatedAt: at, pinnedAt: null, deletedAt: null, seq: 1, images: [] };
}

function page(memos: Memo[]): BootstrapResponse {
  return { memos, tags: [], cursor: 10, syncEpoch: "epoch-a", serverTime: "2026-01-01T00:02:00.000Z", hasMore: false, nextAfter: null };
}

function renderApp() {
  return render(
    <LanguageProvider>
      <TipProvider>
        <App />
      </TipProvider>
    </LanguageProvider>
  );
}

/** What the gate's one line says; the app's own live regions stand beside it. */
const gateLine = () => document.querySelector("#auth-line")?.textContent;

async function enter(passcode: string) {
  const user = userEvent.setup();
  await user.clear(screen.getByLabelText("Passcode"));
  await user.type(screen.getByLabelText("Passcode"), passcode);
  await user.click(screen.getByRole("button", { name: "Unlock" }));
}

describe("the gate without a server", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("memo:lang", "en");
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("scrollTo", vi.fn());
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.getAuthStatus.mockRejectedValue(unreachable());
    mocks.bootstrap.mockRejectedValue(unreachable());
    mocks.offlineUnlockAvailable.mockResolvedValue(true);
    mocks.unlockOffline.mockResolvedValue({ snapshot: { memos: [memo("kept here")], tags: [], purged: [], cursor: 7, syncEpoch: "epoch-a" } });
  });
  afterEach(cleanup);

  it("says it is offline and opens the notebook kept here, where syncing left off", async () => {
    renderApp();
    expect(await screen.findByText(OFFLINE_LINE)).toBeTruthy();
    // Resetting a passcode takes the server.
    expect(screen.queryByRole("button", { name: "Forgot passcode?" })).toBeNull();

    await enter("correct horse");
    expect(await screen.findByText("kept here")).toBeTruthy();
    expect(mocks.unlockOffline).toHaveBeenCalledWith("correct horse");
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.setCursor).toHaveBeenLastCalledWith(7);
    expect(mocks.setSyncEpoch).toHaveBeenLastCalledWith("epoch-a");
  });

  it("refuses a wrong passcode the way the server would", async () => {
    mocks.unlockOffline.mockResolvedValue("wrong-passcode");
    renderApp();
    await screen.findByText(OFFLINE_LINE);
    await enter("not the one");
    await waitFor(() => expect(gateLine()).toBe("Incorrect passcode. Please try again."));
    expect(screen.queryByText("kept here")).toBeNull();
  });

  it("keeps the error screen when this device has nothing to open", async () => {
    mocks.offlineUnlockAvailable.mockResolvedValue(false);
    renderApp();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByText(OFFLINE_LINE)).toBeNull();
  });

  it("does not offer it for an answer that was an error", async () => {
    mocks.bootstrap.mockRejectedValue(new ApiError("INTERNAL_ERROR", 500, "boom"));
    renderApp();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
    expect(mocks.offlineUnlockAvailable).not.toHaveBeenCalled();
  });

  it("tries the server again when asked, and stays put while there is none", async () => {
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Try to connect again" }));
    await waitFor(() => expect(gateLine()).toBe("Still can’t reach the server."));
    expect(screen.getByLabelText("Passcode")).toBeTruthy();

    mocks.getAuthStatus.mockResolvedValue({ needsSetup: false, setupAllowed: true, mode: "active" });
    mocks.bootstrap.mockRejectedValue(new AuthRequiredError());
    fireEvent.click(screen.getByRole("button", { name: "Try to connect again" }));
    expect(await screen.findByText("Enter your passcode to unlock your memos.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Forgot passcode?" })).toBeTruthy();
  });

  it("goes on by itself when the connection comes back", async () => {
    renderApp();
    await screen.findByText(OFFLINE_LINE);
    mocks.getAuthStatus.mockResolvedValue({ needsSetup: false, setupAllowed: true, mode: "active" });
    mocks.bootstrap.mockResolvedValue(page([memo("from the server")]));
    fireEvent(window, new Event("online"));
    expect(await screen.findByText("from the server")).toBeTruthy();
  });

  it("falls back to the copy here when the connection goes while the gate is up", async () => {
    mocks.getAuthStatus.mockResolvedValue({ needsSetup: false, setupAllowed: true, mode: "active" });
    mocks.bootstrap.mockRejectedValue(new AuthRequiredError());
    mocks.login.mockRejectedValue(unreachable());
    renderApp();
    await screen.findByText("Enter your passcode to unlock your memos.");
    await enter("correct horse");
    expect(await screen.findByText("kept here")).toBeTruthy();
    await waitFor(() => expect(mocks.unlockOffline).toHaveBeenCalledTimes(1));
  });
});
