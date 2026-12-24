import { describe, expect, it } from "vitest";
import { DecryptionError, openLegacyContent } from "../functions/api/_utils/crypto";
import type { AppEnv } from "../functions/api/_utils/types";

const envWith = (key: string | undefined) => ({ MEMO_ENC_KEY: key }) as AppEnv;

/** A row as releases before end-to-end encryption wrote it. */
async function legacyRow(hexKey: string, text: string): Promise<string> {
  const raw = Uint8Array.from(hexKey.match(/../g)!, (pair) => parseInt(pair, 16));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  return `enc1:${btoa(String.fromCharCode(...iv, ...sealed))}`;
}

describe("reading rows from before end-to-end encryption", () => {
  it("opens a row with the deployment's key, empty content (image-only memos) included", async () => {
    const key = "22".repeat(32);
    await expect(openLegacyContent(envWith(key), await legacyRow(key, "secret 笔记"), "enc1")).resolves.toBe("secret 笔记");
    // 12-byte IV + 16-byte GCM tag = 28 bytes with no plaintext.
    await expect(openLegacyContent(envWith(key), await legacyRow(key, ""), "enc1")).resolves.toBe("");
  });

  it("refuses a missing, malformed or different key instead of returning ciphertext as text", async () => {
    const row = await legacyRow("33".repeat(32), "secret");
    for (const key of [undefined, "not-hex", "44".repeat(32)]) {
      await expect(openLegacyContent(envWith(key), row, "enc1")).rejects.toBeInstanceOf(DecryptionError);
    }
  });

  it("keeps a literal enc1 prefix when metadata says the row is plaintext", async () => {
    await expect(openLegacyContent(envWith(undefined), "enc1:hello world", "plain")).resolves.toBe("enc1:hello world");
  });

  it("rejects payloads shorter than an empty-plaintext ciphertext, and formats it does not know", async () => {
    const truncated = `enc1:${btoa(String.fromCharCode(...new Uint8Array(27)))}`;
    await expect(openLegacyContent(envWith("55".repeat(32)), truncated, "enc1")).rejects.toBeInstanceOf(DecryptionError);
    await expect(openLegacyContent(envWith("55".repeat(32)), "e2e1:AAAA", "e2e1")).rejects.toBeInstanceOf(DecryptionError);
  });
});
