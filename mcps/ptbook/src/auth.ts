import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { Identity } from "./contracts.js";
import type { Env } from "./env.js";

const keys = createRemoteJWKSet(new URL("https://id.guuey.com/.well-known/jwks.json"));

export async function authenticate(request: Request, env: Env): Promise<Identity | null> {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7);
  const stagingToken = env.PTBOOK_HEALINE_OWNER_TOKEN;
  if (new URL(request.url).href === "https://ptbook-staging.changeroa.workers.dev/mcp/" &&
      env.PTBOOK_OWNER_SUB && stagingToken && /^[!-~]{32,8192}$/.test(stagingToken) &&
      stagingToken !== env.PTBOOK_ADMIN_TOKEN && /^[!-~]{32,8192}$/.test(token)) {
    const digest = async (value: string) => new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    );
    const [expected, supplied] = await Promise.all([digest(stagingToken), digest(token)]);
    let difference = 0;
    for (let i = 0; i < expected.length; i++) difference |= expected[i]! ^ supplied[i]!;
    if (difference === 0) return { kind: "owner", subject: env.PTBOOK_OWNER_SUB };
  }
  // The operator credential is for private curl verification, never Guuey guest traffic.
  if (env.PTBOOK_ADMIN_TOKEN && token === env.PTBOOK_ADMIN_TOKEN) {
    return { kind: "owner", subject: "operator" };
  }
  if (!env.PTBOOK_APP_ID) return null;
  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ["RS256"],
      issuer: "https://id.guuey.com",
      audience: `${new URL(request.url).origin}/mcp/`,
      requiredClaims: ["exp", "sub", "app_id"],
    });
    if (payload["app_id"] !== env.PTBOOK_APP_ID || !payload.sub) return null;
    const owner = payload.sub === env.PTBOOK_OWNER_SUB &&
      payload["issuerAuthMode"] === "native-pool";
    return { kind: owner ? "owner" : "sample", subject: payload.sub };
  } catch (error) {
    if (error instanceof errors.JOSEError || error instanceof TypeError) return null;
    throw error;
  }
}
