// Memo-to-memo similarity over the vectors semantic search already holds.
// Nothing here runs the model: every memo with text was embedded when the
// index was built, so "which memos are close to this one" is arithmetic on
// those vectors — a dot product per memo, on this device, offline.
//
// Search ranks a memo by its best chunk against a query. Comparing two memos
// wants one vector per memo instead: the mean of its chunk vectors,
// renormalized (a short memo is one chunk, so its vector is unchanged). The
// table is built once per index object and cached on it.

import { EMBEDDING_DIM } from "./modelRuntime";
import type { SemanticIndex } from "./semanticIndex";

export interface MemoVectors {
  /** Memo ids, one per slot. */
  ids: string[];
  /** One unit vector per memo, packed row-major: ids.length × EMBEDDING_DIM. */
  vectors: Float32Array;
  /** Memo id → slot. */
  slots: ReadonlyMap<string, number>;
}

/**
 * How close two memos must be to be shown as related. Search's floor (0.74)
 * answers a short query against a passage; two passages of the same encoder
 * share more of their form, so the bar between them sits a little higher.
 */
export const RELATED_FLOOR = 0.78;
export const RELATED_LIMIT = 5;
/** Neighbours each memo consults when tags are suggested for it. */
export const TAG_NEIGHBORS = 12;
export const TAG_SUGGESTION_LIMIT = 3;
/** One neighbour this close can carry a tag suggestion alone. */
const TAG_SOLO_SCORE = 0.9;
/** A selection consults at most this many of its memos (its first ones). */
const TAG_SUGGESTION_TARGETS = 32;
/** Cosine at or above which two memos are offered as near-duplicates. */
export const DUPLICATE_FLOOR = 0.92;

const tables = new WeakMap<SemanticIndex, MemoVectors>();

/** The per-memo table for an index, cached on the index object. */
export function memoVectorsOf(index: SemanticIndex): MemoVectors {
  const cached = tables.get(index);
  if (cached) return cached;
  // A local, not the imported binding: some module transforms turn every
  // read of an import into a property lookup, inside the hottest loop.
  const D = EMBEDDING_DIM;
  const slots = new Map<string, number>();
  const ids: string[] = [];
  for (const row of index.rows) {
    if (slots.has(row.id)) continue;
    slots.set(row.id, ids.length);
    ids.push(row.id);
  }
  const vectors = new Float32Array(ids.length * D);
  const source = index.vectors;
  for (let row = 0; row < index.rows.length; row += 1) {
    const base = slots.get(index.rows[row].id)! * D;
    const from = row * D;
    for (let k = 0; k < D; k += 1) vectors[base + k] += source[from + k];
  }
  for (let slot = 0; slot < ids.length; slot += 1) {
    const base = slot * D;
    let norm = 0;
    for (let k = 0; k < D; k += 1) norm += vectors[base + k] * vectors[base + k];
    if (norm <= 0) continue;
    const scale = 1 / Math.sqrt(norm);
    for (let k = 0; k < D; k += 1) vectors[base + k] *= scale;
  }
  const table: MemoVectors = { ids, vectors, slots };
  tables.set(index, table);
  return table;
}

export interface Neighbor {
  id: string;
  score: number;
}

export interface NeighborOptions {
  limit: number;
  floor: number;
  /** Only memos this accepts are ranked (a live, untrashed memo, say). */
  accept?: (id: string) => boolean;
}

/**
 * The memos closest to `id`, best first, at or above the floor; the memo
 * itself is never among them. Null when `id` has no vector yet (no text, or
 * not indexed).
 */
export function nearestMemos(table: MemoVectors, id: string, { limit, floor, accept }: NeighborOptions): Neighbor[] | null {
  const source = table.slots.get(id);
  if (source === undefined) return null;
  const D = EMBEDDING_DIM;
  const { ids, vectors } = table;
  const query = vectors.subarray(source * D, (source + 1) * D);
  const best: Neighbor[] = [];
  for (let slot = 0; slot < ids.length; slot += 1) {
    if (slot === source) continue;
    const base = slot * D;
    // Four running sums: independent chains the CPU can overlap (D is a
    // multiple of four).
    let d0 = 0;
    let d1 = 0;
    let d2 = 0;
    let d3 = 0;
    for (let k = 0; k < D; k += 4) {
      d0 += vectors[base + k] * query[k];
      d1 += vectors[base + k + 1] * query[k + 1];
      d2 += vectors[base + k + 2] * query[k + 2];
      d3 += vectors[base + k + 3] * query[k + 3];
    }
    const dot = d0 + d1 + d2 + d3;
    if (dot < floor || (best.length === limit && dot <= best[best.length - 1].score)) continue;
    const candidate = ids[slot];
    if (accept && !accept(candidate)) continue;
    // A short list kept sorted by insertion: limit is a handful.
    let at = best.length;
    while (at > 0 && best[at - 1].score < dot) at -= 1;
    best.splice(at, 0, { id: candidate, score: dot });
    if (best.length > limit) best.pop();
  }
  return best;
}

export interface TagSuggestionOptions {
  /** Tags already on the target (or on every one of them): never suggested. */
  owned?: ReadonlySet<string>;
  limit?: number;
  /** Only memos this accepts are consulted. */
  accept?: (id: string) => boolean;
}

/**
 * Tags to offer for `targetIds`, by a vote of their nearest tagged memos:
 * each neighbour adds its similarity to every tag it carries. A tag needs two
 * neighbours behind it, or one very close one, so a single loosely related
 * memo never decides. Strongest first; empty when nothing qualifies or no
 * target has a vector yet.
 */
export function recommendTags(
  table: MemoVectors,
  targetIds: readonly string[],
  tagsOf: (id: string) => readonly string[],
  { owned, limit = TAG_SUGGESTION_LIMIT, accept }: TagSuggestionOptions = {}
): string[] {
  const targets = new Set(targetIds);
  const votes = new Map<string, { weight: number; support: number; best: number }>();
  let consulted = 0;
  for (const target of targetIds) {
    if (consulted >= TAG_SUGGESTION_TARGETS) break;
    const neighbors = nearestMemos(table, target, {
      limit: TAG_NEIGHBORS,
      floor: RELATED_FLOOR,
      accept: (id) => !targets.has(id) && (!accept || accept(id)) && tagsOf(id).length > 0
    });
    if (!neighbors) continue;
    consulted += 1;
    for (const neighbor of neighbors) {
      for (const tag of new Set(tagsOf(neighbor.id))) {
        if (owned?.has(tag)) continue;
        const vote = votes.get(tag) ?? { weight: 0, support: 0, best: 0 };
        vote.weight += neighbor.score;
        vote.support += 1;
        vote.best = Math.max(vote.best, neighbor.score);
        votes.set(tag, vote);
      }
    }
  }
  return [...votes]
    .filter(([, vote]) => vote.support >= 2 || vote.best >= TAG_SOLO_SCORE)
    .sort((a, b) => b[1].weight - a[1].weight || b[1].support - a[1].support || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, limit)
    .map(([tag]) => tag);
}

export interface SimilarPair {
  a: string;
  b: string;
  score: number;
}

export interface PairSearchOptions {
  floor?: number;
  accept?: (id: string) => boolean;
  /** Return false to stop; the search then resolves to null. */
  shouldContinue?: () => boolean;
  /** Fraction of the comparisons done, 0–1, at each yield. */
  onProgress?: (done: number) => void;
}

/** Dimensions summed between bail-out checks. */
const PAIR_BLOCK = 32;
/** Main-thread budget per slice of the pair search. */
const PAIR_SLICE_MS = 8;

async function yieldToMainThread(): Promise<void> {
  const scheduler = (globalThis as typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === "function") {
    await scheduler.yield();
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Every pair of memos at or above the floor, closest first. All pairs are
 * compared, but cheaply: for unit vectors cos ≥ floor is the same as squared
 * distance ≤ 2 − 2·floor, a partial sum of squared differences only grows,
 * and summing the dimensions in order of how much they vary across the
 * notebook makes an unrelated pair cross that bound within the first block or
 * two — so most of the 384 dimensions are never visited. Exact: a pair is
 * dropped only once it provably cannot qualify. Runs in time-boxed slices.
 */
export async function findSimilarPairs(
  table: MemoVectors,
  { floor = DUPLICATE_FLOOR, accept, shouldContinue, onProgress }: PairSearchOptions = {}
): Promise<SimilarPair[] | null> {
  const D = EMBEDDING_DIM;
  const members: number[] = [];
  for (let slot = 0; slot < table.ids.length; slot += 1) {
    if (accept && !accept(table.ids[slot])) continue;
    const base = slot * D;
    let norm = 0;
    for (let k = 0; k < D; k += 1) norm += table.vectors[base + k] * table.vectors[base + k];
    if (norm > 0) members.push(slot);
  }
  const n = members.length;
  onProgress?.(0);
  if (n < 2) {
    onProgress?.(1);
    return [];
  }

  // Dimensions by variance across the members, widest first.
  const mean = new Float64Array(D);
  const spread = new Float64Array(D);
  for (const slot of members) {
    const base = slot * D;
    for (let k = 0; k < D; k += 1) mean[k] += table.vectors[base + k];
  }
  for (let k = 0; k < D; k += 1) mean[k] /= n;
  for (const slot of members) {
    const base = slot * D;
    for (let k = 0; k < D; k += 1) {
      const delta = table.vectors[base + k] - mean[k];
      spread[k] += delta * delta;
    }
  }
  const order = Array.from({ length: D }, (_, k) => k).sort((a, b) => spread[b] - spread[a]);
  const packed = new Float32Array(n * D);
  for (let i = 0; i < n; i += 1) {
    const base = members[i] * D;
    for (let k = 0; k < D; k += 1) packed[i * D + k] = table.vectors[base + order[k]];
  }

  const bound = 2 - 2 * floor;
  const pairs: SimilarPair[] = [];
  const total = (n * (n - 1)) / 2;
  let done = 0;
  let sliceStart = performance.now();
  for (let i = 0; i < n - 1; i += 1) {
    const iBase = i * D;
    for (let j = i + 1; j < n; j += 1) {
      const jBase = j * D;
      let sum = 0;
      let k = 0;
      while (k < D) {
        const end = Math.min(k + PAIR_BLOCK, D);
        for (; k < end; k += 1) {
          const delta = packed[iBase + k] - packed[jBase + k];
          sum += delta * delta;
        }
        if (sum > bound) break;
      }
      if (sum <= bound) pairs.push({ a: table.ids[members[i]], b: table.ids[members[j]], score: 1 - sum / 2 });
    }
    done += n - 1 - i;
    if (performance.now() - sliceStart >= PAIR_SLICE_MS) {
      onProgress?.(done / total);
      await yieldToMainThread();
      if (shouldContinue && !shouldContinue()) return null;
      sliceStart = performance.now();
    }
  }
  if (shouldContinue && !shouldContinue()) return null;
  onProgress?.(1);
  pairs.sort((x, y) => y.score - x.score);
  return pairs;
}
