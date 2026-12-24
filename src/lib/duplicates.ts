// Memos that look like copies of each other, for the Storage view to offer
// for clean-up. Three reasons, strongest first:
//   - same text: identical once whitespace is evened out (and the same
//     pictures, by shape and size) — the excerpt pasted twice;
//   - nearly the same / very similar: their vectors are within the duplicate
//     floor (similarPairs.findSimilarPairs) — a copy with a line edited;
//   - same link: both cite one page (tracking parameters and a trailing
//     slash aside) — the article clipped on two different days.
// Nothing is merged or removed here; the reader decides, memo by memo.

import { isImageUrl, MD_IMAGE_PATTERN, splitTrailingPunct, URL_PATTERN } from "./content";
import { DUPLICATE_FLOOR } from "./semanticNeighbors";
import type { SimilarPair } from "./similarPairs";
import type { Memo } from "./types";

export type DuplicateReason = "same-text" | "nearly-same" | "similar" | "same-link";

export interface DuplicateGroup {
  reason: DuplicateReason;
  /** Newest first. */
  ids: string[];
  /** Cosine of the pair that formed a semantic group. */
  score?: number;
  /** The shared address, for a same-link group. */
  link?: string;
}

/** At or above this a semantic pair reads "Nearly the same"; below, "Very similar". */
export const NEARLY_SAME_SCORE = 0.97;

// Memo objects are immutable snapshots (see tags.ts), so both per-memo keys
// are cached on the object: a sync while the Storage view is open re-reads
// only the memos it changed.
const textKeys = new WeakMap<Memo, string | null>();
const memoLinks = new WeakMap<Memo, Map<string, string>>();

function textKey(memo: Memo): string | null {
  if (textKeys.has(memo)) return textKeys.get(memo)!;
  const text = memo.content.trim().replace(/\s+/g, " ");
  const pictures = memo.images
    .map((image) => `${image.width}x${image.height}:${image.bytes}`)
    .sort()
    .join(",");
  const key = text ? `${pictures}|${text}` : null;
  textKeys.set(memo, key);
  return key;
}

/** Query parameters that only say where a link was shared from. */
const TRACKING_PARAM = /^(utm_\w+|fbclid|gclid|igshid|mc_cid|mc_eid|ref_src|si|spm|share_source|share_medium|share_from|vd_source)$/i;

/**
 * The address two memos must share to count as citing the same page, or null
 * for one that names no page: a site's front door ("https://github.com") is
 * shared by memos that have nothing else in common.
 */
export function linkKey(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  for (const name of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(name)) url.searchParams.delete(name);
  url.searchParams.sort();
  const path = url.pathname.replace(/\/+$/, "");
  const query = url.searchParams.toString();
  if (!path && !query) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  return `${host}${url.port ? `:${url.port}` : ""}${path}${query ? `?${query}` : ""}`;
}

/** The pages a memo links to (pictures aside), keyed by linkKey. */
export function linksOf(memo: Memo): Map<string, string> {
  const cached = memoLinks.get(memo);
  if (cached) return cached;
  const links = new Map<string, string>();
  const text = memo.content.replace(MD_IMAGE_PATTERN, " ");
  for (const match of text.matchAll(URL_PATTERN)) {
    const { url } = splitTrailingPunct(match[0]);
    if (isImageUrl(url)) continue;
    const key = linkKey(url);
    if (key && !links.has(key)) links.set(key, url);
  }
  memoLinks.set(memo, links);
  return links;
}

const newestFirst = (byId: ReadonlyMap<string, Memo>) => (a: string, b: string) => {
  const left = byId.get(a)?.createdAt ?? "";
  const right = byId.get(b)?.createdAt ?? "";
  return left < right ? 1 : left > right ? -1 : 0;
};

/**
 * Group the notebook's look-alikes. `memos` should be the live notebook
 * (Trash aside); `pairs` are the semantic pairs, when the index has them.
 * A memo appears in at most one same-text group and one semantic group;
 * a pair already explained by identical text is not repeated as a semantic
 * one, nor a link group whose memos are all one same-text group.
 */
export function groupDuplicates(memos: readonly Memo[], pairs: readonly SimilarPair[] | null = null): DuplicateGroup[] {
  // Unreadable memos share one placeholder. Neither it nor a stale pair
  // from an earlier index says anything about their actual contents.
  const byId = new Map<string, Memo>();
  for (const memo of memos) if (!memo.unreadable) byId.set(memo.id, memo);
  const order = newestFirst(byId);

  const byText = new Map<string, string[]>();
  for (const memo of byId.values()) {
    const key = textKey(memo);
    if (!key) continue;
    const ids = byText.get(key);
    if (ids) ids.push(memo.id);
    else byText.set(key, [memo.id]);
  }
  const sameText: DuplicateGroup[] = [];
  const textGroupOf = new Map<string, number>();
  for (const ids of byText.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) textGroupOf.set(id, sameText.length);
    sameText.push({ reason: "same-text", ids: ids.sort(order) });
  }

  // Leader clustering: pairs closest first; a memo joins a group only if it
  // is itself within the floor of that group's first pair — so a chain of
  // look-alikes (A ~ B ~ C ~ D) never snowballs into one long group.
  const semantic: Array<DuplicateGroup & { lead: [string, string] }> = [];
  if (pairs) {
    const scoreOf = new Map<string, number>();
    for (const pair of pairs) scoreOf.set(pair.a < pair.b ? `${pair.a}|${pair.b}` : `${pair.b}|${pair.a}`, pair.score);
    const close = (x: string, y: string) => (scoreOf.get(x < y ? `${x}|${y}` : `${y}|${x}`) ?? 0) >= DUPLICATE_FLOOR;
    const groupOf = new Map<string, number>();
    for (const pair of [...pairs].sort((x, y) => y.score - x.score)) {
      if (!byId.has(pair.a) || !byId.has(pair.b)) continue;
      const textA = textGroupOf.get(pair.a);
      if (textA !== undefined && textA === textGroupOf.get(pair.b)) continue;
      const inA = groupOf.get(pair.a);
      const inB = groupOf.get(pair.b);
      if (inA === undefined && inB === undefined) {
        groupOf.set(pair.a, semantic.length);
        groupOf.set(pair.b, semantic.length);
        semantic.push({
          reason: pair.score >= NEARLY_SAME_SCORE ? "nearly-same" : "similar",
          ids: [pair.a, pair.b],
          score: pair.score,
          lead: [pair.a, pair.b]
        });
        continue;
      }
      if (inA !== undefined && inB !== undefined) continue;
      const group = semantic[(inA ?? inB)!];
      const joiner = inA === undefined ? pair.a : pair.b;
      if (group.lead.every((id) => close(id, joiner))) {
        group.ids.push(joiner);
        groupOf.set(joiner, inA ?? inB!);
      }
    }
  }

  const byLink = new Map<string, { url: string; ids: string[] }>();
  for (const memo of byId.values()) {
    for (const [key, url] of linksOf(memo)) {
      const entry = byLink.get(key);
      if (entry) entry.ids.push(memo.id);
      else byLink.set(key, { url, ids: [memo.id] });
    }
  }
  const sameLink: DuplicateGroup[] = [];
  for (const { url, ids } of byLink.values()) {
    if (ids.length < 2) continue;
    const textGroup = textGroupOf.get(ids[0]);
    if (textGroup !== undefined && ids.every((id) => textGroupOf.get(id) === textGroup)) continue;
    sameLink.push({ reason: "same-link", ids: ids.sort(order), link: url });
  }

  const latest = (group: DuplicateGroup) => byId.get(group.ids[0])?.createdAt ?? "";
  sameText.sort((a, b) => (latest(a) < latest(b) ? 1 : latest(a) > latest(b) ? -1 : 0));
  sameLink.sort((a, b) => b.ids.length - a.ids.length || (latest(a) < latest(b) ? 1 : latest(a) > latest(b) ? -1 : 0));
  return [
    ...sameText,
    ...semantic.map((group): DuplicateGroup => ({ reason: group.reason, ids: group.ids.sort(order), score: group.score })),
    ...sameLink
  ];
}
