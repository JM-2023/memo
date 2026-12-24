// The owner's side of AI access keys: making them, changing them, and
// keeping what each can open in step with its rules. The server cannot tell
// which memos carry a tag, so a device of the owner's hands a key the memos
// it may read, one sealed key per memo, and takes them back.

import {
  accessSecret,
  everythingKeys,
  fromBase64Url,
  memoKeyBytes,
  openAccessRecord,
  randomBytes,
  sealAccessRecord,
  sealBundle,
  shareMemoKey,
  toBase64Url,
  type AccessSecret,
  type Bytes
} from "./e2ee";
import { agentPolicy, DEFAULT_POLICY, formatAccessKey, hidesTag, normalizePolicy, policyAllows, readsEverything, renamedPolicy, serverRules, type AccessPolicy, type AccessRules, type AgentPolicy } from "./accessPolicy";
import type { NotebookSnapshot } from "./notebook";
import { ApiError, request } from "./request";
import { tagsOf } from "./tags";
import type { Memo } from "./types";
import { openVaultOrThrow, type Vault } from "./vault";

/** Sealed on the server for the owner's devices alone. */
interface OwnerRecord {
  v: 1;
  name: string;
  policy: AccessPolicy;
  secret: string;
}

interface WireAccessKey extends AccessRules {
  id: string;
  paused: boolean;
  record: string;
  rev: number;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  writesToday: number;
  shared: number;
}

export interface AccessKey extends Pick<WireAccessKey, "id" | "paused" | "rev" | "createdAt" | "lastUsedAt" | "writesToday"> {
  name: string;
  policy: AccessPolicy;
  /** null when this device can't open the key's record: it can still be revoked. */
  secret: string | null;
  /** Memos handed to it one by one; a key that reads everything has none. */
  shared: number;
}

const SHARE_CHUNK = 1_000;

async function openKey(vault: Vault, wire: WireAccessKey): Promise<AccessKey> {
  const { id, paused, rev, createdAt, lastUsedAt, writesToday, shared } = wire;
  const key: AccessKey = { id, paused, rev, createdAt, lastUsedAt, writesToday, shared, name: "", policy: DEFAULT_POLICY, secret: null };
  try {
    const record = await openAccessRecord<OwnerRecord>(vault.keys, id, wire.record);
    if (record?.v !== 1) return key;
    return { ...key, name: record.name, policy: { ...DEFAULT_POLICY, ...record.policy }, secret: record.secret };
  } catch {
    return key;
  }
}

export async function listAccessKeys(): Promise<AccessKey[]> {
  const vault = openVaultOrThrow();
  const { keys } = await request<{ keys: WireAccessKey[] }>("/api/access");
  const opened = await Promise.all(keys.map((key) => openKey(vault, key)));
  noteKeys(opened);
  return opened;
}

/** The two records the server keeps for a key, sealed. */
async function sealRecords(vault: Vault, id: string, secret: Bytes, access: AccessSecret, name: string, policy: AccessPolicy) {
  const record: OwnerRecord = { v: 1, name, policy, secret: toBase64Url(secret) };
  const [sealedRecord, bundle] = await Promise.all([
    sealAccessRecord(vault.keys, id, record),
    (async () =>
      sealBundle<AgentPolicy>(access.open, id, {
        v: 1,
        name,
        policy: agentPolicy(policy),
        inbox: vault.keys.inboxPublic,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        everything: readsEverything(policy) ? await everythingKeys(vault.keys, vault.sealedInbox) : undefined
      }))()
  ]);
  return { rules: serverRules(policy), record: sealedRecord, bundle };
}

export async function createAccessKey(name: string, input: AccessPolicy): Promise<AccessKey> {
  const vault = openVaultOrThrow();
  const id = toBase64Url(randomBytes(9));
  const secret = randomBytes(32);
  const access = await accessSecret(secret);
  const { key } = await request<{ key: WireAccessKey }>("/api/access", {
    method: "POST",
    body: JSON.stringify({ id, token: access.token, ...(await sealRecords(vault, id, secret, access, name, normalizePolicy(input))) })
  });
  return adopt(await openKey(vault, key));
}

/** New name or rules, same key: the assistant's configuration stays as it is. */
export async function updateAccessKey(current: AccessKey, name: string, input: AccessPolicy, snapshot?: NotebookSnapshot): Promise<AccessKey> {
  const vault = openVaultOrThrow();
  if (current.secret === null) throw new ApiError("ACCESS_KEY_NOT_FOUND", 404, "This access key can't be opened on this device.");
  const secret = fromBase64Url(current.secret);
  const records = await sealRecords(vault, current.id, secret, await accessSecret(secret), name, normalizePolicy(input));
  const { key } = await request<{ key: WireAccessKey }>(`/api/access/${current.id}`, {
    method: "PUT",
    body: JSON.stringify({ expectedRev: current.rev, snapshot: snapshot && { cursor: snapshot.cursor, syncEpoch: snapshot.syncEpoch }, ...records })
  });
  return adopt(await openKey(vault, key));
}

export async function pauseAccessKey(current: AccessKey, paused: boolean): Promise<AccessKey> {
  const vault = openVaultOrThrow();
  const { key } = await request<{ key: WireAccessKey }>(`/api/access/${current.id}`, {
    method: "PUT",
    body: JSON.stringify({ expectedRev: current.rev, paused })
  });
  return adopt(await openKey(vault, key));
}

export async function revokeAccessKey(id: string): Promise<void> {
  await request(`/api/access/${id}`, { method: "DELETE" });
  known = known?.filter((key) => key.id !== id) ?? null;
}

export function accessKeyString(key: AccessKey, origin: string): string | null {
  return key.secret === null ? null : formatAccessKey({ url: origin, id: key.id, secret: fromBase64Url(key.secret) });
}

// ---- When a tag changes everywhere -----------------------------------------------------

async function keysForTagChange(): Promise<AccessKey[]> {
  const keys = await listAccessKeys();
  if (keys.some((key) => key.secret === null)) throw new ApiError("TAG_ACCESS_UNREADABLE", 409, "Could not verify all access rules.");
  return keys;
}

/** The keys that keep memos with this tag from their assistant. */
export async function keysHidingTag(path: string): Promise<AccessKey[]> {
  return (await keysForTagChange()).filter((key) => hidesTag(key.policy, path));
}

/** Carry every key's rules over to a tag's new name. Done before any memo gets it, or a hidden one would come into view. */
export async function carryTagRename(from: string, to: string, toInUse: boolean, snapshot?: NotebookSnapshot): Promise<void> {
  for (const key of await keysForTagChange()) {
    const next = renamedPolicy(key.policy, from, to, toInUse);
    if (JSON.stringify(next) !== JSON.stringify(normalizePolicy(key.policy))) await updateAccessKey(key, key.name, next, snapshot);
  }
}

// ---- Keeping the shares in step --------------------------------------------------------

/** Keys as this tab last saw them, and when. */
let known: AccessKey[] | null = null;
let knownAt = 0;
/** Without a key that needs memos handed to it, this long between looks for a new one. */
const LOOK_AGAIN_MS = 5 * 60_000;

function noteKeys(keys: AccessKey[]): void {
  known = keys;
  knownAt = Date.now();
}

function adopt(key: AccessKey): AccessKey {
  known = [key, ...(known ?? []).filter((item) => item.id !== key.id)];
  return key;
}

export function forgetAccessKeys(): void {
  known = null;
  knownAt = 0;
}

const isListed = (key: AccessKey) => key.secret !== null && serverRules(key.policy).readScope === "listed";

export interface ShareChanges {
  add: Memo[];
  remove: string[];
}

/**
 * What to change so a key can read exactly what its rules say. A shared memo
 * this device doesn't have is left alone: it is another device's news, on
 * its way here.
 */
export function shareChanges(key: Pick<AccessKey, "id" | "policy">, memos: Iterable<Memo>, shared: ReadonlySet<string>): ShareChanges {
  const changes: ShareChanges = { add: [], remove: [] };
  for (const memo of memos) {
    const allowed = policyAllows(key.policy, key.id, memo, tagsOf(memo));
    if (allowed && !shared.has(memo.id)) changes.add.push(memo);
    // Trash is closed to every key already, and restoring needs no news.
    else if (!allowed && shared.has(memo.id) && memo.deletedAt === null) changes.remove.push(memo.id);
  }
  return changes;
}

async function syncKey(vault: Vault, key: AccessKey, memos: readonly Memo[], signal?: AbortSignal): Promise<void> {
  const { ids } = await request<{ ids: string[] }>(`/api/access/${key.id}/shares`, { signal });
  const { add, remove } = shareChanges(key, memos, new Set(ids));
  if (add.length + remove.length === 0) return;
  const { open } = await accessSecret(fromBase64Url(key.secret!));
  for (let start = 0; start < Math.max(add.length, remove.length); start += SHARE_CHUNK) {
    const sealed = await Promise.all(
      add.slice(start, start + SHARE_CHUNK).map(async (memo) => ({
        id: memo.id,
        seq: memo.seq,
        key: await shareMemoKey(open, key.id, memo.id, await memoKeyBytes(vault.keys, memo.id, memo.sealedKey))
      }))
    );
    signal?.throwIfAborted();
    await request(`/api/access/${key.id}/shares`, {
      method: "POST",
      body: JSON.stringify({ rev: key.rev, add: sealed, remove: remove.slice(start, start + SHARE_CHUNK) }),
      signal
    });
  }
}

/**
 * Bring every key's memos in line with its rules, from the notebook as the
 * server confirmed it. Runs after each change to the memos; costs nothing
 * while no key works from a list.
 */
export async function syncAccessShares(memos: readonly Memo[], signal?: AbortSignal): Promise<void> {
  if (known !== null && !known.some(isListed) && Date.now() - knownAt < LOOK_AGAIN_MS) return;
  const vault = openVaultOrThrow();
  const keys = await listAccessKeys();
  for (const key of keys.filter(isListed)) {
    try {
      await syncKey(vault, key, memos, signal);
    } catch (cause) {
      // The key was changed or revoked elsewhere meanwhile; the next run sees it as it is.
      if (!(cause instanceof ApiError) || (cause.code !== "VERSION_CONFLICT" && cause.status !== 404)) throw cause;
    }
  }
}
