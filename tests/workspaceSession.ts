// DOM suites mock the sign-in API. Supply the preference key it would open
// while still exercising real Web Crypto and Web Storage.
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, vi } from "vitest";
import * as vault from "../src/lib/vault";
import { lockWorkspace, unlockWorkspace } from "../src/lib/workspaceStorage";

export function workspaceSession(standalone = false) {
  beforeEach(async () => {
    vi.stubGlobal("crypto", webcrypto);
    const meta = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    vi.spyOn(vault, "openedVault").mockReturnValue({ keys: { meta } } as vault.Vault);
    if (standalone) {
      localStorage.clear();
      sessionStorage.clear();
      await unlockWorkspace(meta);
    }
  });
  afterEach(() => {
    lockWorkspace();
    vi.unstubAllGlobals();
  });
}
