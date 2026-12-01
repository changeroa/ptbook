import { expect, test } from "bun:test";
import { authenticate } from "../src/auth.js";
import type { Env } from "../src/env.js";

test("the Healine credential maps to the exact owner only on isolated ptbook MCP", async () => {
  const token = "server-only-fixture-".repeat(3);
  const env = { PTBOOK_OWNER_SUB: "owner-sub", PTBOOK_HEALINE_OWNER_TOKEN: token } as Env;
  const staging = "https://ptbook-staging.changeroa.workers.dev/mcp/";
  const request = (url: string, bearer = token) => new Request(url, {
    headers: { Authorization: `Bearer ${bearer}` },
  });
  expect(await authenticate(request(staging), env)).toEqual({ kind: "owner", subject: "owner-sub" });
  expect(await authenticate(request(staging, "browser-fixture-".repeat(3)), env)).toBeNull();
  expect(await authenticate(request("https://production.example/mcp/"), env)).toBeNull();
  expect(await authenticate(request(staging), { ...env, PTBOOK_OWNER_SUB: undefined })).toBeNull();
});
