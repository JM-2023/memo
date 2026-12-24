// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecoveryCodeDialog } from "../src/components/RecoveryCodeDialog";
import { TipProvider } from "../src/components/Tip";
import { ApiError } from "../src/lib/api";
import { LanguageProvider } from "../src/lib/i18n";

const CODE = "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH";
const mocks = vi.hoisted(() => ({ prepareRecoveryCode: vi.fn(), activate: vi.fn() }));
vi.mock("../src/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/api")>()),
  prepareRecoveryCode: mocks.prepareRecoveryCode
}));

beforeEach(() => {
  mocks.activate.mockReset().mockResolvedValue(undefined);
  mocks.prepareRecoveryCode.mockReset().mockResolvedValue({ code: CODE, activate: mocks.activate });
});
afterEach(() => cleanup());

async function showCode() {
  const props = { onClose: vi.fn(), onRenewed: vi.fn(), onAuthLost: vi.fn() };
  render(
    <LanguageProvider>
      <TipProvider>
        <RecoveryCodeDialog {...props} />
      </TipProvider>
    </LanguageProvider>
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Passcode"), "correct-horse-9{Enter}");
  const code = await screen.findByLabelText("Recovery code");
  expect(code.textContent?.replace(/[^A-Z]/g, "")).toBe(CODE.replace(/-/g, ""));
  return { user, ...props };
}

describe("a new recovery code", () => {
  it("is on screen before it replaces the old one, which can still be kept", async () => {
    const { user, onClose, onRenewed } = await showCode();
    expect(mocks.activate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Keep the old code" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.activate).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
  });

  it("stays on screen when no answer came, and says to keep both until it went through", async () => {
    mocks.activate.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", 0, "offline"));
    const { user, onClose, onRenewed } = await showCode();
    await user.click(screen.getByRole("button", { name: "I’ve saved it" }));
    expect(await screen.findByText(/Keep both codes until this goes through/)).not.toBeNull();
    expect(screen.getByLabelText("Recovery code").textContent?.replace(/[^A-Z]/g, "")).toBe(CODE.replace(/-/g, ""));
    expect(screen.queryByRole("button", { name: "Keep the old code" })).toBeNull();
    expect(onRenewed).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "I’ve saved it" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRenewed).toHaveBeenCalledTimes(1);
    expect(mocks.prepareRecoveryCode).toHaveBeenCalledTimes(1);
  });
});
