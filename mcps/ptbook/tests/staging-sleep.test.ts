import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Env } from "../src/env.js";
import { getImportedSleep, getSleep } from "../src/sleep.js";

test("staging sleep reads only synthetic fixtures, without the production tables", async () => {
  using db = new Database(":memory:");
  const fixture = await Bun.file(new URL("../fixtures/staging-sleep.sql", import.meta.url)).text();
  db.exec(fixture);
  db.exec(fixture);
  const DB = { prepare(sql: string) {
    return { bind(date: string) { return { first: async () => db.query(sql).get(date) }; } };
  } } as unknown as D1Database;
  const env = { DB, PTBOOK_AUTH_MODE: "healine-staging" } as Env;
  const identity = { kind: "owner", subject: "staging-tester" } as const;
  const context = { env, identity };
  expect((await getSleep("2026-11-07", context)).totalMinutes).toBe(320);
  await expect(getSleep("2026-12-17", context)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(getImportedSleep("2026-11-07", context)).rejects.toMatchObject({ code: "NOT_CONNECTED" });
});
