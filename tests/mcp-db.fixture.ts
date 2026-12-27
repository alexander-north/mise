import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export function localDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").sort())
    sqlite.exec(readFileSync("migrations/" + name, "utf8"));
  const DB = {
    prepare: (sql: string) => ({
      bind: (...args: SQLInputValue[]) => ({
        run: () => ({ meta: sqlite.prepare(sql).run(...args) }),
        all: () => ({ results: sqlite.prepare(sql).all(...args) }),
        first: () => sqlite.prepare(sql).get(...args),
      }),
    }),
  } as unknown as D1Database;
  return { DB, sqlite };
}
