// End-to-end encryption: every key and every sealed format of the notebook,
// in one place. The browser app, the public demo's worker and the MCP server
// (mcp/) all run this file; the Pages Functions never do — they only check
// that what arrives has a sealed shape (lib/sealed.ts).
//
// The hierarchy:
//
//   passcode ──Argon2id──▶ master ─┬─HKDF─▶ sign-in secret   sent to the server
//                                  └─HKDF─▶ passcode wrap    opens the notebook key
//   recovery code ────────────────┬─HKDF─▶ recovery secret  sent to the server
//                                  └─HKDF─▶ recovery wrap    opens the notebook key
//
//   notebook key (random, never leaves a device unwrapped)
//     ├─▶ content root ─▶ one key per memo: its text and its images
//     ├─▶ meta key      tag names, the private inbox key, AI access records
//     ├─▶ tag key       names a pinned tag to the server without naming it
//     └─▶ cache key     this device's IndexedDB snapshot, index and previews
//
//   inbox key pair      a memo written by someone who cannot read the notebook
//                       (a write-only access key) is sealed to its public half
//
// The passcode only ever wraps the notebook key, so changing it re-wraps 32
// bytes and re-encrypts nothing. Every ciphertext binds what it is and which
// memo, image or record it belongs to as AES-GCM additional data, so the
// server cannot pass one off as another.

import {
  INBOX_PREFIX,
  isKdfParams,
  SEALED_BYTES_VERSION,
  SEALED_PREFIX,
  type KdfParams,
  type NotebookSetup,
  type PasscodeRecord
} from "./sealed";

export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const IV_BYTES = 12;
const TAG_BYTES = 16;

/** A ciphertext that did not open: the wrong key, or bytes that were changed. */
export class SealError extends Error {
  constructor(message = "The encrypted data could not be opened.") {
    super(message);
    this.name = "SealError";
  }
}

// ---- Bytes ------------------------------------------------------------------

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(value: string): Bytes {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(value: string): Bytes {
  return fromBase64(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "="));
}

export function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}

function hkdfKey(secret: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits", "deriveKey"]);
}

function hkdfParams(info: string) {
  return { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(info) };
}

async function deriveBytes(from: CryptoKey, info: string): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.deriveBits(hkdfParams(info), from, 256));
}

function deriveAes(from: CryptoKey, info: string): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(hkdfParams(info), from, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function importAes(raw: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealRaw(key: CryptoKey, purpose: string, plain: Bytes): Promise<Bytes> {
  const iv = randomBytes(IV_BYTES);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(purpose) }, key, plain);
  const out = new Uint8Array(IV_BYTES + sealed.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(sealed), IV_BYTES);
  return out;
}

async function openRaw(key: CryptoKey, purpose: string, sealed: Bytes): Promise<Bytes> {
  if (sealed.byteLength < IV_BYTES + TAG_BYTES) throw new SealError();
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: sealed.subarray(0, IV_BYTES), additionalData: encoder.encode(purpose) },
      key,
      sealed.subarray(IV_BYTES)
    );
    return new Uint8Array(plain);
  } catch {
    throw new SealError();
  }
}

export async function sealText(key: CryptoKey, purpose: string, text: string): Promise<string> {
  return SEALED_PREFIX + toBase64(await sealRaw(key, purpose, encoder.encode(text)));
}

export async function openText(key: CryptoKey, purpose: string, sealed: unknown): Promise<string> {
  if (typeof sealed !== "string" || !sealed.startsWith(SEALED_PREFIX)) throw new SealError();
  let bytes: Bytes;
  try {
    bytes = fromBase64(sealed.slice(SEALED_PREFIX.length));
  } catch {
    throw new SealError();
  }
  return decoder.decode(await openRaw(key, purpose, bytes));
}

/** A key for one purpose from a secret that has others. */
export async function purposeKey(secret: Bytes, purpose: string): Promise<CryptoKey> {
  return deriveAes(await hkdfKey(secret), purpose);
}

/** Device-only settings can include search text and tag names. Bind each to its own slot. */
export function sealPreference(meta: CryptoKey, slot: string, value: string): Promise<string> {
  return sealText(meta, `memo/v1/preference/${slot}`, value);
}

export function openPreference(meta: CryptoKey, slot: string, sealed: string): Promise<string> {
  return openText(meta, `memo/v1/preference/${slot}`, sealed);
}

// ---- Passcode ---------------------------------------------------------------

/** RFC 9106's second recommended setting: about a third of a second on a laptop. */
const KDF_DEFAULT = { m: 65_536, t: 3, p: 1 } as const;
export function newKdfParams(cost: { m: number; t: number; p: number } = KDF_DEFAULT): KdfParams {
  return { alg: "argon2id", salt: toBase64(randomBytes(16)), ...cost };
}

/** What signing in with a secret yields: a proof for the server, and the key the server never sees. */
export interface UnlockKeys {
  /** base64url; the server stores its hash. */
  proof: string;
  wrap: CryptoKey;
}

export async function keysFromPasscode(passcode: string, kdf: KdfParams): Promise<UnlockKeys> {
  if (!isKdfParams(kdf)) throw new SealError("The server asked for unsafe key-derivation settings.");
  const { argon2id } = await import("hash-wasm");
  const master = await argon2id({
    password: encoder.encode(passcode),
    salt: fromBase64(kdf.salt),
    memorySize: kdf.m,
    iterations: kdf.t,
    parallelism: kdf.p,
    hashLength: 32,
    outputType: "binary"
  });
  const root = await hkdfKey(new Uint8Array(master));
  const [proof, wrap] = await Promise.all([deriveBytes(root, "memo/v1/passcode/sign-in"), deriveAes(root, "memo/v1/passcode/wrap")]);
  return { proof: toBase64Url(proof), wrap };
}

// ---- Recovery code ------------------------------------------------------------

/** Crockford base32: no I, L, O or U to misread. */
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_CHARS = 32;

/** 160 random bits as eight groups of four. */
export function newRecoveryCode(): string {
  const chars = Array.from(randomBytes(CODE_CHARS), (byte) => CODE_ALPHABET[byte & 31]);
  return (chars.join("").match(/.{4}/g) as string[]).join("-");
}

/** The code as typed, without spacing, case or look-alike letters; null when it cannot be one. */
export function normalizeRecoveryCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/[\s\-–—]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
  return code.length === CODE_CHARS && [...code].every((char) => CODE_ALPHABET.includes(char)) ? code : null;
}

/** The code is random enough that no slow derivation is needed. */
export async function keysFromRecoveryCode(input: string): Promise<UnlockKeys> {
  const code = normalizeRecoveryCode(input);
  if (!code) throw new SealError("This is not a recovery code.");
  const root = await hkdfKey(encoder.encode(code));
  const [proof, wrap] = await Promise.all([deriveBytes(root, "memo/v1/recovery/sign-in"), deriveAes(root, "memo/v1/recovery/wrap")]);
  return { proof: toBase64Url(proof), wrap };
}

// ---- Notebook key ---------------------------------------------------------------

export type WrapKind = "passcode" | "recovery" | "device";

export function wrapNotebookKey(wrap: CryptoKey, kind: WrapKind, notebookKey: Bytes): Promise<string> {
  return sealRaw(wrap, `memo/v1/notebook-key/${kind}`, notebookKey).then((bytes) => SEALED_PREFIX + toBase64(bytes));
}

export async function unwrapNotebookKey(wrap: CryptoKey, kind: WrapKind, wrapped: string): Promise<Bytes> {
  if (typeof wrapped !== "string" || !wrapped.startsWith(SEALED_PREFIX)) throw new SealError();
  const key = await openRaw(wrap, `memo/v1/notebook-key/${kind}`, fromBase64(wrapped.slice(SEALED_PREFIX.length)));
  if (key.byteLength !== 32) throw new SealError();
  return key;
}

/** The server's half of the lock on this device's copy of the notebook key (see vault.ts). */
export function deviceWrapKey(deviceKeyB64: string): Promise<CryptoKey> {
  return importAes(fromBase64(deviceKeyB64));
}

const INBOX_CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const INBOX_KEY_PURPOSE = "memo/v1/inbox-private-key";

/** What reading and writing memos takes, whoever holds it (the owner, or an access key that may read everything). */
export interface ContentKeys {
  /** HKDF key every memo key derives from. */
  root: CryptoKey;
  /** Opens memos that were sealed to the inbox. */
  inbox: CryptoKey | null;
}

/** An unlocked notebook. */
export interface NotebookKeys extends ContentKeys {
  inbox: CryptoKey;
  /** base64url, raw P-256 point. */
  inboxPublic: string;
  meta: CryptoKey;
  tags: CryptoKey;
  /** base64, for lib/cache.ts. */
  cacheKey: string;
  /** Kept so an "everything" access key can be issued without the passcode. */
  notebook: CryptoKey;
}

export interface NewNotebook {
  notebookKey: Bytes;
  inboxPublic: string;
  /** The inbox's private half, sealed under the notebook key. */
  sealedInbox: string;
}

export async function createNotebook(): Promise<NewNotebook> {
  const notebookKey = randomBytes(32);
  const pair = (await crypto.subtle.generateKey(INBOX_CURVE, true, ["deriveBits"])) as CryptoKeyPair;
  const [point, pkcs8] = await Promise.all([
    crypto.subtle.exportKey("raw", pair.publicKey) as Promise<ArrayBuffer>,
    crypto.subtle.exportKey("pkcs8", pair.privateKey) as Promise<ArrayBuffer>
  ]);
  const meta = await deriveAes(await hkdfKey(notebookKey), "memo/v1/meta");
  return {
    notebookKey,
    inboxPublic: toBase64Url(new Uint8Array(point)),
    sealedInbox: SEALED_PREFIX + toBase64(await sealRaw(meta, INBOX_KEY_PURPOSE, new Uint8Array(pkcs8)))
  };
}

/** What the server keeps for one passcode: a fresh salt, its proof, and the notebook key it opens. */
export async function passcodeRecord(passcode: string, notebookKey: Bytes, kdf = newKdfParams()): Promise<PasscodeRecord> {
  const { proof, wrap } = await keysFromPasscode(passcode, kdf);
  return { kdf, proof, wrappedKey: await wrapNotebookKey(wrap, "passcode", notebookKey) };
}

export async function recoveryRecord(
  recoveryCode: string,
  notebookKey: Bytes
): Promise<Pick<NotebookSetup, "recoveryProof" | "recoveryWrappedKey">> {
  const { proof, wrap } = await keysFromRecoveryCode(recoveryCode);
  return { recoveryProof: proof, recoveryWrappedKey: await wrapNotebookKey(wrap, "recovery", notebookKey) };
}

/** A new notebook's keys, and the record of them the server stores. */
export async function newNotebookSetup(
  passcode: string,
  recoveryCode: string,
  kdf?: KdfParams
): Promise<{ notebookKey: Bytes; setup: NotebookSetup }> {
  const { notebookKey, inboxPublic, sealedInbox } = await createNotebook();
  const [record, recovery] = await Promise.all([passcodeRecord(passcode, notebookKey, kdf), recoveryRecord(recoveryCode, notebookKey)]);
  return { notebookKey, setup: { ...record, ...recovery, inboxPublic, sealedInbox } };
}

function importInbox(pkcs8: Bytes, extractable = false): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", pkcs8, INBOX_CURVE, extractable, ["deriveBits"]);
}

/** The public half of a private key: never taken from the server, which could swap in its own. */
async function publicPointOf(pkcs8: Bytes): Promise<string> {
  const jwk = (await crypto.subtle.exportKey("jwk", await importInbox(pkcs8, true))) as JsonWebKey;
  const x = fromBase64Url(jwk.x ?? "");
  const y = fromBase64Url(jwk.y ?? "");
  if (x.byteLength !== 32 || y.byteLength !== 32) throw new SealError();
  const point = new Uint8Array(65);
  point[0] = 4;
  point.set(x, 1);
  point.set(y, 33);
  return toBase64Url(point);
}

export async function openNotebook(notebookKey: Bytes, sealedInbox: string): Promise<NotebookKeys> {
  const notebook = await hkdfKey(notebookKey);
  const [rootBytes, meta, tagBytes, cacheBytes] = await Promise.all([
    deriveBytes(notebook, "memo/v1/content"),
    deriveAes(notebook, "memo/v1/meta"),
    deriveBytes(notebook, "memo/v1/tags"),
    deriveBytes(notebook, "memo/v1/device-cache")
  ]);
  if (!sealedInbox.startsWith(SEALED_PREFIX)) throw new SealError();
  const pkcs8 = await openRaw(meta, INBOX_KEY_PURPOSE, fromBase64(sealedInbox.slice(SEALED_PREFIX.length)));
  const [root, tags, inbox, inboxPublic] = await Promise.all([
    hkdfKey(rootBytes),
    crypto.subtle.importKey("raw", tagBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
    importInbox(pkcs8),
    publicPointOf(pkcs8)
  ]);
  return { notebook, root, inbox, inboxPublic, meta, tags, cacheKey: toBase64(cacheBytes) };
}

// ---- Memo keys ------------------------------------------------------------------

/**
 * A memo's own key, as raw bytes: derived from the content root, or — for a
 * memo whose writer could not read the notebook — opened from the copy that
 * writer sealed to the inbox. It never changes over the memo's life, so an
 * access key given it once can follow the memo's later versions.
 */
export async function memoKeyBytes(keys: ContentKeys, memoId: string, sealedKey?: string | null): Promise<Bytes> {
  if (!sealedKey) return deriveBytes(keys.root, `memo/v1/memo/${memoId}`);
  if (!keys.inbox) throw new SealError();
  return openFromInbox(keys.inbox, memoId, sealedKey);
}

export async function memoKeyOf(keys: ContentKeys, memoId: string, sealedKey?: string | null): Promise<CryptoKey> {
  if (!sealedKey) return deriveAes(keys.root, `memo/v1/memo/${memoId}`);
  return importAes(await memoKeyBytes(keys, memoId, sealedKey));
}

export function importMemoKey(raw: Bytes): Promise<CryptoKey> {
  return importAes(raw);
}

async function inboxAgreement(privateKey: CryptoKey, publicKey: CryptoKey, ephemeral: Bytes, memoId: string): Promise<CryptoKey> {
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey } as EcdhKeyDeriveParams, privateKey, 256));
  return deriveAes(await hkdfKey(shared), `memo/v1/inbox/${memoId}/${toBase64Url(ephemeral)}`);
}

interface EcdhKeyDeriveParams {
  name: string;
  public: CryptoKey;
}

function importPoint(point: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", point, INBOX_CURVE, false, []);
}

/** Seal a new memo's key so only the notebook's owner can open it. */
export async function sealToInbox(inboxPublic: string, memoId: string, memoKey: Bytes): Promise<string> {
  const pair = (await crypto.subtle.generateKey(INBOX_CURVE, false, ["deriveBits"])) as CryptoKeyPair;
  const point = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const wrap = await inboxAgreement(pair.privateKey, await importPoint(fromBase64Url(inboxPublic)), point, memoId);
  const sealed = await sealRaw(wrap, `memo/v1/memo-key/${memoId}`, memoKey);
  const out = new Uint8Array(point.byteLength + sealed.byteLength);
  out.set(point, 0);
  out.set(sealed, point.byteLength);
  return INBOX_PREFIX + toBase64(out);
}

async function openFromInbox(privateKey: CryptoKey, memoId: string, sealedKey: string): Promise<Bytes> {
  if (!sealedKey.startsWith(INBOX_PREFIX)) throw new SealError();
  try {
    const bytes = fromBase64(sealedKey.slice(INBOX_PREFIX.length));
    const point = bytes.slice(0, 65);
    const wrap = await inboxAgreement(privateKey, await importPoint(point), point, memoId);
    const key = await openRaw(wrap, `memo/v1/memo-key/${memoId}`, bytes.slice(65));
    if (key.byteLength !== 32) throw new SealError();
    return key;
  } catch {
    // A point off the curve or bytes that are not base64 fail the same way.
    throw new SealError();
  }
}

export function sealMemoText(memoKey: CryptoKey, memoId: string, text: string): Promise<string> {
  return sealText(memoKey, `memo/v1/text/${memoId}`, text);
}

export function openMemoText(memoKey: CryptoKey, memoId: string, sealed: unknown): Promise<string> {
  return openText(memoKey, `memo/v1/text/${memoId}`, sealed);
}

// ---- Images -----------------------------------------------------------------------

export type SealedImageVariant = "full" | "thumb";

/** What the feed needs to lay an image out before its bytes arrive. */
export interface ImageMeta {
  mime: string;
  width: number;
  height: number;
  /** The original's size, not the ciphertext's. */
  bytes: number;
}

/** Sealed image: version ‖ iv ‖ AES-GCM(mime length ‖ mime ‖ bytes), base64. The mime travels inside, so the bytes describe themselves. */
export async function sealImage(memoKey: CryptoKey, imageId: string, variant: SealedImageVariant, mime: string, bytes: Bytes): Promise<string> {
  const type = encoder.encode(mime);
  if (type.byteLength > 255) throw new SealError();
  const plain = new Uint8Array(1 + type.byteLength + bytes.byteLength);
  plain[0] = type.byteLength;
  plain.set(type, 1);
  plain.set(bytes, 1 + type.byteLength);
  const sealed = await sealRaw(memoKey, `memo/v1/image/${imageId}/${variant}`, plain);
  const out = new Uint8Array(1 + sealed.byteLength);
  out[0] = SEALED_BYTES_VERSION;
  out.set(sealed, 1);
  return toBase64(out);
}

export async function openImage(
  memoKey: CryptoKey,
  imageId: string,
  variant: SealedImageVariant,
  sealed: Bytes
): Promise<{ mime: string; bytes: Bytes }> {
  if (sealed[0] !== SEALED_BYTES_VERSION) throw new SealError();
  const plain = await openRaw(memoKey, `memo/v1/image/${imageId}/${variant}`, sealed.slice(1));
  const start = 1 + (plain[0] ?? 0);
  return { mime: decoder.decode(plain.subarray(1, start)), bytes: plain.slice(start) };
}

export function sealImageMeta(memoKey: CryptoKey, imageId: string, meta: ImageMeta): Promise<string> {
  return sealText(memoKey, `memo/v1/image/${imageId}/meta`, JSON.stringify([meta.mime, meta.width, meta.height, meta.bytes]));
}

export async function openImageMeta(memoKey: CryptoKey, imageId: string, sealed: unknown): Promise<ImageMeta> {
  const [mime, width, height, bytes] = JSON.parse(await openText(memoKey, `memo/v1/image/${imageId}/meta`, sealed)) as unknown[];
  const size = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  return { mime: typeof mime === "string" ? mime : "", width: size(width), height: size(height), bytes: size(bytes) };
}

// ---- Pinned tags -------------------------------------------------------------------

/** A pinned tag's row id: the same for the same name, and nothing to the server. */
export async function tagIdOf(keys: NotebookKeys, path: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", keys.tags, encoder.encode(path));
  return `t1.${toBase64Url(new Uint8Array(mac))}`;
}

export function sealTagPath(keys: NotebookKeys, id: string, path: string): Promise<string> {
  return sealText(keys.meta, `memo/v1/tag/${id}`, path);
}

export function openTagPath(keys: NotebookKeys, id: string, sealed: unknown): Promise<string> {
  return openText(keys.meta, `memo/v1/tag/${id}`, sealed);
}

// ---- Access keys (AI) ----------------------------------------------------------------

/**
 * What an access key can do, as its holder receives it. It is sealed under
 * the key's own secret, which the server never sees.
 */
export interface AccessBundle<Policy> {
  v: 1;
  name: string;
  policy: Policy;
  /** The notebook's inbox: enough to add memos, useless for reading them. */
  inbox: string;
  /** The owner's IANA time zone, for an assistant that does not run on their computer. Keys from before 3.2.0 lack it. */
  timeZone?: string;
  /** Only for a key that may read everything: the content root and the inbox's private half. */
  everything?: { root: string; inboxPrivate: string };
}

export interface AccessSecret {
  /** Sent as the bearer token; the server stores its hash. */
  token: string;
  /** Opens the bundle and the memo keys shared with this access key. */
  open: CryptoKey;
}

export async function accessSecret(secret: Bytes): Promise<AccessSecret> {
  const root = await hkdfKey(secret);
  const [token, open] = await Promise.all([deriveBytes(root, "memo/v1/access/token"), deriveAes(root, "memo/v1/access/open")]);
  return { token: toBase64Url(token), open };
}

export function sealBundle<Policy>(open: CryptoKey, accessId: string, bundle: AccessBundle<Policy>): Promise<string> {
  return sealText(open, `memo/v1/access/${accessId}/bundle`, JSON.stringify(bundle));
}

export async function openBundle<Policy>(open: CryptoKey, accessId: string, sealed: unknown): Promise<AccessBundle<Policy>> {
  const bundle = JSON.parse(await openText(open, `memo/v1/access/${accessId}/bundle`, sealed)) as AccessBundle<Policy>;
  if (bundle?.v !== 1 || !bundle.policy || typeof bundle.inbox !== "string") throw new SealError();
  return bundle;
}

/** The keys an "everything" access key carries, from an unlocked notebook. */
export async function everythingKeys(keys: NotebookKeys, sealedInbox: string): Promise<{ root: string; inboxPrivate: string }> {
  const [root, pkcs8] = await Promise.all([
    deriveBytes(keys.notebook, "memo/v1/content"),
    openRaw(keys.meta, INBOX_KEY_PURPOSE, fromBase64(sealedInbox.slice(SEALED_PREFIX.length)))
  ]);
  return { root: toBase64(root), inboxPrivate: toBase64(pkcs8) };
}

export async function importEverythingKeys(keys: { root: string; inboxPrivate: string }): Promise<ContentKeys> {
  const [root, inbox] = await Promise.all([hkdfKey(fromBase64(keys.root)), importInbox(fromBase64(keys.inboxPrivate))]);
  return { root, inbox };
}

/** One memo's key, sealed for one access key. */
export async function shareMemoKey(open: CryptoKey, accessId: string, memoId: string, memoKey: Bytes): Promise<string> {
  return SEALED_PREFIX + toBase64(await sealRaw(open, `memo/v1/access/${accessId}/memo/${memoId}`, memoKey));
}

export async function openSharedMemoKey(open: CryptoKey, accessId: string, memoId: string, shared: string): Promise<Bytes> {
  if (typeof shared !== "string" || !shared.startsWith(SEALED_PREFIX)) throw new SealError();
  return openRaw(open, `memo/v1/access/${accessId}/memo/${memoId}`, fromBase64(shared.slice(SEALED_PREFIX.length)));
}

/** The owner's own record of an access key: its name, its rules and its secret. */
export function sealAccessRecord(keys: NotebookKeys, accessId: string, record: unknown): Promise<string> {
  return sealText(keys.meta, `memo/v1/access/${accessId}/record`, JSON.stringify(record));
}

export async function openAccessRecord<T>(keys: NotebookKeys, accessId: string, sealed: unknown): Promise<T> {
  return JSON.parse(await openText(keys.meta, `memo/v1/access/${accessId}/record`, sealed)) as T;
}
