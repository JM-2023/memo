// Changes to the tags in memo text: a rename or removal across the notebook,
// a tag added to a selection. The server cannot read the text, so each is
// done here and sent as a batch of re-encrypted memos. Every write carries
// the version it started from; a memo that changed meanwhile comes back and
// is done again from its new text.

import { carryTagRename, keysHidingTag } from "./accessKeys";
import { sealMemoText, memoKeyOf } from "./e2ee";
import { MAX_CONTENT_CHARS, rewriteIssue, type MemoBodyIssue } from "./memoRules";
import { connectedNotebook } from "./notebook";
import { ApiError, AuthRequiredError, request, type ApiErrorParams } from "./request";
import { appendTagToContent, isValidTagPath, renameTagInContent, tagMatches, tagRenamePathsOverlap, tagsOf } from "./tags";
import { tagRewriteBlockers } from "./tagRewriteBlockers";
import type { Memo, TagMeta } from "./types";
import { openVaultOrThrow } from "./vault";
import { openMemo, openTags, sealTag, type WireMemo, type WireTag } from "./wire";

/** Server ceiling: a rewrite is one statement per memo (functions/api/memos/batch.ts). */
export const MEMO_TAG_BATCH_CHUNK = 30;
/** Server ceiling (functions/api/tags/pin.ts). */
const TAG_PIN_CHUNK = 200;
/** Times a memo that keeps changing on another device is redone. */
const REWRITE_ROUNDS = 3;
/** Memos a refused rewrite names, so the reader can find them. */
const MAX_BLOCKED_IDS = 8;

export interface MemoBatchFailure {
  id: string;
  code: string;
  params?: ApiErrorParams;
}

export interface TagMutationResponse {
  memos: Memo[];
  tags: TagMeta[];
  updated: number;
}

/** Share of a multi-request job finished so far, 0–1. */
export type ProgressListener = (fraction: number) => void;

interface RewriteAnswer {
  written: { id: string; seq: number; updatedAt: string }[];
  stale: WireMemo[];
  failed: MemoBatchFailure[];
}

export interface RewriteResult {
  /** The memos as they now are, wherever that differs from the caller's copy. */
  memos: Memo[];
  /** Memos whose text the rewrite changed. */
  updated: number;
  /** Already as wanted, at the caller's version. */
  unchanged: string[];
  failed: MemoBatchFailure[];
}

function failureOf(id: string, issue: MemoBodyIssue): MemoBatchFailure {
  return issue === "MEMO_CONTENT_TOO_LONG" ? { id, code: issue, params: { max: MAX_CONTENT_CHARS } } : { id, code: issue };
}

/**
 * Rewrite the text of many memos, a chunk per request. `settled` counts the
 * memos dealt with. A failed request stops the run: with `keepGoing` its memos
 * and the rest are reported as failed, otherwise it throws.
 */
export async function rewriteMemos(
  memos: readonly Memo[],
  rewrite: (content: string) => string,
  options: { trashedToo?: boolean; keepGoing?: boolean; onSettled?: (settled: number) => void } = {}
): Promise<RewriteResult> {
  const { keys } = openVaultOrThrow();
  const result: RewriteResult = { memos: [], updated: 0, unchanged: [], failed: [] };
  let round: readonly Memo[] = memos;
  let settled = 0;
  for (let attempt = 0; round.length > 0; attempt += 1) {
    const again: Memo[] = [];
    for (let start = 0; start < round.length; start += MEMO_TAG_BATCH_CHUNK) {
      const chunk = round.slice(start, start + MEMO_TAG_BATCH_CHUNK);
      const next = new Map<string, Memo>();
      for (const memo of chunk) {
        const content = memo.unreadable ? memo.content : rewrite(memo.content);
        const issue = rewriteIssue(memo.content, content, memo.images.length);
        if (memo.unreadable) result.failed.push({ id: memo.id, code: "MEMO_UNREADABLE" });
        else if (issue) result.failed.push(failureOf(memo.id, issue));
        else if (content !== memo.content) next.set(memo.id, { ...memo, content });
        // Another device got there first: hand its version over.
        else if (attempt > 0) result.memos.push(memo);
        else result.unchanged.push(memo.id);
      }
      let requeued = 0;
      if (next.size > 0) {
        try {
          const items = await Promise.all(
            [...next.values()].map(async (memo) => ({
              id: memo.id,
              expectedSeq: memo.seq,
              content: await sealMemoText(await memoKeyOf(keys, memo.id, memo.sealedKey), memo.id, memo.content)
            }))
          );
          const answer = await request<RewriteAnswer>("/api/memos/batch", {
            method: "POST",
            body: JSON.stringify({ op: "rewrite", trashedToo: options.trashedToo, items })
          });
          for (const { id, seq, updatedAt } of answer.written) {
            result.memos.push({ ...(next.get(id) as Memo), seq, updatedAt });
            result.updated += 1;
          }
          result.failed.push(...answer.failed);
          for (const wire of answer.stale) {
            if (attempt + 1 >= REWRITE_ROUNDS) result.failed.push({ id: wire.id, code: "VERSION_CONFLICT" });
            else {
              again.push(await openMemo(keys, wire));
              requeued += 1;
            }
          }
        } catch (cause) {
          if (!options.keepGoing || cause instanceof AuthRequiredError) throw cause;
          const code = cause instanceof ApiError ? cause.code : "REQUEST_FAILED";
          const params = cause instanceof ApiError ? cause.params : undefined;
          const rest = [...next.keys(), ...round.slice(start + chunk.length).map((memo) => memo.id), ...again.map((memo) => memo.id)];
          result.failed.push(...rest.map((id) => ({ id, code, params })));
          options.onSettled?.(memos.length);
          return result;
        }
      }
      settled += chunk.length - requeued;
      options.onSettled?.(settled);
    }
    round = again;
  }
  return result;
}

/** Add one tag to each memo of a selection. */
export function tagMemos(memos: readonly Memo[], tag: string, onSettled?: (settled: number) => void): Promise<RewriteResult> {
  if (!isValidTagPath(tag)) throw new ApiError("TAG_INVALID", 400, "The tag name is invalid.");
  return rewriteMemos(memos, (content) => appendTagToContent(content, tag), { keepGoing: true, onSettled });
}

interface TagPinRequest {
  path: string;
  pinned: boolean;
  /** Kept when a renamed tag takes its pin along; otherwise now. */
  pinnedAt?: string;
}

async function pinTags(pins: readonly TagPinRequest[]): Promise<TagMeta[]> {
  const { keys } = openVaultOrThrow();
  const tags: TagMeta[] = [];
  for (let start = 0; start < pins.length; start += TAG_PIN_CHUNK) {
    const body = await Promise.all(
      pins.slice(start, start + TAG_PIN_CHUNK).map(async ({ path, pinned, pinnedAt }) => ({ ...(await sealTag(keys, path)), pinned, pinnedAt }))
    );
    const answer = await request<{ tags: WireTag[] }>("/api/tags/pin", { method: "POST", body: JSON.stringify({ tags: body }) });
    tags.push(...(await openTags(keys, answer.tags)));
  }
  return tags;
}

export async function pinTag(path: string, pinned: boolean): Promise<{ tag: TagMeta }> {
  const [tag] = await pinTags([{ path, pinned }]);
  return { tag };
}

async function mutateTag(from: string, to: string | null, onProgress?: ProgressListener, revealing = false): Promise<TagMutationResponse> {
  const notebook = connectedNotebook();
  if (!notebook) throw new Error("No notebook is connected");
  if (!notebook.complete()) throw new ApiError("NOTEBOOK_LOADING", 409, "Your older memos are still loading.");
  // A memo tagged on another device a moment ago belongs to the job too.
  await notebook.refresh();

  const carrying: Memo[] = [];
  for (const memo of notebook.memos()) {
    if (!memo.unreadable && tagsOf(memo).some((tag) => tagMatches(tag, from))) carrying.push(memo);
  }
  const pinned = [...notebook.tags()].filter((tag) => tag.pinnedAt !== null && tagMatches(tag.path, from));
  if (carrying.length === 0 && pinned.length === 0) throw new ApiError("TAG_NOT_FOUND", 404, "Tag not found");

  const moved = (path: string) => `${to}${path.slice(from.length)}`;
  if (to !== null) {
    const paths = [...carrying.flatMap(tagsOf).filter((tag) => tagMatches(tag, from)), ...pinned.map((tag) => tag.path)];
    if (!paths.every((path) => isValidTagPath(moved(path)))) {
      throw new ApiError("TAG_INVALID", 400, "The renamed tag path is too long.");
    }
  }
  // Nothing is sent unless every memo can take the change.
  const { empty, tooLong } = tagRewriteBlockers(carrying, from, to);
  if (empty.length + tooLong.length > 0) {
    throw new ApiError("TAG_REWRITE_BLOCKED", 409, "Some memos would be left empty or too long. Edit them first.", {
      empty: empty.length,
      tooLong: tooLong.length,
      max: MAX_CONTENT_CHARS,
      ids: [...empty, ...tooLong].slice(0, MAX_BLOCKED_IDS).map((memo) => memo.id).join(",")
    });
  }

  if (to !== null) {
    const inUse = [...notebook.memos()].some((memo) => tagsOf(memo).some((tag) => tagMatches(tag, to)));
    await carryTagRename(from, to, inUse);
  } else if (!revealing) {
    const hiding = await keysHidingTag(from);
    if (hiding.length > 0) {
      throw new ApiError("TAG_HIDDEN_FROM_AI", 409, "AI access keys hide the memos with this tag.", { keys: hiding.map((key) => key.name).join(", ") });
    }
  }

  const { memos, updated } = await rewriteMemos(carrying, (content) => renameTagInContent(content, from, to), {
    trashedToo: true,
    onSettled: (settled) => onProgress?.(Math.min(1, settled / Math.max(1, carrying.length)))
  });

  const pins: TagPinRequest[] = pinned.map((tag) => ({ path: tag.path, pinned: false }));
  if (to !== null) {
    // A name that was pinned already keeps its own date.
    const taken = new Set([...notebook.tags()].filter((tag) => tag.pinnedAt !== null).map((tag) => tag.path));
    for (const tag of pinned) {
      if (!taken.has(moved(tag.path))) pins.push({ path: moved(tag.path), pinned: true, pinnedAt: tag.pinnedAt ?? undefined });
    }
  }
  return { memos, tags: await pinTags(pins), updated };
}

/** Rewrites #from (and descendants) in every memo, Trash included; pins move along. */
export async function renameTag(from: string, to: string, onProgress?: ProgressListener): Promise<TagMutationResponse> {
  if (!isValidTagPath(from) || !isValidTagPath(to) || tagRenamePathsOverlap(from, to)) {
    throw new ApiError("TAG_INVALID", 400, "The tag name is invalid.");
  }
  if (from === to) throw new ApiError("TAG_NAME_UNCHANGED", 400, "The new tag name is unchanged.");
  return mutateTag(from, to, onProgress);
}

/**
 * Strips the #tag token (and descendants) out of every memo's text. Refused
 * with TAG_HIDDEN_FROM_AI while an access key hides that tag, unless the
 * owner knows (`revealing`): without it, the assistant sees those memos.
 */
export async function removeTag(path: string, onProgress?: ProgressListener, revealing = false): Promise<TagMutationResponse> {
  if (!isValidTagPath(path)) throw new ApiError("TAG_INVALID", 400, "The tag name is invalid.");
  return mutateTag(path, null, onProgress, revealing);
}
