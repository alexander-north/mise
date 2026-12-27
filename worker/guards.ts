import type { Context, MiddlewareHandler } from "hono";
import type { Env } from "./index.ts";

type Limiter = { limit(input: { key: string }): Promise<{ success: boolean }> };
export type Guards = Record<
  "MISE_READ" | "MISE_AUTH" | "MISE_WRITE" | "MISE_ACCOUNT" | "MISE_TOTAL",
  Limiter
>;

// Suppress repeated log entries within each warm Worker instance.
const lastWarning = new Map<keyof Guards, number>();

async function admit(c: Context<Env>, binding: keyof Guards, key: string) {
  try {
    const result = await c.env[binding].limit({ key: "mise:v1:" + key });
    if (result.success) return;
    const minute = Math.floor(Date.now() / 60000);
    if (lastWarning.get(binding) !== minute) {
      lastWarning.set(binding, minute);
      console.warn(JSON.stringify({ event: "mise.throttled", binding }));
    }
    c.header("Retry-After", "60");
    return c.json({ error: "Too many requests. Try again in a minute." }, 429);
  } catch {
    return c.json(
      { error: "Mise is temporarily unavailable. Please retry shortly." },
      503,
    );
  }
}

// The edge supplies this header. Never use client-supplied forwarding chains.
export const protect: MiddlewareHandler<Env> = async (c, next) => {
  const path = c.req.path;
  const auth = path.startsWith("/auth/");
  const bucket = auth
    ? "MISE_AUTH"
    : path === "/api/mcp" || c.req.method === "GET" || c.req.method === "HEAD"
      ? "MISE_READ"
      : "MISE_WRITE";
  const denied = await trafficLimit(c, bucket);
  if (denied) return denied;
  await next();
};

// Every MCP envelope consumes a read. Mutating tools also use the write pool.
export async function trafficLimit(
  c: Context<Env>,
  bucket: "MISE_AUTH" | "MISE_READ" | "MISE_WRITE",
) {
  const denied = await admit(
    c,
    bucket,
    c.req.header("CF-Connecting-IP") || "unknown",
  );
  if (denied) return denied;
  // Separate pools so a busy public library cannot exhaust the write pool.
  return admit(c, "MISE_TOTAL", bucket);
}

export async function accountLimit(c: Context<Env>, owner: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(owner),
  );
  return admit(c, "MISE_ACCOUNT", Array.from(new Uint8Array(digest)).join("-"));
}

// Reserve before writes, across all regions, without counting anonymous reads
// as writes. Never refund on ambiguous completion or retry an operation here.
export async function reserve(c: Context<Env>, owner: string, cost = 1) {
  let result: { used: number } | null;
  try {
    result = await c.env.DB.prepare(
      `
 UPDATE mise_usage
 SET used=CASE WHEN day=date('now') THEN used ELSE 0 END + ?,
     day=date('now'), writer=?, cost=?
 WHERE id=1 AND (day<>date('now') OR used+?<=5000)
 AND COALESCE((SELECT used FROM mise_writer_usage WHERE owner=? AND day=date('now')),0)+?<=500
 RETURNING used`,
    )
      .bind(cost, owner, cost, cost, owner, cost)
      .first<{ used: number }>();
  } catch {
    return c.json(
      { error: "Saving is temporarily unavailable. Please retry shortly." },
      503,
    );
  }
  if (!result) {
    c.header(
      "Retry-After",
      String(86400 - (Math.floor(Date.now() / 1000) % 86400)),
    );
    return c.json(
      { error: "Daily saving limit reached. Try again after midnight UTC." },
      429,
    );
  }
  for (const threshold of [4000, 4900, 5000]) {
    if (result.used >= threshold && result.used - cost < threshold)
      console.warn(
        JSON.stringify({
          event: "mise.write_budget",
          threshold,
          used: result.used,
          limit: 5000,
        }),
      );
  }
}
