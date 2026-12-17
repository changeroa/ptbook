import { expect, test } from "bun:test";
import { SignJWT } from "jose";
import { authenticate } from "../src/auth.js";
import type { Env } from "../src/env.js";

const audience = "https://ptbook-staging.changeroa.workers.dev/mcp/";
const env = {
  PTBOOK_AUTH_MODE: "healine-staging",
  PTBOOK_STAGING_ALLOWED_SUB: "staging-tester",
  PTBOOK_STAGING_JWT_SECRET: "local-test-signing-key-only-not-a-real-secret",
  PTBOOK_ADMIN_TOKEN: "local-test-admin",
} satisfies Partial<Env>;
const request = (token: string, url = audience) => new Request(url, {
  headers: { Authorization: `Bearer ${token}` },
});
const now = Math.floor(Date.now() / 1000);
const sign = (overrides = {}) => new SignJWT({
  iss: "healine-auth-staging", aud: audience, sub: env.PTBOOK_STAGING_ALLOWED_SUB,
  iat: now, exp: now + 900, scope: "ptbook:mcp", ...overrides,
}).setProtectedHeader({ alg: "HS256", typ: "JWT" })
  .sign(new TextEncoder().encode(env.PTBOOK_STAGING_JWT_SECRET));

test("staging accepts only its designated subject and validated MCP claims", async () => {
  expect(await authenticate(request(await sign()), env as Env)).toEqual({ kind: "owner", subject: "staging-tester" });
  for (const overrides of [{ exp: now - 1 }, { aud: "wrong" }, { sub: "other" },
    { iss: "wrong" }, { scope: "other" }, { iat: now - 901 }]) {
    expect(await authenticate(request(await sign(overrides)), env as Env)).toBeNull();
  }
});

test("staging fails closed with missing settings, admin credentials or another target", async () => {
  const signed = await sign();
  for (const config of [{ ...env, PTBOOK_STAGING_JWT_SECRET: "" },
    { ...env, PTBOOK_STAGING_ALLOWED_SUB: "" }, { ...env, PTBOOK_AUTH_MODE: undefined }]) {
    expect(await authenticate(request(signed), config as Env)).toBeNull();
  }
  expect(await authenticate(request(env.PTBOOK_ADMIN_TOKEN), env as Env)).toBeNull();
  const other = "https://ptbook.example/mcp/";
  expect(await authenticate(request(signed, other), env as Env)).toBeNull();
  expect(await authenticate(request(env.PTBOOK_ADMIN_TOKEN, other),
    { ...env, PTBOOK_AUTH_MODE: undefined } as unknown as Env)).toEqual({ kind: "owner", subject: "operator" });
});
