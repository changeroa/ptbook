import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { InMemoryTransport, LATEST_PROTOCOL_VERSION, type JSONRPCMessage } from "@modelcontextprotocol/server";
import type { Identity } from "../src/contracts.js";
import type { Env } from "../src/env.js";
import { createServer } from "../src/server.js";

const date = "2026-11-07"; // 2026-11-06T16:00:00Z belongs to November 7 in KST.
const db = new Database(":memory:");
db.exec(await Bun.file(new URL("../migrations/0001_day_state.sql", import.meta.url)).text());
db.exec(`
  CREATE TABLE data_source (id INTEGER, user_id TEXT);
  CREATE TABLE event_record (id INTEGER, data_source_id INTEGER, end_datetime TEXT, category TEXT);
  CREATE TABLE sleep_details (record_id INTEGER, sleep_total_duration_minutes INTEGER,
    sleep_deep_minutes INTEGER, sleep_rem_minutes INTEGER, sleep_efficiency_score REAL,
    sleep_stages TEXT, is_nap INTEGER);
  INSERT INTO data_source VALUES (1, 'fixture-user');
  INSERT INTO event_record VALUES (1, 1, '2026-11-06T16:00:00Z', 'sleep');
  INSERT INTO sleep_details VALUES (1, 320, 65, 70, 88, NULL, 0);
`);
afterEach(() => {
  db.exec("DELETE FROM ptbook_day_state; UPDATE sleep_details SET sleep_total_duration_minutes = 320;");
});

// Run the actual ledger and sleep SQL in SQLite, with D1's async result shapes.
const database = {
  prepare(sql: string) {
    const statement = db.prepare(sql);
    return { bind(...values: (string | number)[]) {
      return {
        first: async () => statement.get(...values),
        run: async () => ({ meta: { changes: statement.run(...values).changes } }),
      };
    } };
  },
};
async function withTools(kind: Identity["kind"], mapped: boolean, body: (call: ToolCall) => Promise<void>) {
  const env = {
    DB: database as unknown as D1Database,
    PTBOOK_VISION_MODEL: "unused",
    PTBOOK_DUMP_AS_OF: "2026-11-07T01:00:00Z",
    ...(mapped ? { PTBOOK_HEALINE_SUB: "fixture-user" } : {}),
  } satisfies Partial<Env>;
  const server = createServer({ env: env as Env, identity: { kind, subject: "test-account" },
    origin: "https://ptbook-staging.invalid" });
  const [client, transport] = InMemoryTransport.createLinkedPair();
  const pending = new Map<number, (message: JSONRPCMessage) => void>();
  let id = 0;
  client.onmessage = message => {
    if ("id" in message && typeof message.id === "number") pending.get(message.id)?.(message);
  };
  const request = async (method: string, params: Record<string, unknown>) => {
    const requestId = ++id;
    const response = new Promise<JSONRPCMessage>(resolve => pending.set(requestId, resolve));
    await client.send({ jsonrpc: "2.0", id: requestId, method, params });
    const message = await response;
    pending.delete(requestId);
    if (!("result" in message)) throw new Error(JSON.stringify(message));
    return message.result;
  };
  await server.connect(transport);
  await client.start();
  try {
    await request("initialize", { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {},
      clientInfo: { name: "plan-regression", version: "1.0.0" } });
    await client.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await body(async (name, args) => {
      const result = await request("tools/call", { name, arguments: { date, ...args } });
      const envelope = JSON.parse((result.content as { text: string }[])[0]!.text);
      expect(envelope.ok).toBe(true);
      return envelope;
    });
  } finally {
    await server.close();
  }
}

type ToolCall = (name: string, args?: Record<string, unknown>) => Promise<any>;
const savedLedger = () => db.query("SELECT * FROM ptbook_day_state").all();
const targets = (plan: {rows: {sets: number}[]}) => plan.rows.map(row => row.sets);

test("short example sleep is still displayed as sample but does not change stored targets", async () => {
  await withTools("sample", false, async call => {
    const example = await call("get_sleep");
    expect(example.meta.dataMode).toBe("sample");
    expect(example.data.totalMinutes).toBe(320);
    await call("get_today_plan", { requestId: "new-plan" });
    const saved = (await call("get_workout_plan")).data.plan;
    expect(targets(saved)).toEqual([3, 3, 3]);
    expect(saved.sleepDate).toBeNull();
  });
});

test("imported short sleep can adjust the plan; a repeat on the KST date preserves targets and progress", async () => {
  await withTools("owner", true, async call => {
    const first = (await call("get_today_plan", { requestId: "new-plan" })).data.result.plan;
    expect(targets(first)).toEqual([3, 2, 2]);
    expect(first.sleepDate).toBe(date);
    await call("log_set", { date, exercise: "스쿼트", kg: 60, reps: 8,
      occurredAt: "2026-11-06T16:00:00Z", requestId: "set-1" });
    const before = (await call("get_workout_plan")).data;
    expect(before.progress).toEqual({ completedSets: 1, totalSets: 7 });
    const ledger = savedLedger();
    db.exec("UPDATE sleep_details SET sleep_total_duration_minutes = 480;");
    const repeated = (await call("get_today_plan", { requestId: "repeat", availableMinutes: 20 })).data.result;
    expect(repeated).toEqual({ plan: before.plan, progress: before.progress });
    expect(savedLedger()).toEqual(ledger);
  });
});

test("an owner without a configured sleep mapping can save a default plan", async () => {
  await withTools("owner", false, async call => {
    const result = (await call("get_today_plan", { requestId: "new-plan" })).data.result;
    expect(targets(result.plan)).toEqual([3, 3, 3]);
    expect(result.plan.sleepDate).toBeNull();
  });
});
