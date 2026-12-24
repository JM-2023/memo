// What is left of the server-side encryption this app used before it became
// end-to-end encrypted, plus the key that locks a device's local copies.
//
// Memo text used to be sealed here with AES-256-GCM under MEMO_ENC_KEY. A
// notebook from that time still holds such rows until its owner upgrades, so
// this file can open them for the upgrade (functions/api/e2ee/) and nothing
// else. It never writes them; once the upgrade is finished the key can go.
//
// Stored format: "enc1:" + base64(iv[12] ‖ ciphertext‖tag[16]).

import type { AppEnv } from "./types";
import { nowIso } from "./response";

const ENC_PREFIX = "enc1:";

/** A row this server cannot open must never be mistaken for ordinary text. */
export class DecryptionError extends Error {
  constructor(message = "Memo content could not be decrypted.") {
    super(message);
    this.name = "DecryptionError";
  }
}

const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  // String.fromCharCode(...spread) overflows the stack on big payloads, so
  // build the binary string in chunks.
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// One import per isolate; the env value never changes within a deployment.
const keyCache = new Map<string, Promise<CryptoKey>>();

async function importContentKey(env: AppEnv): Promise<CryptoKey | null> {
  const hex = (env.MEMO_ENC_KEY ?? "").trim();
  if (hex && !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new DecryptionError("MEMO_ENC_KEY is malformed.");
  }
  if (!hex) return null;
  let cached = keyCache.get(hex);
  if (!cached) {
    const bytes = new Uint8Array(32);
    for (let index = 0; index < 32; index += 1) bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
    cached = crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    keyCache.set(hex, cached);
  }
  return cached;
}

/** Plaintext of a stored row from before the upgrade, whichever way it was stored. */
export async function openLegacyContent(env: AppEnv, stored: string, format: string): Promise<string> {
  if (format === "plain") return stored;
  if (format !== "enc1") throw new DecryptionError(`Unsupported memo content format: ${format}`);
  const key = await importContentKey(env);
  if (!key) throw new DecryptionError("MEMO_ENC_KEY is missing for encrypted content.");
  try {
    const combined = base64ToBytes(stored.slice(ENC_PREFIX.length));
    // Minimum valid payload is 28 bytes: 12-byte IV + 16-byte GCM tag around an
    // EMPTY plaintext — image-only memos store content "".
    if (!stored.startsWith(ENC_PREFIX) || combined.byteLength < 28) throw new Error("Invalid encrypted payload");
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.subarray(0, 12) }, key, combined.subarray(12));
    return decoder.decode(plaintext);
  } catch (cause) {
    throw new DecryptionError(cause instanceof Error ? `Memo content could not be decrypted: ${cause.message}` : undefined);
  }
}

const CACHE_KEY_SETTING = "client_cache_key";

/** The cache-key row read, for a caller that batches it with its own lookups. */
export function cacheKeyLookup(db: Pick<D1Database, "prepare">): D1PreparedStatement {
  return db.prepare("SELECT value_json FROM app_settings WHERE key = ?").bind(CACHE_KEY_SETTING);
}

/** Make the next authenticated response mint a new key; the caller's transaction decides whether. */
export function retireCacheKey(db: Pick<D1Database, "prepare">, predicateSql: string, bindings: unknown[]): D1PreparedStatement {
  return db.prepare(`DELETE FROM app_settings WHERE key = ? AND ${predicateSql}`).bind(CACHE_KEY_SETTING, ...bindings);
}

/**
 * The random key that locks the copy of the notebook key a signed-in device
 * keeps, and through it the device's whole local cache. It is only ever
 * handed out on authenticated responses, so a device that lost its session
 * holds nothing readable; and the server, which has this key, never gets the
 * locked copy. Stable until the passcode changes. Missing
 * rows use insert-and-reread; malformed rows use compare-and-swap-and-reread,
 * so concurrent initializers or repairs always converge on one winner.
 *
 * `prefetched` is a row this request already read through cacheKeyLookup; a
 * valid one is returned without another D1 round trip.
 */
export async function getOrCreateCacheKey(env: AppEnv, prefetched?: { value_json: string } | null): Promise<string> {
  const parseKey = (valueJson: string): string | null => {
    try {
      const parsed = JSON.parse(valueJson) as { key?: unknown };
      if (typeof parsed.key !== "string") return null;
      const bytes = base64ToBytes(parsed.key);
      return bytes.byteLength === 32 && bytesToBase64(bytes) === parsed.key ? parsed.key : null;
    } catch {
      return null;
    }
  };
  const prefetchedKey = prefetched ? parseKey(prefetched.value_json) : null;
  if (prefetchedKey) return prefetchedKey;

  const db = env.DB.withSession("first-primary");
  const read = () => cacheKeyLookup(db).first<{ value_json: string }>();

  const existing = await read();
  const existingKey = existing ? parseKey(existing.value_json) : null;
  if (existingKey) return existingKey;

  const fresh = bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
  const valueJson = JSON.stringify({ key: fresh });
  if (existing) {
    // Compare-and-swap means only one repair wins when concurrent requests read
    // the same malformed value. Every caller rereads that winner below.
    await db
      .prepare("UPDATE app_settings SET value_json = ?, updated_at = ? WHERE key = ? AND value_json = ?")
      .bind(valueJson, nowIso(), CACHE_KEY_SETTING, existing.value_json)
      .run();
  } else {
    await db
      .prepare("INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING")
      .bind(CACHE_KEY_SETTING, valueJson, nowIso())
      .run();
  }

  const persisted = await read();
  const persistedKey = persisted ? parseKey(persisted.value_json) : null;
  if (!persistedKey) throw new Error("The client cache key could not be initialized.");
  return persistedKey;
}
