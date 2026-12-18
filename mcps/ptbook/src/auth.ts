import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { Identity } from "./contracts.js";
import type { Env } from "./env.js";

const keys = createRemoteJWKSet(new URL("https://id.guuey.com/.well-known/jwks.json"));

const stagingAudience = "https://ptbook-staging.changeroa.workers.dev/mcp/";
const stagingOrigin = new URL(stagingAudience).origin;

async function authenticateStaging(request: Request, token: string, env: Env): Promise<Identity | null> {
  if (request.url !== stagingAudience || token.length > 8192 ||
      !env.PTBOOK_STAGING_JWT_SECRET || !env.PTBOOK_STAGING_ALLOWED_SUB) return null;
  const key = new TextEncoder().encode(env.PTBOOK_STAGING_JWT_SECRET);
  if (key.length < 32) return null;
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      issuer: "healine-auth-staging",
      audience: stagingAudience,
      typ: "JWT",
      maxTokenAge: "15m",
      requiredClaims: ["sub", "exp", "iat"],
    });
    if (payload.scope !== "ptbook:mcp" || payload.sub !== env.PTBOOK_STAGING_ALLOWED_SUB) return null;
    return { kind: "owner", subject: payload.sub };
  } catch (error) {
    if (error instanceof errors.JOSEError || error instanceof TypeError) return null;
    throw error;
  }
}

export async function authenticate(request: Request, env: Env): Promise<Identity | null> {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7);
  if (env.PTBOOK_AUTH_MODE === "healine-staging" || new URL(request.url).origin === stagingOrigin) {
    return env.PTBOOK_AUTH_MODE === "healine-staging"
      ? authenticateStaging(request, token, env) : null;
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
