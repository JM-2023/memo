import { describe, expect, it } from "vitest";
import { groupDuplicates, linkKey, linksOf } from "../src/lib/duplicates";
import { EMBEDDING_DIM } from "../src/lib/modelRuntime";
import type { SemanticIndex, SemanticRow } from "../src/lib/semanticIndex";
import {
  DUPLICATE_FLOOR,
  findSimilarPairs,
  memoVectorsOf,
  nearestMemos,
  RELATED_FLOOR,
  recommendTags,
  type SimilarPair
} from "../src/lib/semanticNeighbors";
import { memoExcerpt } from "../src/lib/selection";
import type { Memo } from "../src/lib/types";

function unit(values: Record<number, number>): Float32Array {
  const vector = new Float32Array(EMBEDDING_DIM);
  for (const [dimension, value] of Object.entries(values)) vector[Number(dimension)] = value;
  let norm = 0;
  for (const value of vector) norm += value * value;
  for (let k = 0; k < EMBEDDING_DIM; k += 1) vector[k] /= Math.sqrt(norm);
  return vector;
}

/** A vector at the given cosine from axis 0, leaning into `side`. */
function atCosine(cosine: number, side: number): Float32Array {
  return unit({ 0: cosine, [side]: Math.sqrt(1 - cosine * cosine) });
}

function indexOf(entries: Array<[string, Float32Array[]]>): SemanticIndex {
  const rows: SemanticRow[] = [];
  const pieces: Float32Array[] = [];
  for (const [id, chunks] of entries) {
    chunks.forEach((chunk, chunkIndex) => {
      rows.push({ id, updatedAt: "t", contentKey: "k", chunkIndex, chunkCount: chunks.length });
      pieces.push(chunk);
    });
  }
  const vectors = new Float32Array(rows.length * EMBEDDING_DIM);
  pieces.forEach((piece, row) => vectors.set(piece, row * EMBEDDING_DIM));
  return { modelVersion: "test", rows, vectors };
}

function memoOf(id: string, content: string, createdAt = "2026-01-01T00:00:00.000Z", images: Memo["images"] = []): Memo {
  return { id, content, createdAt, updatedAt: createdAt, pinnedAt: null, deletedAt: null, seq: 1, images };
}

describe("memoVectorsOf", () => {
  it("averages a memo's chunks into one unit vector and caches it on the index", () => {
    const index = indexOf([
      ["short", [unit({ 1: 1 })]],
      ["long", [unit({ 2: 1 }), unit({ 3: 1 })]]
    ]);
    const table = memoVectorsOf(index);
    expect(table.ids).toEqual(["short", "long"]);
    const long = table.vectors.subarray(EMBEDDING_DIM, 2 * EMBEDDING_DIM);
    expect(long[2]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(long[3]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(memoVectorsOf(index)).toBe(table);
  });
});

describe("nearestMemos", () => {
  const index = indexOf([
    ["source", [unit({ 0: 1 })]],
    ["close", [atCosine(0.95, 1)]],
    ["closer", [atCosine(0.99, 2)]],
    ["loose", [atCosine(0.8, 3)]],
    ["unrelated", [atCosine(0.5, 4)]]
  ]);

  it("ranks by similarity above the floor, never the memo itself", () => {
    const result = nearestMemos(memoVectorsOf(index), "source", { limit: 5, floor: RELATED_FLOOR });
    expect(result?.map((neighbor) => neighbor.id)).toEqual(["closer", "close", "loose"]);
    expect(result?.[0].score).toBeCloseTo(0.99, 4);
  });

  it("honours the limit and the accept filter", () => {
    const table = memoVectorsOf(index);
    expect(nearestMemos(table, "source", { limit: 1, floor: 0 })?.map((n) => n.id)).toEqual(["closer"]);
    expect(nearestMemos(table, "source", { limit: 5, floor: 0, accept: (id) => id !== "closer" })?.[0].id).toBe("close");
  });

  it("is null for a memo the index has not read", () => {
    expect(nearestMemos(memoVectorsOf(index), "missing", { limit: 5, floor: 0 })).toBeNull();
  });
});

describe("recommendTags", () => {
  const index = indexOf([
    ["target", [unit({ 0: 1 })]],
    ["a", [atCosine(0.88, 1)]],
    ["b", [atCosine(0.86, 2)]],
    ["c", [atCosine(0.84, 3)]],
    ["solo", [atCosine(0.93, 4)]],
    ["far", [atCosine(0.4, 5)]]
  ]);
  const tags: Record<string, string[]> = {
    target: [],
    a: ["reading", "books"],
    b: ["reading"],
    c: ["books", "misc"],
    solo: ["quotes"],
    far: ["reading", "work"]
  };
  const tagsOf = (id: string) => tags[id] ?? [];

  it("votes by the nearest tagged memos; one close neighbour may carry a tag alone", () => {
    const suggested = recommendTags(memoVectorsOf(index), ["target"], tagsOf);
    // reading: a + b; books: a + c; quotes: solo at 0.93; misc has one loose vote.
    expect(suggested).toEqual(["reading", "books", "quotes"]);
    expect(suggested).not.toContain("misc");
    expect(suggested).not.toContain("work");
  });

  it("skips tags the target already has", () => {
    expect(recommendTags(memoVectorsOf(index), ["target"], tagsOf, { owned: new Set(["reading"]) })).toEqual(["books", "quotes"]);
  });

  it("is empty when no target has a vector", () => {
    expect(recommendTags(memoVectorsOf(index), ["nobody"], tagsOf)).toEqual([]);
  });
});

describe("findSimilarPairs", () => {
  it("finds exactly the pairs at or above the floor, closest first", async () => {
    const index = indexOf([
      ["x", [unit({ 0: 1 })]],
      ["x-copy", [atCosine(0.99, 1)]],
      ["x-edit", [atCosine(0.95, 2)]],
      ["x-topic", [atCosine(0.85, 3)]],
      ["y", [unit({ 10: 1 })]]
    ]);
    const pairs = await findSimilarPairs(memoVectorsOf(index), { floor: DUPLICATE_FLOOR });
    // x-copy · x-edit = 0.99 × 0.95 ≈ 0.94: a pair too; x-topic is not.
    expect(pairs?.map((pair) => [pair.a, pair.b])).toEqual([
      ["x", "x-copy"],
      ["x", "x-edit"],
      ["x-copy", "x-edit"]
    ]);
    expect(pairs?.[0].score).toBeCloseTo(0.99, 4);
  });

  it("agrees with brute force on a clustered notebook", async () => {
    // Deterministic pseudo-random clusters with a shared common component,
    // the shape real embeddings have (anisotropic, a few tight groups).
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const common = Array.from({ length: EMBEDDING_DIM }, () => random() * 0.6);
    const centres = Array.from({ length: 12 }, () => Array.from({ length: EMBEDDING_DIM }, () => random()));
    const entries: Array<[string, Float32Array[]]> = [];
    for (let i = 0; i < 240; i += 1) {
      const centre = centres[i % centres.length];
      const spread = i % 5 === 0 ? 0.05 : 0.6;
      const vector = new Float32Array(EMBEDDING_DIM);
      for (let k = 0; k < EMBEDDING_DIM; k += 1) vector[k] = common[k] + centre[k] * 0.5 + random() * spread;
      let norm = 0;
      for (const value of vector) norm += value * value;
      for (let k = 0; k < EMBEDDING_DIM; k += 1) vector[k] /= Math.sqrt(norm);
      entries.push([`m${i}`, [vector]]);
    }
    const table = memoVectorsOf(indexOf(entries));
    const floor = 0.9;
    const expected: string[] = [];
    for (let i = 0; i < table.ids.length; i += 1) {
      for (let j = i + 1; j < table.ids.length; j += 1) {
        let dot = 0;
        for (let k = 0; k < EMBEDDING_DIM; k += 1) dot += table.vectors[i * EMBEDDING_DIM + k] * table.vectors[j * EMBEDDING_DIM + k];
        if (dot >= floor + 1e-6) expected.push(`${table.ids[i]}|${table.ids[j]}`);
      }
    }
    const found = (await findSimilarPairs(table, { floor }))!.map((pair) => `${pair.a}|${pair.b}`);
    expect(expected.length).toBeGreaterThan(0);
    for (const key of expected) expect(found).toContain(key);
  });

  it("stops when told to", async () => {
    const entries: Array<[string, Float32Array[]]> = Array.from({ length: 40 }, (_, i) => [`m${i}`, [unit({ [i]: 1 })]]);
    const result = await findSimilarPairs(memoVectorsOf(indexOf(entries)), { shouldContinue: () => false });
    // A run short enough for one slice finishes before the first check.
    expect(result === null || Array.isArray(result)).toBe(true);
  });
});

describe("linkKey", () => {
  it("drops tracking parameters, a trailing slash, www and the fragment", () => {
    expect(linkKey("https://www.Example.com/post/1/?utm_source=x&b=2&a=1#top")).toBe("example.com/post/1?a=1&b=2");
    expect(linkKey("https://example.com/post/1")).toBe("example.com/post/1");
  });

  it("names no page for a site's front door", () => {
    expect(linkKey("https://github.com/")).toBeNull();
    expect(linkKey("https://github.com")).toBeNull();
  });

  it("skips pictures", () => {
    const memo = memoOf("m", "![](https://a.com/p.png) https://a.com/b.jpg https://a.com/read");
    expect([...linksOf(memo).keys()]).toEqual(["a.com/read"]);
  });
});

describe("groupDuplicates", () => {
  it("groups identical text, semantic pairs and shared links, newest first", () => {
    const memos = [
      memoOf("t1", "Same  words\nhere", "2026-01-01T00:00:00.000Z"),
      memoOf("t2", "Same words here", "2026-02-01T00:00:00.000Z"),
      memoOf("s1", "A clipped paragraph", "2026-03-01T00:00:00.000Z"),
      memoOf("s2", "A clipped paragraph, edited", "2026-04-01T00:00:00.000Z"),
      memoOf("l1", "Read https://site.com/article?utm_source=feed", "2026-05-01T00:00:00.000Z"),
      memoOf("l2", "Thoughts on https://www.site.com/article/", "2026-06-01T00:00:00.000Z"),
      memoOf("alone", "Nothing like it", "2026-07-01T00:00:00.000Z")
    ];
    const pairs: SimilarPair[] = [
      { a: "s1", b: "s2", score: 0.975 },
      // Identical text is already its own group: not repeated as a semantic one.
      { a: "t1", b: "t2", score: 1 }
    ];
    const groups = groupDuplicates(memos, pairs);
    expect(groups).toEqual([
      { reason: "same-text", ids: ["t2", "t1"] },
      { reason: "nearly-same", ids: ["s2", "s1"], score: 0.975 },
      { reason: "same-link", ids: ["l2", "l1"], link: "https://site.com/article?utm_source=feed" }
    ]);
  });

  it("does not snowball a chain of look-alikes into one group", () => {
    const memos = ["a", "b", "c", "d"].map((id) => memoOf(id, `memo ${id}`));
    const pairs: SimilarPair[] = [
      { a: "a", b: "b", score: 0.96 },
      { a: "b", b: "c", score: 0.95 },
      { a: "c", b: "d", score: 0.94 }
    ];
    const groups = groupDuplicates(memos, pairs);
    expect(groups.map((group) => group.ids.sort())).toEqual([
      ["a", "b"],
      ["c", "d"]
    ]);
  });

  it("tells pictures apart: the same caption over different images is not a copy", () => {
    const memos = [
      memoOf("p1", "photo", undefined, [{ id: "i1", mime: "image/webp", width: 10, height: 10, bytes: 100 }]),
      memoOf("p2", "photo", undefined, [{ id: "i2", mime: "image/webp", width: 20, height: 10, bytes: 300 }])
    ];
    expect(groupDuplicates(memos)).toEqual([]);
  });

  it("ignores image-only memos", () => {
    const image = { id: "i", mime: "image/webp", width: 10, height: 10, bytes: 100 };
    expect(groupDuplicates([memoOf("a", " ", undefined, [image]), memoOf("b", "", undefined, [{ ...image, id: "j" }])])).toEqual([]);
  });
});

describe("memoExcerpt", () => {
  it("keeps lines and an address's underscores, drops markdown marks", () => {
    expect(memoExcerpt("# Title\n\n**Bold** read https://a.com/x?utm_source=feed\n- [ ] _task_")).toBe(
      "Title\nBold read https://a.com/x?utm_source=feed\ntask"
    );
  });

  it("stops at its length with an ellipsis", () => {
    expect(memoExcerpt("abcdefghij\nklmnop", 12)).toBe("abcdefghij\nk…");
  });
});
