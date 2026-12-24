import { describe, expect, it } from "vitest";
import { describePolicy } from "../src/lib/accessCopy";
import { shareChanges } from "../src/lib/accessKeys";
import {
  agentMayRead,
  agentPolicy,
  DEFAULT_POLICY,
  formatAccessKey,
  normalizePolicy,
  parseAccessKey,
  policyAllows,
  policyProblem,
  serverRules,
  stampContent,
  type AccessPolicy,
  hidesTag,
  renamedPolicy
} from "../src/lib/accessPolicy";
import { extractTags } from "../src/lib/tags";
import type { Memo } from "../src/lib/types";

const policy = (change: Partial<AccessPolicy>): AccessPolicy => ({ ...DEFAULT_POLICY, ...change });
const memo = (content: string, change: Partial<Memo> = {}): Memo => ({
  id: "m",
  content,
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
  pinnedAt: null,
  deletedAt: null,
  seq: 1,
  images: [],
  ...change
});
const allows = (rules: Partial<AccessPolicy>, item: Memo) => policyAllows(policy(rules), "key", item, extractTags(item.content));

describe("what a key may read", () => {
  it("follows tags down, never up or sideways", () => {
    const rules = { read: "tags", tags: ["work"] } as const;
    expect(allows(rules, memo("plan #work"))).toBe(true);
    expect(allows(rules, memo("plan #work/secret-project"))).toBe(true);
    expect(allows(rules, memo("plan #workshop"))).toBe(false);
    expect(allows({ read: "tags", tags: ["work/a"] }, memo("plan #work"))).toBe(false);
    expect(allows(rules, memo("no tag"))).toBe(false);
    // A tag in code is not a tag.
    expect(allows(rules, memo("`#work`"))).toBe(false);
  });

  it("lets an excluded tag win over everything, the key's own memos included", () => {
    const rules = { exclude: ["private"] };
    expect(allows({ read: "all", ...rules }, memo("x #work"))).toBe(true);
    expect(allows({ read: "all", ...rules }, memo("x #work #private/health"))).toBe(false);
    expect(allows({ read: "tags", tags: ["work"], ...rules }, memo("x #work #private"))).toBe(false);
    expect(allows({ read: "all", ...rules }, memo("x #private", { origin: "key" }))).toBe(false);
  });

  it("limits by date, by author, and to memos outside Trash that open", () => {
    expect(allows({ read: "all", since: "2026-06-01T00:00:00.000Z" }, memo("x"))).toBe(true);
    expect(allows({ read: "all", since: "2026-06-01T00:00:00.001Z" }, memo("x"))).toBe(false);
    expect(allows({ read: "own" }, memo("x"))).toBe(false);
    expect(allows({ read: "own" }, memo("x", { origin: "another" }))).toBe(false);
    expect(allows({ read: "own" }, memo("x", { origin: "key" }))).toBe(true);
    expect(allows({ read: "none" }, memo("x", { origin: "key" }))).toBe(false);
    expect(allows({ read: "all" }, memo("x", { deletedAt: "2026-07-01T00:00:00.000Z" }))).toBe(false);
    expect(allows({ read: "all" }, memo("x", { unreadable: true }))).toBe(false);
  });

  it("reaches the server as nothing, a list, or everything", () => {
    const scope = (change: Partial<AccessPolicy>) => serverRules(policy(change)).readScope;
    expect(scope({ read: "none" })).toBe("none");
    expect(scope({ read: "all" })).toBe("all");
    for (const listed of [{ read: "own" }, { read: "tags", tags: ["a"] }, { read: "all", exclude: ["a"] }, { read: "all", since: "2026-01-01T00:00:00.000Z" }] as const) {
      expect(scope({ ...listed } as Partial<AccessPolicy>)).toBe("listed");
    }
  });

  it("drops permissions that need reading from a key that can't", () => {
    const rules = serverRules(policy({ read: "none", images: true, edit: "readable", trash: "own" }));
    expect(rules).toMatchObject({ readScope: "none", canImages: false, editScope: "none", trashScope: "none", canCreate: true });
    expect(normalizePolicy(policy({ read: "own", tags: ["a"], exclude: ["b"], since: "2026-01-01T00:00:00.000Z" }))).toMatchObject({ tags: [], exclude: [], since: null });
  });

  it("tells the assistant that tags are kept from it, not which", () => {
    const told = agentPolicy(policy({ read: "all", exclude: ["divorce"] }));
    expect(told.excludes).toBe(true);
    expect(JSON.stringify(told)).not.toContain("divorce");
    expect(agentMayRead(agentPolicy(policy({ read: "tags", tags: ["work"] })), memo("x #home"), true)).toBe(false);
    expect(agentMayRead(agentPolicy(policy({ read: "own" })), memo("x"), true)).toBe(true);
  });
});

describe("rules that can't be saved", () => {
  it("names what is wrong", () => {
    const now = Date.parse("2026-06-01T00:00:00.000Z");
    const problem = (change: Partial<AccessPolicy>) => policyProblem(policy(change), now);
    expect(problem({})).toBeNull();
    expect(problem({ create: false })).toBe("nothing-allowed");
    expect(problem({ read: "tags" })).toBe("tags-missing");
    expect(problem({ read: "tags", tags: ["two words"] })).toBe("tag-invalid");
    expect(problem({ dailyWrites: 0 })).toBe("daily-invalid");
    expect(problem({ expiresAt: "2026-05-31T00:00:00.000Z" })).toBe("expired");
    expect(problem({ read: "all", exclude: ["ai"], stampTag: "ai/notes" })).toBe("stamp-hidden");
  });
});

describe("a renamed tag", () => {
  const renamed = (change: Partial<AccessPolicy>, from: string, to: string, inUse = false) => renamedPolicy(policy({ read: "all", ...change }), from, to, inUse);

  it("stays hidden under both names, with everything nested in it", () => {
    expect(renamed({ exclude: ["private"] }, "private", "personal").exclude).toEqual(["personal", "private"]);
    expect(renamed({ exclude: ["private/diary"] }, "private", "me").exclude).toEqual(["me/diary", "private/diary"]);
    // Moved out from under a hidden parent.
    expect(renamed({ exclude: ["private"] }, "private/diary", "journal").exclude).toEqual(["journal", "private"]);
    expect(renamed({ exclude: ["private"] }, "private/diary", "private/journal").exclude).toEqual(["private"]);
    expect(renamed({ exclude: ["private"] }, "private", "personal", true).exclude).toEqual(["personal", "private"]);
    expect(renamed({ exclude: ["private"] }, "work", "job").exclude).toEqual(["private"]);
  });

  it("moves what may be read and what is added only to a name of its own", () => {
    const rules = { read: "tags", tags: ["work", "work/x", "life"], create: true, stampTag: "work/ai" } as const;
    expect(renamed({ ...rules, tags: [...rules.tags] }, "work", "job")).toMatchObject({ tags: ["job", "job/x", "life"], stampTag: "job/ai" });
    expect(renamed({ ...rules, tags: [...rules.tags] }, "work", "home", true)).toMatchObject({ tags: ["life", "work", "work/x"], stampTag: "work/ai" });
  });

  it("matters to a key that hides it, one above it or one below it", () => {
    const rules = policy({ read: "all", exclude: ["private/diary"] });
    for (const path of ["private", "private/diary", "private/diary/2026"]) expect(hidesTag(rules, path)).toBe(true);
    expect(hidesTag(rules, "private/letters")).toBe(false);
    expect(hidesTag(policy({ read: "none", exclude: ["private"] }), "private")).toBe(false);
  });
});

describe("keeping shares in step", () => {
  const key = { id: "key", policy: policy({ read: "tags", tags: ["work"] }) };
  it("adds what the rules cover, takes back what they no longer do, and leaves strangers alone", () => {
    const memos = [
      memo("new #work", { id: "new" }),
      memo("shared #work", { id: "kept" }),
      memo("untagged", { id: "lost" }),
      memo("never", { id: "never" }),
      memo("binned #work", { id: "binned", deletedAt: "2026-07-01T00:00:00.000Z" })
    ];
    const { add, remove } = shareChanges(key, memos, new Set(["kept", "lost", "binned", "from-another-device"]));
    expect(add.map((item) => item.id)).toEqual(["new"]);
    expect(remove).toEqual(["lost"]);
  });
});

describe("the key string", () => {
  const secret = new Uint8Array(32).map((_, index) => index);
  const parts = { url: "https://memo.example", id: "abc-_123", secret };

  it("carries the address, the id and the secret, and survives a wrapped copy", () => {
    const value = formatAccessKey(parts);
    expect(value).toMatch(/^memokey1_[A-Za-z0-9_-]+$/);
    expect(parseAccessKey(value)).toEqual(parts);
    expect(parseAccessKey(` ${value.slice(0, 40)}\n${value.slice(40)} `)).toEqual(parts);
  });

  it("refuses anything but a whole key", () => {
    const value = formatAccessKey(parts);
    for (const broken of ["", "memokey1_", value.slice(0, -1), value.slice(0, -8), value.slice(9), formatAccessKey({ ...parts, secret: new Uint8Array(16) }), formatAccessKey({ ...parts, id: "../x" })]) {
      expect(parseAccessKey(broken)).toBeNull();
    }
  });
});

describe("in words", () => {
  const en = (english: string) => english;
  it("says what a key does", () => {
    expect(describePolicy(policy({}), en, "en-US")).toEqual(["Can’t read anything", "adds memos"]);
    expect(describePolicy(policy({ read: "tags", tags: ["work", "ideas"], exclude: ["work/pay"], edit: "own", stampTag: "ai", dailyWrites: 5 }), en, "en-US")).toEqual([
      "Reads #work, #ideas, never #work/pay",
      "adds memos tagged #ai",
      "edits what it wrote",
      "up to 5 writes a day"
    ]);
  });

  it("stamps a memo once", () => {
    expect(stampContent({ stampTag: "ai" }, "idea")).toBe("idea\n#ai");
    expect(stampContent({ stampTag: "ai" }, "idea #ai")).toBe("idea #ai");
    expect(stampContent({ stampTag: null }, "idea")).toBe("idea");
  });
});
