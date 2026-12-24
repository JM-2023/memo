import { describe, expect, it } from "vitest";
import {
  accessSecret,
  createNotebook,
  everythingKeys,
  fromBase64,
  importEverythingKeys,
  importMemoKey,
  keysFromPasscode,
  keysFromRecoveryCode,
  memoKeyBytes,
  memoKeyOf,
  newKdfParams,
  newNotebookSetup,
  newRecoveryCode,
  normalizeRecoveryCode,
  openBundle,
  openImage,
  openMemoText,
  openNotebook,
  openSharedMemoKey,
  randomBytes,
  sealBundle,
  sealImage,
  SealError,
  sealMemoText,
  sealToInbox,
  shareMemoKey,
  unwrapNotebookKey
} from "../src/lib/e2ee";
import { INBOX_PREFIX, isInboxKey, isKdfParams, isNotebookSetup, isSealedBytes, isSealedText, SEALED_PREFIX, type KdfParams } from "../src/lib/sealed";

/** The weakest cost the app accepts, so the suite stays quick. */
const FLOOR = { m: 19_456, t: 2, p: 1 };
const PASSCODE = "correct-horse-9";

async function openNotebookPair() {
  const { notebookKey, inboxPublic, sealedInbox } = await createNotebook();
  return { notebookKey, inboxPublic, sealedInbox, keys: await openNotebook(notebookKey, sealedInbox) };
}

describe("passcode and recovery code", () => {
  it("opens the same notebook key from either, and from nothing else", async () => {
    const code = newRecoveryCode();
    const { notebookKey, setup } = await newNotebookSetup(PASSCODE, code, newKdfParams(FLOOR));
    expect(isNotebookSetup(setup)).toBe(true);

    const unlock = await keysFromPasscode(PASSCODE, setup.kdf);
    expect(unlock.proof).toBe(setup.proof);
    await expect(unwrapNotebookKey(unlock.wrap, "passcode", setup.wrappedKey)).resolves.toEqual(notebookKey);
    const recovery = await keysFromRecoveryCode(code);
    expect(recovery.proof).toBe(setup.recoveryProof);
    await expect(unwrapNotebookKey(recovery.wrap, "recovery", setup.recoveryWrappedKey)).resolves.toEqual(notebookKey);

    const wrong = await keysFromPasscode("correct-horse-8", setup.kdf);
    expect(wrong.proof).not.toBe(setup.proof);
    await expect(unwrapNotebookKey(wrong.wrap, "passcode", setup.wrappedKey)).rejects.toBeInstanceOf(SealError);
    // One wrapped copy can't be passed off as the other.
    await expect(unwrapNotebookKey(unlock.wrap, "recovery", setup.wrappedKey)).rejects.toBeInstanceOf(SealError);
  });

  it("sends the server nothing the passcode, the recovery code or the notebook key can be read from", async () => {
    const code = newRecoveryCode();
    const { notebookKey, setup } = await newNotebookSetup(PASSCODE, code, newKdfParams(FLOOR));
    const sent = JSON.stringify(setup);
    for (const secret of [PASSCODE, code, code.replaceAll("-", ""), btoa(String.fromCharCode(...notebookKey))]) expect(sent).not.toContain(secret);
  });

  it("refuses a server that asks for a weaker derivation than the app would ever set", async () => {
    const weak = (change: Partial<KdfParams>) => ({ ...newKdfParams(FLOOR), ...change });
    for (const kdf of [weak({ m: 8 }), weak({ t: 1 }), weak({ alg: "pbkdf2" as KdfParams["alg"] }), weak({ m: 100_000_000 })]) {
      expect(isKdfParams(kdf)).toBe(false);
      await expect(keysFromPasscode(PASSCODE, kdf)).rejects.toThrow();
    }
  });

  it("reads a recovery code as people type it back", async () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    const sloppy = code.toLowerCase().replaceAll("-", " ").replaceAll("0", "o").replaceAll("1", "l");
    expect(normalizeRecoveryCode(` ${sloppy} `)).toBe(normalizeRecoveryCode(code));
    expect((await keysFromRecoveryCode(sloppy)).proof).toBe((await keysFromRecoveryCode(code)).proof);
    expect(normalizeRecoveryCode(code.slice(0, -1))).toBeNull();
    expect(normalizeRecoveryCode("")).toBeNull();
  });
});

describe("sealed memos and images", () => {
  it("round-trips text, and binds it to its memo", async () => {
    const { keys } = await openNotebookPair();
    const key = await memoKeyOf(keys, "m1");
    const sealed = await sealMemoText(key, "m1", "secret 笔记 😀");
    expect(sealed.startsWith(SEALED_PREFIX)).toBe(true);
    expect(isSealedText(sealed)).toBe(true);
    await expect(openMemoText(key, "m1", sealed)).resolves.toBe("secret 笔记 😀");
    expect(await sealMemoText(key, "m1", "secret 笔记 😀")).not.toBe(sealed);

    // A server swapping two memos' text is caught, whichever key is tried.
    await expect(openMemoText(await memoKeyOf(keys, "m2"), "m2", sealed)).rejects.toBeInstanceOf(SealError);
    await expect(openMemoText(key, "m2", sealed)).rejects.toBeInstanceOf(SealError);
    // So is one flipped bit.
    const bytes = fromBase64(sealed.slice(SEALED_PREFIX.length));
    bytes[20] ^= 1;
    await expect(openMemoText(key, "m1", SEALED_PREFIX + btoa(String.fromCharCode(...bytes)))).rejects.toBeInstanceOf(SealError);
    // Readable text is never taken for a sealed memo.
    await expect(openMemoText(key, "m1", "plain text")).rejects.toBeInstanceOf(SealError);
  });

  it("keeps an image's type inside, and its preview apart from its original", async () => {
    const { keys } = await openNotebookPair();
    const key = await memoKeyOf(keys, "m1");
    const sealed = await sealImage(key, "i1", "full", "image/png", new Uint8Array([1, 2, 3]));
    expect(isSealedBytes(sealed)).toBe(true);
    await expect(openImage(key, "i1", "full", fromBase64(sealed))).resolves.toEqual({ mime: "image/png", bytes: new Uint8Array([1, 2, 3]) });
    await expect(openImage(key, "i1", "thumb", fromBase64(sealed))).rejects.toBeInstanceOf(SealError);
    await expect(openImage(key, "i2", "full", fromBase64(sealed))).rejects.toBeInstanceOf(SealError);
  });
});

describe("the inbox: memos from a key that cannot read", () => {
  it("lets anyone with the public half write, and only the owner open", async () => {
    const { keys, inboxPublic } = await openNotebookPair();
    const memoKey = randomBytes(32);
    const sealedKey = await sealToInbox(inboxPublic, "m1", memoKey);
    expect(sealedKey.startsWith(INBOX_PREFIX)).toBe(true);
    expect(isInboxKey(sealedKey)).toBe(true);
    await expect(memoKeyBytes(keys, "m1", sealedKey)).resolves.toEqual(memoKey);

    await expect(memoKeyBytes(keys, "m2", sealedKey)).rejects.toBeInstanceOf(SealError);
    const { keys: strangers } = await openNotebookPair();
    await expect(memoKeyBytes(strangers, "m1", sealedKey)).rejects.toBeInstanceOf(SealError);
  });
});

describe("access keys", () => {
  it("open their own bundle and the memos shared with them, and nothing of another key's", async () => {
    const { keys } = await openNotebookPair();
    const secret = randomBytes(32);
    const mine = await accessSecret(secret);
    const theirs = await accessSecret(randomBytes(32));
    const again = await accessSecret(secret);
    expect(again.token).toBe(mine.token);
    expect(mine.token).not.toBe(theirs.token);

    const bundle = { v: 1 as const, name: "Work", policy: { read: "tags" }, inbox: "x" };
    const sealedBundle = await sealBundle(mine.open, "key-1", bundle);
    await expect(openBundle(again.open, "key-1", sealedBundle)).resolves.toEqual(bundle);
    await expect(openBundle(theirs.open, "key-1", sealedBundle)).rejects.toBeInstanceOf(SealError);
    await expect(openBundle(mine.open, "key-2", sealedBundle)).rejects.toBeInstanceOf(SealError);

    const shared = await shareMemoKey(mine.open, "key-1", "m1", await memoKeyBytes(keys, "m1"));
    const text = await sealMemoText(await memoKeyOf(keys, "m1"), "m1", "shared text");
    const opened = await importMemoKey(await openSharedMemoKey(mine.open, "key-1", "m1", shared));
    await expect(openMemoText(opened, "m1", text)).resolves.toBe("shared text");
    await expect(openSharedMemoKey(theirs.open, "key-1", "m1", shared)).rejects.toBeInstanceOf(SealError);
    await expect(openSharedMemoKey(mine.open, "key-1", "m2", shared)).rejects.toBeInstanceOf(SealError);
    // The one memo's key opens that memo alone.
    const other = await sealMemoText(await memoKeyOf(keys, "m2"), "m2", "not shared");
    await expect(openMemoText(opened, "m2", other)).rejects.toBeInstanceOf(SealError);
  });

  it("hand a key that may read everything every memo, inbox included, and no way to write as the owner's devices do", async () => {
    const { keys, sealedInbox, inboxPublic } = await openNotebookPair();
    const everything = await importEverythingKeys(await everythingKeys(keys, sealedInbox));
    const memoKey = randomBytes(32);
    await expect(memoKeyBytes(everything, "m1")).resolves.toEqual(await memoKeyBytes(keys, "m1"));
    await expect(memoKeyBytes(everything, "m2", await sealToInbox(inboxPublic, "m2", memoKey))).resolves.toEqual(memoKey);
    expect(everything).not.toHaveProperty("tags");
  });
});
