import {
  validateJwtAccessToken,
  discoveryRequest,
  processDiscoveryResponse,
  clockTolerance,
} from "oauth4webapi";
import type { Context } from "hono";
import type { Env } from "./index.ts";

export const readScope = "recipes.read";
export const writeScope = "recipes.write";
export const metadataPath = "/.well-known/oauth-protected-resource/api/mcp";

export function linked(env: Env["Bindings"]) {
  if (
    env.MISE_MCP !== "linked" ||
    !env.MCP_CLIENT_ID?.trim() ||
    env.MCP_CLIENT_ID === env.CLIENT_ID ||
    (env.MCP_DIRECTORY_CLIENT_ID !== undefined &&
      (!env.MCP_DIRECTORY_CLIENT_ID.trim() ||
        env.MCP_DIRECTORY_CLIENT_ID === env.CLIENT_ID ||
        env.MCP_DIRECTORY_CLIENT_ID === env.MCP_CLIENT_ID)) ||
    !URL.canParse(env.APP_ORIGIN) ||
    !URL.canParse(env.ISSUER)
  )
    return false;
  const app = new URL(env.APP_ORIGIN),
    issuer = new URL(env.ISSUER);
  return (
    app.protocol === "https:" &&
    app.origin === env.APP_ORIGIN &&
    issuer.protocol === "https:" &&
    issuer.origin !== app.origin &&
    issuer.origin + "/api/auth" === env.ISSUER
  );
}

export function metadata(env: Env["Bindings"]) {
  return {
    resource: env.APP_ORIGIN + "/api/mcp",
    authorization_servers: [env.ISSUER],
    scopes_supported: [readScope, writeScope],
  };
}

// Only public issuer metadata and keys survive a request. Never follow a
// token-supplied URL or send credentials to an arbitrary discovery endpoint.
let cached:
  | {
      issuer: string;
      expires: number;
      jwks_uri: string;
      status: string;
    }
  | undefined;

async function discover(issuer: string) {
  if (cached?.issuer === issuer && cached.expires > Date.now()) return cached;
  const url = new URL(issuer);
  const response = await discoveryRequest(url, {
    algorithm: "oauth2",
    signal: AbortSignal.timeout(5000),
  });
  const info = await processDiscoveryResponse(url, response);
  if (
    info.issuer !== issuer ||
    info.jwks_uri !== issuer + "/jwks" ||
    info.delegated_status_endpoint !== issuer + "/oauth2/status"
  )
    throw Error("Unexpected XAuth metadata");
  cached = {
    issuer,
    expires: Date.now() + 300_000,
    jwks_uri: info.jwks_uri,
    status: info.delegated_status_endpoint,
  };
  return cached;
}

type Access =
  | { owner: string }
  | { error: "invalid_token" | "insufficient_scope" | "unavailable" };

export async function account(
  c: Context<Env>,
  scopes: string[],
): Promise<Access> {
  const { env } = c;
  const authorization = c.req.header("Authorization");
  const invalid = { error: "invalid_token" } as const;
  if (
    !linked(env) ||
    !authorization ||
    !/^Bearer [^\s,]+$/i.test(authorization)
  )
    return invalid;
  const resource = metadata(env).resource;
  try {
    const server = await discover(env.ISSUER);
    const claims = await validateJwtAccessToken(server, c.req.raw, resource, {
      signingAlgorithms: ["RS256"],
      [clockTolerance]: 0,
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
    if (
      typeof claims?.sub !== "string" ||
      !claims.sub ||
      !claims.jti ||
      claims.aud !== resource ||
      typeof claims.client_id !== "string" ||
      (claims.client_id !== env.MCP_CLIENT_ID &&
        claims.client_id !== env.MCP_DIRECTORY_CLIENT_ID) ||
      typeof claims.scope !== "string" ||
      !Number.isSafeInteger(claims.iat) ||
      !Number.isSafeInteger(claims.exp) ||
      claims.iat > Math.floor(Date.now() / 1000) ||
      claims.exp <= claims.iat ||
      claims.exp - claims.iat > 300
    )
      return invalid;

    // Rotation and withdrawal can invalidate a still-signed, unexpired JWT.
    const response = await fetch(server.status, {
      method: "POST",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      headers: { Authorization: authorization },
      body: new URLSearchParams({ resource }),
    });
    if (!response.ok || response.redirected) return { error: "unavailable" };
    const status = (await response.json()) as {
      active?: unknown;
      account_type?: unknown;
    };
    if (status?.active === false) return invalid;
    if (status?.active !== true) return { error: "unavailable" };
    // Older issuers omit the type. Only the original, single-client setup
    // may accept such a response, and never for a reserved sample subject.
    if (claims.sub.startsWith("reviewer_")) {
      if (
        !/^reviewer_[a-f0-9]{32}$/.test(claims.sub) ||
        claims.client_id !== env.MCP_DIRECTORY_CLIENT_ID ||
        status.account_type !== "reviewer"
      )
        return invalid;
    } else if (
      status.account_type !== "user" &&
      (env.MCP_DIRECTORY_CLIENT_ID || status.account_type !== undefined)
    ) {
      return invalid;
    }
    const granted = new Set(claims.scope.split(" "));
    if (!scopes.every((s) => granted.has(s)))
      return { error: "insufficient_scope" };
    return { owner: JSON.stringify([claims.iss, claims.sub]) };
  } catch {
    return { error: "unavailable" };
  }
}
