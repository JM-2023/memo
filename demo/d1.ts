/**
 * Just enough of Cloudflare's D1 API, over sql.js, for the real handlers in
 * functions/ to run unchanged inside the demo's service worker.
 *
 * What the handlers use: prepare/bind, first(column?), all, run, raw, batch
 * (one transaction, all-or-nothing), exec and withSession. Every result's
 * meta carries changes, last_row_id and size_after, as D1's do; Storage reads
 * the database size from size_after.
 */
import type { BindParams, Database, SqlValue } from "sql.js";

type Row = Record<string, unknown>;

interface ShimMeta {
  duration: number;
  changes: number;
  last_row_id: number;
  changed_db: boolean;
  size_after: number;
  rows_read: number;
  rows_written: number;
}

interface ShimResult<T = Row> {
  success: true;
  results: T[];
  meta: ShimMeta;
}

function toSql(value: unknown): SqlValue {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new TypeError(`D1_TYPE_ERROR: Type '${typeof value}' not supported`);
}

export class ShimDatabase {
  constructor(private readonly db: Database, private readonly onWrite: () => void) {}

  prepare(sql: string): ShimStatement {
    return new ShimStatement(this, sql, []);
  }

  async batch<T = Row>(statements: ShimStatement[]): Promise<ShimResult<T>[]> {
    this.db.run("BEGIN");
    try {
      const results = statements.map((statement) => this.execute<T>(statement.sql, statement.params));
      this.db.run("COMMIT");
      if (results.some((result) => result.meta.changed_db)) this.onWrite();
      return results;
    } catch (error) {
      this.db.run("ROLLBACK");
      throw error;
    }
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    this.db.exec(sql);
    this.onWrite();
    return { count: 1, duration: 0 };
  }

  withSession(): ShimDatabase & { getBookmark(): string | null } {
    return Object.assign(Object.create(this) as ShimDatabase, { getBookmark: () => null });
  }

  /** One statement, run to completion. Inside batch() this is part of its transaction. */
  execute<T>(sql: string, params: SqlValue[]): ShimResult<T> {
    const statement = this.db.prepare(sql);
    const results: T[] = [];
    try {
      if (params.length > 0) statement.bind(params as BindParams);
      while (statement.step()) results.push(statement.getAsObject() as T);
    } finally {
      statement.free();
    }
    const changes = this.db.getRowsModified();
    const readOnly = /^\s*(select|pragma|with\s[\s\S]*?\)\s*select)\b/i.test(sql) && !/\breturning\b/i.test(sql);
    const changed = !readOnly && changes > 0;
    return { success: true, results, meta: this.meta(changed ? changes : 0, changed) };
  }

  private meta(changes: number, changed: boolean): ShimMeta {
    const lastRow = this.db.exec("SELECT last_insert_rowid() AS id, (SELECT page_count FROM pragma_page_count()) * (SELECT page_size FROM pragma_page_size()) AS size");
    const [id, size] = (lastRow[0]?.values[0] ?? [0, 0]) as [number, number];
    return { duration: 0, changes, last_row_id: Number(id) || 0, changed_db: changed, size_after: Number(size) || 0, rows_read: 0, rows_written: changes };
  }

  /** Called by a statement run outside batch(). */
  ranAlone(result: ShimResult<unknown>): void {
    if (result.meta.changed_db) this.onWrite();
  }
}

export class ShimStatement {
  constructor(private readonly owner: ShimDatabase, readonly sql: string, readonly params: SqlValue[]) {}

  bind(...values: unknown[]): ShimStatement {
    return new ShimStatement(this.owner, this.sql, values.map(toSql));
  }

  private runAlone<T>(): ShimResult<T> {
    const result = this.owner.execute<T>(this.sql, this.params);
    this.owner.ranAlone(result);
    return result;
  }

  async first<T = Row>(column?: string): Promise<T | null> {
    const row = this.runAlone<Row>().results[0];
    if (!row) return null;
    return (column === undefined ? row : (row[column] ?? null)) as T | null;
  }

  async all<T = Row>(): Promise<ShimResult<T>> {
    return this.runAlone<T>();
  }

  async run<T = Row>(): Promise<ShimResult<T>> {
    return this.runAlone<T>();
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const rows = this.runAlone<Row>().results;
    const columns = rows[0] ? Object.keys(rows[0]) : [];
    const values = rows.map((row) => columns.map((column) => row[column])) as T[];
    return options?.columnNames ? ([columns as T, ...values] as T[]) : values;
  }
}
