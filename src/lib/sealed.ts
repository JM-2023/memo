// What sealed data looks like from the outside: the shapes and sizes the
// server checks without being able to read any of it, and the records the two
// sides exchange. The cryptography is in lib/e2ee.ts, which only clients load.

/** Marks sealed text; the server refuses memo text without it. */
export const SEALED_PREFIX = "e2e1:";
/** Marks a memo key sealed to the notebook's inbox (public) key. */
export const INBOX_PREFIX = "box1:";
/** The content_format / image format value of a row only a client can open. */
export const SEALED_FORMAT = "e2e1";
/** First byte of every sealed image: no image format starts with it. */
export const SEALED_BYTES_VERSION = 1;

/** D1 refuses a value over 2 MB; memo text is bounded by the client (memoRules.ts). */
export const MAX_SEALED_TEXT_CHARS = 1_900_000;
/** 40,000 characters of three-byte text, sealed: the most an access key may write into one memo. */
export const MAX_SEALED_MEMO_CHARS = 160_100;
/** What sealing adds to an image's base64: a version, a type, an IV and a tag. */
const IMAGE_SEAL_CHARS = 200;
/** Clients compress an image to 900 KB at most; base64 adds a third. */
export const MAX_IMAGE_BASE64_CHARS = 1_400_000;
export const MAX_SEALED_IMAGE_CHARS = MAX_IMAGE_BASE64_CHARS + IMAGE_SEAL_CHARS;
/** Feed previews are budgeted at about 140 KB. */
export const MAX_SEALED_THUMB_CHARS = 200_000 + IMAGE_SEAL_CHARS;
const MAX_SEALED_META_CHARS = 1_000;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function isBase64(value: string): boolean {
  return value.length % 4 === 0 && BASE64.test(value);
}

export function isSealedText(value: unknown, maxChars = MAX_SEALED_TEXT_CHARS): value is string {
  return (
    typeof value === "string" &&
    value.length <= maxChars &&
    // Nothing sealed is shorter than its IV and tag.
    value.length >= SEALED_PREFIX.length + 40 &&
    value.startsWith(SEALED_PREFIX) &&
    isBase64(value.slice(SEALED_PREFIX.length))
  );
}

export function isSealedMeta(value: unknown): value is string {
  return isSealedText(value, MAX_SEALED_META_CHARS);
}

export function isInboxKey(value: unknown): value is string {
  return typeof value === "string" && value.length <= 300 && value.startsWith(INBOX_PREFIX) && isBase64(value.slice(INBOX_PREFIX.length));
}

/** Base64 whose first byte is SEALED_BYTES_VERSION: an image that was encrypted, not one that was forgotten. */
export function isSealedBytes(value: unknown): value is string {
  return typeof value === "string" && value.length >= 44 && /^A[Q-Za-f]/.test(value) && isBase64(value);
}

/** 32 bytes as base64url: a sign-in proof, a recovery proof or an access token. */
export function isProof(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** The keyed hash that stands for a tag's name. */
export function isTagId(value: unknown): value is string {
  return typeof value === "string" && /^t1\.[A-Za-z0-9_-]{43}$/.test(value);
}

/** How a passcode becomes a key. Public: the sign-in screen needs it first. */
export interface KdfParams {
  alg: "argon2id";
  /** base64, 16 bytes. */
  salt: string;
  /** Memory in KiB. */
  m: number;
  /** Passes. */
  t: number;
  /** Lanes. */
  p: number;
}

/**
 * The least a client will run with (OWASP's floor), and the most. The
 * parameters come from the server: a hostile one could ask for a single
 * cheap pass and then guess the passcode from the sign-in proof at leisure,
 * or for more memory than the device has.
 */
const KDF_FLOOR = { m: 19_456, t: 2, p: 1 } as const;
const KDF_CEILING = { m: 262_144, t: 10, p: 4 } as const;

export function isKdfParams(value: unknown): value is KdfParams {
  if (!value || typeof value !== "object") return false;
  const kdf = value as Partial<KdfParams>;
  if (kdf.alg !== "argon2id" || typeof kdf.salt !== "string") return false;
  if (!/^[A-Za-z0-9+/]{22}==$/.test(kdf.salt)) return false;
  return (["m", "t", "p"] as const).every((name) => {
    const cost = kdf[name];
    return Number.isSafeInteger(cost) && (cost as number) >= KDF_FLOOR[name] && (cost as number) <= KDF_CEILING[name];
  });
}

/** What a passcode contributes to the server's record. */
export interface PasscodeRecord {
  kdf: KdfParams;
  proof: string;
  wrappedKey: string;
}

/** Everything the server keeps about a notebook's keys, none of which opens it. */
export interface NotebookSetup extends PasscodeRecord {
  recoveryProof: string;
  recoveryWrappedKey: string;
  inboxPublic: string;
  sealedInbox: string;
}

export function isPasscodeRecord(value: unknown): value is PasscodeRecord {
  const record = value as Partial<PasscodeRecord> | null;
  return Boolean(record) && typeof record === "object" && isKdfParams(record?.kdf) && isProof(record?.proof) && isSealedMeta(record?.wrappedKey);
}

export function isNotebookSetup(value: unknown): value is NotebookSetup {
  const setup = value as Partial<NotebookSetup> | null;
  return (
    isPasscodeRecord(value) &&
    isProof(setup?.recoveryProof) &&
    isSealedMeta(setup?.recoveryWrappedKey) &&
    typeof setup?.inboxPublic === "string" &&
    /^[A-Za-z0-9_-]{87}$/.test(setup.inboxPublic) &&
    isSealedMeta(setup.sealedInbox)
  );
}
