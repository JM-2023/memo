import initSqlJs from "sql.js";
import { describe, expect, it } from "vitest";
import { ShimDatabase } from "../demo/d1";

async function shim() {
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  sqlite.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)");
  let writes = 0;
  const db = new ShimDatabase(sqlite, () => {
    writes += 1;
  });
  return { db, writes: () => writes };
}

describe("the demo's D1 shim", () => {
  it("binds, reads and reports changes as D1 does", async () => {
    const { db, writes } = await shim();
    const inserted = await db.prepare("INSERT INTO notes (body, done) VALUES (?, ?) RETURNING id").bind("first", true).first<{ id: number }>();
    expect(inserted).toEqual({ id: 1 });
    expect(writes()).toBe(1);

    const run = await db.prepare("UPDATE notes SET body = ? WHERE id = ?").bind("changed", 1).run();
    expect(run.meta.changes).toBe(1);
    expect(run.meta.size_after).toBeGreaterThan(0);

    const read = await db.prepare("SELECT body, done FROM notes").all();
    expect(read.results).toEqual([{ body: "changed", done: 1 }]);
    expect(read.meta.changes).toBe(0);
    expect(await db.prepare("SELECT body FROM notes WHERE id = ?").bind(1).first("body")).toBe("changed");
    expect(await db.prepare("SELECT body FROM notes WHERE id = ?").bind(9).first()).toBeNull();
    expect(writes()).toBe(2);
  });

  it("refuses undefined like D1", async () => {
    const { db } = await shim();
    expect(() => db.prepare("SELECT ?").bind(undefined)).toThrow(/undefined/);
  });

  it("runs a batch as one transaction and rolls it all back on failure", async () => {
    const { db, writes } = await shim();
    await db.batch([db.prepare("INSERT INTO notes (body) VALUES ('a')"), db.prepare("INSERT INTO notes (body) VALUES ('b')")]);
    expect(writes()).toBe(1);
    await expect(
      db.batch([db.prepare("INSERT INTO notes (body) VALUES ('c')"), db.prepare("INSERT INTO notes (body) VALUES (NULL)")])
    ).rejects.toThrow();
    const rows = await db.withSession().prepare("SELECT body FROM notes ORDER BY id").raw();
    expect(rows).toEqual([["a"], ["b"]]);
  });
});
