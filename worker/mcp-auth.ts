import {
  validateJwtAccessToken,
  jwksCache,
  clockTolerance,
  type JWKSCacheInput,
} from "oauth4webapi";
import type { Context } from "hono";
import type { Env } from "./index.ts";

export const readScope = "recipes.read";
export const writeScope = "recipes.write";
export const metadataPath = "/.well-known/oauth-protected-resource/api/mcp";

export function linked(env: Env["Bindings"]) {
  return (
    env.MISE_MCP === "linked" &&
    !!env.MCP_CLIENT_ID &&
    env.APP_ORIGIN?.startsWith("https://") &&
    env.ISSUER?.startsWith("https://") &&
    env.MCP_JWKS_URI?.startsWith("https://")
  );
}

export function metadata(env: Env["Bindings"]) {
  return {
    resource: env.APP_ORIGIN + "/api/mcp",
    authorization_servers: [env.ISSUER],
    scopes_supported: [readScope, writeScope],
  };
}

// Only cache the configured issuer's public keys. Never accept a browser
// session, ID token, or user/account identifier supplied by a tool caller.
let keys: { uri: string; cache: JWKSCacheInput } | undefined;
export async function account(c: Context<Env>, scopes: string[]) {
  const { env } = c;
  const uri = env.MCP_JWKS_URI;
  if (
    !linked(env) ||
    !uri ||
    !/^Bearer /i.test(c.req.header("Authorization") ?? "")
  )
    return;
  if (keys?.uri !== uri) keys = { uri, cache: {} };
  const claims = await validateJwtAccessToken(
    { issuer: env.ISSUER, jwks_uri: uri },
    c.req.raw,
    metadata(env).resource,
    {
      [jwksCache]: keys.cache,
      [clockTolerance]: 0,
      signal: AbortSignal.timeout(5000),
    },
  ).catch(() => undefined);
  if (
    !claims?.sub ||
    claims.client_id !== env.MCP_CLIENT_ID ||
    typeof claims.scope !== "string" ||
    !scopes.every((scope) => claims.scope?.split(" ").includes(scope))
  )
    return;
  return JSON.stringify([claims.iss, claims.sub]);
}
