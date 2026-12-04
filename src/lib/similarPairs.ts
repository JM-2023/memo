// Near-copies across the whole notebook: every pair of memos whose vectors
// sit at or above the duplicate floor. Exact — a pair is dropped only once it
// provably cannot qualify — and cheap twice over:
//
//   - Work is kept. The pairs found so far live here, with the memos they
//     were found among, for the rest of the session. The next search (a sync,
//     a memo trashed in Storage, the Storage view reopened) only compares the
//     memos that are new or whose vector changed; nothing already compared is
//     compared again. A search cut short keeps every memo it finished.
//   - Most of each comparison is skipped. For unit vectors cos ≥ floor is the
//     same as squared distance ≤ 2 − 2·floor, and a partial sum of squared
//     differences only grows, so a pair is dropped the moment it crosses that
//     bound. Each memo is stored so that sum rises as fast as it can: in a
//     big notebook, as its coordinates on the notebook's 32 widest directions
//     (principal components, fitted on a sample) followed by what those leave
//     out; in a small one, where fitting would cost more than it saves, as
//     its own dimensions. Either way the widest come first, an unrelated pair
//     crosses the bound within a few of them, and the gap between two memos'
//     leftover lengths is a second free bound. A pair that survives
//     everything is checked in full.

import { EMBEDDING_DIM } from "./modelRuntime";
import { DUPLICATE_FLOOR, type MemoVectors } from "./semanticNeighbors";

export interface SimilarPair {
  a: string;
  b: string;
  score: number;
}

export interface PairSearchOptions {
  floor?: number;
  /** Return false to stop; the search then resolves to null. */
  shouldContinue?: () => boolean;
  /** Fraction of the comparisons done, 0–1, each time the search yields. */
  onProgress?: (done: number) => void;
  /** How many memos it takes before the widest directions are fitted (tests lower it). */
  directionsFrom?: number;
}

/** Principal directions a memo is stored on, in a big notebook. */
const HEAD = 32;
/** Leftover dimensions summed between bail-out checks. */
const REST_BLOCK = 32;
/** From this many memos on, fitting the directions pays for itself. */
const BASIS_MIN = 2500;
/** Memos the directions (or the dimensions' order) are fitted on, evenly spaced through the notebook. */
const BASIS_SAMPLE = 512;
const BASIS_ITERATIONS = 3;
/** Extra directions carried through the power iterations, then dropped. */
const BASIS_OVERSAMPLE = 8;
/** Room in the bound for rounding: a pair this close to it is checked in full. */
const BOUND_SLACK = 1e-4;
/** Main-thread budget per slice of the search. */
const SLICE_MS = 8;
/** The head a memo compares with when there are no directions. */
const NO_HEAD = new Float32Array(16);

interface Basis {
  /** HEAD × D, row-major: the notebook's widest directions; empty in a small notebook. */
  directions: Float64Array;
  /** What the directions leave out, its widest dimensions first. */
  order: Int32Array;
}

/** Where each settled memo lives, by position. */
interface Store {
  capacity: number;
  /** Position → the memo's slot in the current table. */
  slots: Int32Array;
  /** Position × HEAD: the memo on the directions (unused without them). */
  heads: Float32Array;
  /** Position × D: what the directions leave out, in `basis.order`. */
  rests: Float32Array;
  /** Position: the length of that leftover. */
  tails: Float64Array;
}

interface PairState extends Store {
  floor: number;
  /** Bumped by every search; an older one that finds it moved stops. */
  run: number;
  /** The table the settled memos were last matched against. */
  table: MemoVectors | null;
  /** That table, once a search over it finished: every member is settled. */
  complete: MemoVectors | null;
  /** Settled memos — every pair among them is known — by position. */
  ids: string[];
  at: Map<string, number>;
  count: number;
  /** Null until the first search has a memo to store. */
  basis: Basis | null;
  /** Memo → memos at or above the floor → cosine. */
  links: Map<string, Map<string, number>>;
}

let state: PairState | null = null;

function emptyStore(capacity: number, directions: boolean): Store {
  const D = EMBEDDING_DIM;
  return {
    capacity,
    slots: new Int32Array(capacity),
    heads: new Float32Array(directions ? capacity * HEAD : 0),
    rests: new Float32Array(capacity * D),
    tails: new Float64Array(capacity)
  };
}

function freshState(floor: number): PairState {
  return { ...emptyStore(0, false), floor, run: 0, table: null, complete: null, ids: [], at: new Map(), count: 0, basis: null, links: new Map() };
}

/** Drop everything found so far (logout: it is derived from the notebook). */
export function forgetSimilarPairs(): void {
  if (state) state.run += 1;
  state = null;
}

async function yieldToMainThread(): Promise<void> {
  const scheduler = (globalThis as typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === "function") {
    await scheduler.yield();
    return;
  }
  // A message comes back without the 4 ms floor nested timers get.
  if (typeof MessageChannel === "function") {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
      channel.port2.close();
    });
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function link(links: PairState["links"], a: string, b: string, score: number) {
  let left = links.get(a);
  if (!left) links.set(a, (left = new Map()));
  left.set(b, score);
  let right = links.get(b);
  if (!right) links.set(b, (right = new Map()));
  right.set(a, score);
}

/** Room for one more settled memo. */
function grow(s: PairState) {
  if (s.count < s.capacity) return;
  const D = EMBEDDING_DIM;
  const next = emptyStore(Math.max(64, s.capacity * 2), s.heads.length > 0);
  next.slots.set(s.slots.subarray(0, s.count));
  if (s.heads.length > 0) next.heads.set(s.heads.subarray(0, s.count * HEAD));
  next.rests.set(s.rests.subarray(0, s.count * D));
  next.tails.set(s.tails.subarray(0, s.count));
  Object.assign(s, next);
}

function removeAt(s: PairState, position: number) {
  const D = EMBEDDING_DIM;
  const id = s.ids[position];
  const near = s.links.get(id);
  if (near) {
    for (const other of near.keys()) {
      const back = s.links.get(other);
      back?.delete(id);
      if (back && back.size === 0) s.links.delete(other);
    }
    s.links.delete(id);
  }
  s.at.delete(id);
  const last = s.count - 1;
  if (position !== last) {
    const moved = s.ids[last];
    s.ids[position] = moved;
    s.at.set(moved, position);
    s.slots[position] = s.slots[last];
    if (s.heads.length > 0) s.heads.copyWithin(position * HEAD, last * HEAD, last * HEAD + HEAD);
    s.rests.copyWithin(position * D, last * D, last * D + D);
    s.tails[position] = s.tails[last];
  }
  s.ids.length = last;
  s.count = last;
}

function sameVector(left: Float32Array, leftSlot: number, right: Float32Array, rightSlot: number): boolean {
  const D = EMBEDDING_DIM;
  const a = leftSlot * D;
  const b = rightSlot * D;
  for (let k = 0; k < D; k += 1) if (left[a + k] !== right[b + k]) return false;
  return true;
}

/**
 * Carry the settled memos over to a new table: a memo gone from it, or whose
 * vector changed, leaves with its pairs; the rest only move slot.
 */
function reconcile(s: PairState, table: MemoVectors) {
  if (s.table === table) return;
  const previous = s.table;
  s.complete = null;
  let position = 0;
  while (position < s.count) {
    const slot = table.slots.get(s.ids[position]);
    if (slot === undefined || !previous || !sameVector(previous.vectors, s.slots[position], table.vectors, slot)) {
      removeAt(s, position);
      continue;
    }
    s.slots[position] = slot;
    position += 1;
  }
  s.table = table;
}

let scratch = new Float64Array(0);

/** Store a slot's vector at a position — on the directions, then the rest — and its leftover length. */
function store(target: Store, basis: Basis, vectors: Float32Array, slot: number, position: number) {
  const D = EMBEDDING_DIM;
  if (scratch.length !== D) scratch = new Float64Array(D);
  const rest = scratch;
  const { directions, order } = basis;
  const base = slot * D;
  for (let k = 0; k < D; k += 1) rest[k] = vectors[base + k];
  const heads = target.heads;
  for (let c = 0; c * D < directions.length; c += 1) {
    const row = c * D;
    let sum = 0;
    for (let k = 0; k < D; k += 1) sum += directions[row + k] * vectors[base + k];
    heads[position * HEAD + c] = sum;
    for (let k = 0; k < D; k += 1) rest[k] -= sum * directions[row + k];
  }
  const rests = target.rests;
  const offset = position * D;
  let length = 0;
  for (let k = 0; k < D; k += 1) {
    const value = rest[order[k]];
    rests[offset + k] = value;
    length += value * value;
  }
  target.slots[position] = slot;
  target.tails[position] = Math.sqrt(length);
}

function orthonormalize(columns: Float64Array[]) {
  const D = EMBEDDING_DIM;
  for (let c = 0; c < columns.length; c += 1) {
    const column = columns[c];
    for (let p = 0; p < c; p += 1) {
      const previous = columns[p];
      let dot = 0;
      for (let k = 0; k < D; k += 1) dot += column[k] * previous[k];
      for (let k = 0; k < D; k += 1) column[k] -= dot * previous[k];
    }
    let norm = 0;
    for (let k = 0; k < D; k += 1) norm += column[k] * column[k];
    const scale = norm > 0 ? 1 / Math.sqrt(norm) : 0;
    for (let k = 0; k < D; k += 1) column[k] *= scale;
  }
}

/**
 * How to store memos for this notebook: with `directions`, its widest ones —
 * the top principal components of a sample, by a few rounds of subspace
 * iteration on its covariance — and in either case the order of what is left,
 * widest first. Any orthonormal set keeps the search exact; a better one only
 * skips more. Null when the search was stopped meanwhile.
 */
async function fitBasis(vectors: Float32Array, members: readonly number[], directions: boolean, pace: () => Promise<boolean>): Promise<Basis | null> {
  const D = EMBEDDING_DIM;
  const step = Math.max(1, Math.floor(members.length / BASIS_SAMPLE));
  const sample: number[] = [];
  for (let i = 0; i < members.length && sample.length < BASIS_SAMPLE; i += step) sample.push(members[i]);
  const mean = new Float64Array(D);
  for (const slot of sample) for (let k = 0; k < D; k += 1) mean[k] += vectors[slot * D + k];
  for (let k = 0; k < D; k += 1) mean[k] /= sample.length;
  const centred = new Float64Array(D);

  const top = new Float64Array(directions ? HEAD * D : 0);
  if (directions) {
    const covariance = new Float64Array(D * D);
    for (const slot of sample) {
      for (let k = 0; k < D; k += 1) centred[k] = vectors[slot * D + k] - mean[k];
      for (let i = 0; i < D; i += 1) {
        const value = centred[i];
        const row = i * D;
        for (let j = i; j < D; j += 1) covariance[row + j] += value * centred[j];
      }
      if (!(await pace())) return null;
    }
    for (let i = 0; i < D; i += 1) for (let j = 0; j < i; j += 1) covariance[i * D + j] = covariance[j * D + i];
    // A fixed start, so the same notebook always prunes the same way.
    let seed = 0x9e3779b9;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
    let columns: Float64Array[] = Array.from({ length: HEAD + BASIS_OVERSAMPLE }, () => Float64Array.from({ length: D }, random));
    orthonormalize(columns);
    for (let round = 0; round < BASIS_ITERATIONS; round += 1) {
      const next: Float64Array[] = [];
      for (const column of columns) {
        const product = new Float64Array(D);
        for (let i = 0; i < D; i += 1) {
          const row = i * D;
          let sum = 0;
          for (let j = 0; j < D; j += 1) sum += covariance[row + j] * column[j];
          product[i] = sum;
        }
        next.push(product);
        if (!(await pace())) return null;
      }
      orthonormalize(next);
      columns = next;
    }
    for (let c = 0; c < HEAD; c += 1) top.set(columns[c], c * D);
  }

  // How widely each dimension of the leftover varies across the sample.
  const spread = new Float64Array(D);
  for (const slot of sample) {
    for (let k = 0; k < D; k += 1) centred[k] = vectors[slot * D + k] - mean[k];
    for (let c = 0; c * D < top.length; c += 1) {
      const row = c * D;
      let sum = 0;
      for (let k = 0; k < D; k += 1) sum += top[row + k] * centred[k];
      for (let k = 0; k < D; k += 1) centred[k] -= sum * top[row + k];
    }
    for (let k = 0; k < D; k += 1) spread[k] += centred[k] * centred[k];
    if (directions && !(await pace())) return null;
  }
  const order = Int32Array.from({ length: D }, (_, k) => k).sort((a, b) => spread[b] - spread[a]);
  return { directions: top, order };
}

/**
 * Every pair of memos at or above the floor, closest first. Resolves to null
 * when stopped, or when a newer search took over.
 */
export async function findSimilarPairs(
  table: MemoVectors,
  { floor = DUPLICATE_FLOOR, shouldContinue, onProgress, directionsFrom = BASIS_MIN }: PairSearchOptions = {}
): Promise<SimilarPair[] | null> {
  if (!state || state.floor !== floor) state = freshState(floor);
  const s = state;
  const run = (s.run += 1);
  const D = EMBEDDING_DIM;
  const vectors = table.vectors;

  reconcile(s, table);
  const work: number[] = [];
  for (let slot = 0; slot < table.ids.length; slot += 1) {
    if (s.at.has(table.ids[slot])) continue;
    const base = slot * D;
    let norm = 0;
    for (let k = 0; k < D; k += 1) norm += vectors[base + k] * vectors[base + k];
    if (norm > 0) work.push(slot);
  }

  let done = 0;
  const total = work.length * s.count + (work.length * (work.length - 1)) / 2;
  let sliceStart = performance.now();
  const pace = async (): Promise<boolean> => {
    if (performance.now() - sliceStart < SLICE_MS) return true;
    onProgress?.(total > 0 ? done / total : 0);
    await yieldToMainThread();
    sliceStart = performance.now();
    return state === s && s.run === run && (!shouldContinue || shouldContinue());
  };

  // Choose how memos are stored: once, and once more when a small notebook
  // grows big enough for the directions. The memos already settled are
  // stored anew aside and swapped in whole, so a search stopped halfway
  // leaves the old storage as it was.
  const members = s.count + work.length;
  const wantsDirections = members >= directionsFrom;
  if (members > 0 && (!s.basis || (wantsDirections && s.basis.directions.length === 0))) {
    const memberSlots = Array.from(s.slots.subarray(0, s.count)).concat(work).sort((x, y) => x - y);
    const basis = await fitBasis(vectors, memberSlots, wantsDirections, pace);
    if (!basis) return null;
    const next = emptyStore(Math.max(64, s.capacity), wantsDirections);
    for (let position = 0; position < s.count; position += 1) {
      store(next, basis, vectors, s.slots[position], position);
      if (!(await pace())) return null;
    }
    Object.assign(s, next);
    s.basis = basis;
  }

  const bound = 2 - 2 * floor + BOUND_SLACK;
  for (const slot of work) {
    const id = table.ids[slot];
    const base = slot * D;
    grow(s);
    const self = s.count;
    store(s, s.basis!, vectors, slot, self);
    const { heads, rests, tails, slots, ids, links } = s;
    const headed = heads.length > 0;
    const tail = tails[self];
    const head = self * HEAD;
    const rest = self * D;
    // The first sixteen head coordinates, held in registers for the sweep.
    const own = headed ? heads : NO_HEAD;
    const at = headed ? head : 0;
    const h0 = own[at];
    const h1 = own[at + 1];
    const h2 = own[at + 2];
    const h3 = own[at + 3];
    const h4 = own[at + 4];
    const h5 = own[at + 5];
    const h6 = own[at + 6];
    const h7 = own[at + 7];
    const h8 = own[at + 8];
    const h9 = own[at + 9];
    const h10 = own[at + 10];
    const h11 = own[at + 11];
    const h12 = own[at + 12];
    const h13 = own[at + 13];
    const h14 = own[at + 14];
    const h15 = own[at + 15];
    for (let position = 0; position < self; position += 1) {
      const gap = tail - tails[position];
      const gapSquared = gap * gap;
      let sum = gapSquared;
      if (headed) {
        const o = position * HEAD;
        let e0 = h0 - heads[o];
        let e1 = h1 - heads[o + 1];
        let e2 = h2 - heads[o + 2];
        let e3 = h3 - heads[o + 3];
        let e4 = h4 - heads[o + 4];
        let e5 = h5 - heads[o + 5];
        let e6 = h6 - heads[o + 6];
        let e7 = h7 - heads[o + 7];
        sum += e0 * e0 + e1 * e1 + (e2 * e2 + e3 * e3) + (e4 * e4 + e5 * e5) + (e6 * e6 + e7 * e7);
        if (sum > bound) continue;
        e0 = h8 - heads[o + 8];
        e1 = h9 - heads[o + 9];
        e2 = h10 - heads[o + 10];
        e3 = h11 - heads[o + 11];
        e4 = h12 - heads[o + 12];
        e5 = h13 - heads[o + 13];
        e6 = h14 - heads[o + 14];
        e7 = h15 - heads[o + 15];
        sum += e0 * e0 + e1 * e1 + (e2 * e2 + e3 * e3) + (e4 * e4 + e5 * e5) + (e6 * e6 + e7 * e7);
        if (sum > bound) continue;
        for (let k = 16; k < HEAD; k += 1) {
          const delta = heads[head + k] - heads[o + k];
          sum += delta * delta;
        }
        if (sum > bound) continue;
      } else if (sum > bound) continue;
      // The leftover's own coordinates replace the bound on its length.
      sum -= gapSquared;
      const other = position * D;
      let k = 0;
      while (k < D) {
        const end = k + REST_BLOCK;
        for (; k < end; k += 1) {
          const delta = rests[rest + k] - rests[other + k];
          sum += delta * delta;
        }
        if (sum > bound) break;
      }
      if (sum > bound) continue;
      const exact = slots[position] * D;
      // Four running sums: independent chains the CPU can overlap.
      let d0 = 0;
      let d1 = 0;
      let d2 = 0;
      let d3 = 0;
      for (let j = 0; j < D; j += 4) {
        d0 += vectors[base + j] * vectors[exact + j];
        d1 += vectors[base + j + 1] * vectors[exact + j + 1];
        d2 += vectors[base + j + 2] * vectors[exact + j + 2];
        d3 += vectors[base + j + 3] * vectors[exact + j + 3];
      }
      const dot = d0 + d1 + d2 + d3;
      if (dot >= floor) link(links, id, ids[position], dot);
    }
    done += self;
    // Settled.
    ids.push(id);
    s.at.set(id, self);
    s.count = self + 1;
    if (!(await pace())) return null;
  }
  s.complete = table;
  if (shouldContinue && !shouldContinue()) return null;
  return collect(s, table);
}

/**
 * The pairs of a search over this very table that already finished, at
 * once; null when it has not run (or not to the end).
 */
export function knownSimilarPairs(table: MemoVectors, floor = DUPLICATE_FLOOR): SimilarPair[] | null {
  return state && state.floor === floor && state.complete === table ? collect(state, table) : null;
}

function collect(s: PairState, table: MemoVectors): SimilarPair[] {
  const pairs: SimilarPair[] = [];
  for (const [a, near] of s.links) {
    const slotA = table.slots.get(a)!;
    for (const [b, score] of near) {
      if (slotA < table.slots.get(b)!) pairs.push({ a, b, score });
    }
  }
  pairs.sort((x, y) => y.score - x.score || table.slots.get(x.a)! - table.slots.get(y.a)! || table.slots.get(x.b)! - table.slots.get(y.b)!);
  return pairs;
}
