// What an AI access key may do. The owner's device decides from these rules
// which memos a key can open, the server enforces the part it can see, and
// the MCP server (mcp/) tells the assistant and checks once more.

import { fromBase64Url, toBase64Url, type AccessBundle, type Bytes } from "./e2ee";
import { appendTagToContent, extractTags, isValidTagPath, tagMatches } from "./tags";
import type { Memo } from "./types";

/** none: write-only at most. own: what this key wrote. tags: memos carrying one of `tags`. */
export type ReadRule = "none" | "own" | "tags" | "all";
/** Which memos it may change: none, those it wrote, or any it can read. */
export type WriteRule = "none" | "own" | "readable";

export interface AccessPolicy {
  read: ReadRule;
  /** For `read: "tags"`; a tag covers the ones nested in it. */
  tags: string[];
  /** Memos with one of these stay closed whatever else is allowed. */
  exclude: string[];
  /** ISO time: only memos written from then on. */
  since: string | null;
  images: boolean;
  create: boolean;
  /** Added to every memo it writes. */
  stampTag: string | null;
  edit: WriteRule;
  trash: WriteRule;
  /** Memos it may add or change per UTC day; null for no limit. */
  dailyWrites: number | null;
  expiresAt: string | null;
}

/**
 * The rules as the assistant's side gets them. The names of excluded tags
 * stay behind: they can say as much as the memos they hide.
 */
export interface AgentPolicy extends Omit<AccessPolicy, "exclude"> {
  excludes: boolean;
}

export type AgentBundle = AccessBundle<AgentPolicy>;

/** The part of the rules the server enforces by itself (functions/api/_utils/access.ts). */
export interface AccessRules {
  readScope: "none" | "listed" | "all";
  canImages: boolean;
  canCreate: boolean;
  editScope: WriteRule;
  trashScope: WriteRule;
  dailyWrites: number | null;
  expiresAt: string | null;
}

export const DEFAULT_POLICY: AccessPolicy = {
  read: "none",
  tags: [],
  exclude: [],
  since: null,
  images: false,
  create: true,
  stampTag: null,
  edit: "none",
  trash: "none",
  dailyWrites: null,
  expiresAt: null
};

/** Drops what the rest of the rules make meaningless, so equal permissions are equal policies. */
export function normalizePolicy(policy: AccessPolicy): AccessPolicy {
  const reads = policy.read !== "none";
  // What it wrote itself is all it sees: nothing to pick by tag or date.
  const picks = policy.read === "tags" || policy.read === "all";
  const clean = (tags: readonly string[]) => [...new Set(tags)].sort();
  return {
    ...policy,
    tags: policy.read === "tags" ? clean(policy.tags) : [],
    exclude: picks ? clean(policy.exclude) : [],
    since: picks ? policy.since : null,
    images: reads && policy.images,
    stampTag: policy.create ? policy.stampTag : null,
    // Changing a memo starts from its current text.
    edit: reads ? policy.edit : "none",
    trash: reads ? policy.trash : "none"
  };
}

/** Whether taking `path` off every memo would show this key memos it is hiding now. */
export function hidesTag(policy: AccessPolicy, path: string): boolean {
  return normalizePolicy(policy).exclude.some((hidden) => tagMatches(hidden, path) || tagMatches(path, hidden));
}

/**
 * The same permissions once `from` is called `to`. A hidden tag stays hidden,
 * under the old name too: a rename cut short leaves some memos with it.
 * What the key may read moves along only to a name no memo has yet; onto one
 * in use, it would open memos that were never meant for it.
 */
export function renamedPolicy(policy: AccessPolicy, from: string, to: string, toInUse: boolean): AccessPolicy {
  const moved = (tag: string) => (tagMatches(tag, from) ? to + tag.slice(from.length) : tag);
  const hidden = policy.exclude.flatMap((tag) => (tagMatches(tag, from) ? [moved(tag)] : tagMatches(from, tag) && !tagMatches(to, tag) ? [to] : []));
  return normalizePolicy({
    ...policy,
    exclude: [...policy.exclude, ...hidden],
    tags: toInUse ? policy.tags : policy.tags.map(moved),
    stampTag: policy.stampTag === null || toInUse ? policy.stampTag : moved(policy.stampTag)
  });
}

export type PolicyProblem = "tags-missing" | "tag-invalid" | "nothing-allowed" | "daily-invalid" | "expired" | "stamp-hidden";

/** Why these rules can't be saved, or null. */
export function policyProblem(input: AccessPolicy, now = Date.now()): PolicyProblem | null {
  const policy = normalizePolicy(input);
  const named = [...policy.tags, ...policy.exclude, ...(policy.stampTag === null ? [] : [policy.stampTag])];
  if (!named.every(isValidTagPath)) return "tag-invalid";
  if (policy.read === "none" && !policy.create) return "nothing-allowed";
  if (policy.read === "tags" && policy.tags.length === 0) return "tags-missing";
  if (policy.dailyWrites !== null && (!Number.isSafeInteger(policy.dailyWrites) || policy.dailyWrites < 1 || policy.dailyWrites > 100_000)) {
    return "daily-invalid";
  }
  if (policy.expiresAt !== null && !(Date.parse(policy.expiresAt) > now)) return "expired";
  // Its own memos would be closed to it the moment they were written.
  const stamp = policy.stampTag;
  if (stamp !== null && policy.exclude.some((tag) => tagMatches(stamp, tag))) return "stamp-hidden";
  return null;
}

/** Whether the notebook's own key can stand in for a list: every memo, no exceptions. */
export function readsEverything(policy: AccessPolicy): boolean {
  return policy.read === "all" && policy.exclude.length === 0 && policy.since === null;
}

export function serverRules(input: AccessPolicy): AccessRules {
  const policy = normalizePolicy(input);
  return {
    readScope: policy.read === "none" ? "none" : readsEverything(policy) ? "all" : "listed",
    canImages: policy.images,
    canCreate: policy.create,
    editScope: policy.edit,
    trashScope: policy.trash,
    dailyWrites: policy.dailyWrites,
    expiresAt: policy.expiresAt
  };
}

export function agentPolicy(input: AccessPolicy): AgentPolicy {
  const { exclude, ...policy } = normalizePolicy(input);
  return { ...policy, excludes: exclude.length > 0 };
}

type Judged = Pick<Memo, "content" | "createdAt">;

function allowsText(policy: Pick<AccessPolicy, "read" | "tags" | "since">, memo: Judged, tags: readonly string[], own: boolean): boolean {
  if (policy.read === "none") return false;
  if (policy.read === "own") return own;
  if (policy.since !== null && memo.createdAt < policy.since) return false;
  return policy.read === "all" || tags.some((tag) => policy.tags.some((allowed) => tagMatches(tag, allowed)));
}

/** The owner's side: may this key read this memo? `tags` are the memo's own. */
export function policyAllows(policy: AccessPolicy, accessId: string, memo: Pick<Memo, "content" | "createdAt" | "deletedAt" | "origin" | "unreadable">, tags: readonly string[]): boolean {
  if (memo.deletedAt !== null || memo.unreadable) return false;
  if (tags.some((tag) => policy.exclude.some((hidden) => tagMatches(tag, hidden)))) return false;
  return allowsText(policy, memo, tags, memo.origin === accessId);
}

/** The assistant's side: the same check on the text it opened, as far as it knows the rules. */
export function agentMayRead(policy: AgentPolicy, memo: Judged, own: boolean): boolean {
  return allowsText(policy, memo, extractTags(memo.content), own);
}

/** The text of a new memo, with the tag the owner asked for. */
export function stampContent(policy: Pick<AccessPolicy, "stampTag">, content: string): string {
  return policy.stampTag === null ? content : appendTagToContent(content, policy.stampTag);
}

// ---- The key itself --------------------------------------------------------------------

const KEY_PREFIX = "memokey1_";

export interface AccessKeyParts {
  url: string;
  id: string;
  secret: Bytes;
}

/** One string to paste into the assistant's configuration: where the notebook is, which key, and its secret. */
export function formatAccessKey({ url, id, secret }: AccessKeyParts): string {
  return KEY_PREFIX + toBase64Url(new TextEncoder().encode(JSON.stringify([url, id, toBase64Url(secret)])));
}

/** null for anything but a whole key: a copy cut short must not half work. */
export function parseAccessKey(value: string): AccessKeyParts | null {
  const compact = value.replace(/\s+/g, "");
  if (!compact.startsWith(KEY_PREFIX)) return null;
  try {
    const parts: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(compact.slice(KEY_PREFIX.length))));
    if (!Array.isArray(parts) || parts.length !== 3 || !parts.every((part) => typeof part === "string")) return null;
    const [url, id, encoded] = parts as string[];
    const secret = fromBase64Url(encoded);
    return /^[A-Za-z0-9_-]{1,64}$/.test(id) && secret.byteLength === 32 && URL.canParse(url) ? { url, id, secret } : null;
  } catch {
    return null;
  }
}
