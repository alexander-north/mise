import { protect, accountLimit, reserve, type Guards } from "./guards.ts";
import { capture, capacity, maxBody } from "./capture.ts";
import { library } from "./library.ts";
import { shortId } from "../src/paths.ts";
import { z } from "zod";
import { schema } from "../src/recipe.ts";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createAuthClient } from "./xauth/index.ts";
import { readRecipe, limit } from "../src/import.ts";
type Bindings = Guards & {
  MISE_SCANS?: string;
  DB: D1Database;
  APP_ORIGIN: string;
  ISSUER: string;
  CLIENT_ID: string;
  CLIENT_SECRET: string;
  SESSION_SECRET: string;
  VISION_PROVIDER?: string;
  VISION_API_KEY?: string;
  VISION_IMPORT_LIMIT?: string;
};
export type Env = {
  Bindings: Bindings;
  Variables: { owner: string; name: string };
};
const app = new Hono<Env>();
app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "same-origin");
  c.header("X-Content-Type-Options", "nosniff");
});
app.onError((_e, c) =>
  c.json({ error: "Could not complete the request. Please try again." }, 500),
);
app.use("/api/*", protect);
app.use("/auth/*", protect);
app.route("/api", library);
app.get("/api/schema/v1", (c) => c.json(z.toJSONSchema(schema)));
app.get("/api/health", async (c) => {
  await c.env.DB.prepare("SELECT slug FROM publications LIMIT 0").all();
  return c.json({ app: "mise", status: "ok" });
});
app.all("/auth/*", async (c) => {
  if (!c.env.APP_ORIGIN) return c.text("Login unavailable", 503);
  const response = await createAuthClient(c.env).handle(c.req.raw);
  return response ?? c.notFound();
});
const profileName = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^@\x00-\x1f]+$/);
async function authorName(db: D1Database, owner: string, fallback?: string) {
  const stored = await db
    .prepare("SELECT display_name FROM public_authors WHERE owner_id=?")
    .bind(owner)
    .first<string>("display_name");
  return stored ?? profileName.safeParse(fallback).data ?? "Mise cook";
}
app.get("/api/session", async (c) => {
  if (new URL(c.req.url).origin !== c.env.APP_ORIGIN)
    return c.json({ signedIn: false, login: false });
  const user = await createAuthClient(c.env).getSession(c.req.raw);
  return c.json({
    signedIn: !!user,
    hosted: capacity(c.env) > 0,
    // Stable across display-name changes without returning the identity subject.
    workspace: user
      ? Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(
                JSON.stringify(["mise.work", user.issuer, user.sub]),
              ),
            ),
          ),
          (byte) => byte.toString(16).padStart(2, "0"),
        ).join("")
      : undefined,
    login: true,
    name: user
      ? await authorName(
          c.env.DB,
          JSON.stringify([user.issuer, user.sub]),
          user.name,
        )
      : undefined,
  });
});
app.get("/api/public/:slug", async (c) => {
  const snapshot = await c.env.DB.prepare(
    "SELECT document FROM publications WHERE visible=1 AND slug=?",
  )
    .bind(c.req.param("slug"))
    .first<string>("document");
  return snapshot
    ? c.body(snapshot, 200, { "Content-Type": "application/json" })
    : c.notFound();
});
const authenticated: MiddlewareHandler<Env> = async (c, next) => {
  if (!c.env.APP_ORIGIN || new URL(c.req.url).origin !== c.env.APP_ORIGIN)
    return c.json({ error: "Use the main Mise site to sign in." }, 403);
  if (c.req.method !== "GET" && c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ error: "Request origin mismatch." }, 403);
  const user = await createAuthClient(c.env).getSession(c.req.raw);
  if (!user) return c.json({ error: "Sign in to open your recipes." }, 401);
  c.set("owner", JSON.stringify([user.issuer, user.sub]));
  c.set("name", user.name ?? "");
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const denied = await accountLimit(c, c.get("owner"));
    if (denied) return denied;
  }
  await next();
};
app.post(
  "/api/capture",
  async (c, next) =>
    capacity(c.env)
      ? next()
      : c.json(
          {
            error:
              "Hosted imports are disabled. Paste recipe JSON or enter it manually.",
          },
          503,
        ),
  authenticated,
  bodyLimit({
    maxSize: maxBody,
    onError: (c) => c.json({ error: "Image exceeds the upload limit." }, 413),
  }),
  capture,
);
app.use("/api/drafts/*", authenticated);
const budget: MiddlewareHandler<Env> = async (c, next) => {
  const denied = await reserve(c, c.get("owner"));
  if (denied) return denied;
  await next();
};
app.put(
  "/api/profile",
  authenticated,
  bodyLimit({ maxSize: 1024 }),
  budget,
  async (c) => {
    const parsed = z
      .strictObject({ name: profileName })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      return c.json(
        { error: "Use 1–64 characters without an email address." },
        400,
      );
    await c.env.DB.prepare(
      "INSERT INTO public_authors(owner_id,display_name) VALUES(?,?) ON CONFLICT(owner_id) DO UPDATE SET display_name=excluded.display_name",
    )
      .bind(c.get("owner"), parsed.data.name)
      .run();
    return c.json(parsed.data);
  },
);
app.get("/api/drafts", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, json_extract(draft,'$.title') AS title, substr(json_extract(draft,'$.description'),1,200) AS description,json_array_length(draft,'$.steps') AS steps,(SELECT count(*) FROM hearts h WHERE h.recipe_key=r.id) AS hearts, slug, r.revision, p.revision AS live FROM recipes r LEFT JOIN publications p ON p.recipe_id=r.id AND p.visible=1 WHERE owner_id=? ORDER BY updated_at DESC LIMIT 100",
  )
    .bind(c.get("owner"))
    .all();
  return c.json(results);
});
app.get("/api/drafts/:id", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT draft, r.revision, p.revision AS live, slug, json_extract(p.document,'$.title') AS publishedTitle FROM recipes r LEFT JOIN publications p ON p.recipe_id=r.id AND p.visible=1 WHERE id=? AND owner_id=?",
  )
    .bind(c.req.param("id"), c.get("owner"))
    .first<{
      draft: string;
      revision: number;
      slug: string | null;
      live: number | null;
    }>();
  return row ? c.json({ ...row, draft: JSON.parse(row.draft) }) : c.notFound();
});
app.use(
  "/api/drafts/*",
  bodyLimit({
    maxSize: limit,
    onError: (c) => c.json({ error: "Recipe exceeds 128 KiB." }, 413),
  }),
);
app.put("/api/drafts/:id", budget, async (c) => {
  if (c.req.header("Content-Type")?.split(";")[0] !== "application/json")
    return c.json({ error: "Expected JSON." }, 415);
  const parsed = readRecipe(await c.req.text());
  if (!parsed.ok) return c.json({ error: parsed.errors.join(" ") }, 400);
  const doc = JSON.stringify(parsed.recipe);
  if (new TextEncoder().encode(doc).length > limit)
    return c.json({ error: "Formatted recipe exceeds 128 KiB." }, 413);
  const owner = c.get("owner");
  if (c.req.param("id") === "new") {
    const id = shortId();
    const result = await c.env.DB.prepare(
      "INSERT INTO recipes(id,owner_id,draft) SELECT ?,?,? WHERE (SELECT count(*) FROM recipes WHERE owner_id=?)<100",
    )
      .bind(id, owner, doc, owner)
      .run();
    if (!result.meta.changes)
      return c.json({ error: "Your notebook is full (100 recipes)." }, 409);
    return c.json({ id, revision: 1 }, 201);
  }
  const id = c.req.param("id");
  const revision = Number(c.req.header("If-Match"));
  if (!Number.isSafeInteger(revision) || revision < 1)
    return c.json({ error: "A revision is required." }, 400);
  const result = await c.env.DB.prepare(
    "UPDATE recipes SET draft=?, revision=revision+1,updated_at=unixepoch() WHERE id=? AND owner_id=? AND revision=?",
  )
    .bind(doc, id, owner, revision)
    .run();
  if (!result.meta.changes)
    return c.json(
      { error: "Draft unavailable or changed. Reopen it before saving." },
      409,
    );
  return c.json({ id, revision: revision + 1 });
});
app.post("/api/drafts/:id/publish", budget, async (c) => {
  const revision = Number(c.req.header("If-Match"));
  if (!Number.isSafeInteger(revision) || revision < 1)
    return c.json({ error: "A revision is required." }, 400);
  const byline = await authorName(c.env.DB, c.get("owner"), c.get("name"));
  // Never publish under a different name from the one the cook confirmed.
  const confirmed = await c.req.text();
  if (confirmed && confirmed !== byline)
    return c.json(
      {
        error:
          "Your display name has changed. Refresh the page before sharing.",
      },
      409,
    );
  const updating = c.req.header("X-Mise-Update") === "1";
  const slug = await c.env.DB.prepare(
    `INSERT INTO publications(slug,recipe_id,document,revision,byline)
 SELECT ?,id,draft,revision,? FROM recipes WHERE id=? AND owner_id=? AND revision=?
 AND (?=0 OR EXISTS (SELECT 1 FROM publications WHERE recipe_id=recipes.id AND visible=1))
 ON CONFLICT(recipe_id) DO UPDATE SET visible=1,byline=excluded.byline,document=excluded.document, revision=excluded.revision, published_at=unixepoch()
 RETURNING slug`,
  )
    .bind(
      shortId(),
      byline,
      c.req.param("id"),
      c.get("owner"),
      revision,
      Number(updating),
    )
    .first<string>("slug");
  return slug
    ? c.json({ slug })
    : c.json(
        { error: "Draft unavailable or changed. Reopen it before publishing." },
        409,
      );
});
app.delete("/api/drafts/:id/publish", async (c) => {
  const revision = Number(c.req.header("If-Match"));
  if (!Number.isSafeInteger(revision) || revision < 1)
    return c.json({ error: "A revision is required." }, 400);
  const result = await c.env.DB.prepare(
    "UPDATE publications SET visible=0 WHERE recipe_id=? AND EXISTS (SELECT 1 FROM recipes WHERE id=recipe_id AND owner_id=? AND revision=?)",
  )
    .bind(c.req.param("id"), c.get("owner"), revision)
    .run();
  return result.meta.changes
    ? c.json({ ok: true })
    : c.json(
        { error: "Recipe unavailable or changed. Reopen it and try again." },
        409,
      );
});
// A public recipe must be taken private first. The revision ties the
// confirmation to the version the owner was looking at.
app.delete("/api/drafts/:id", async (c) => {
  const revision = Number(c.req.header("If-Match"));
  if (!Number.isSafeInteger(revision) || revision < 1)
    return c.json({ error: "A revision is required." }, 400);
  const id = c.req.param("id");
  const db = c.env.DB;
  const allowed = `EXISTS (SELECT 1 FROM recipes r WHERE r.id=? AND r.owner_id=? AND r.revision=?
 AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.recipe_id=r.id AND p.visible=1))`;
  const remove = (table: string, column: string) =>
    db
      .prepare(`DELETE FROM ${table} WHERE ${column}=? AND ${allowed}`)
      .bind(id, id, c.get("owner"), revision);
  // One transaction. The recipe goes last because the others depend on it.
  const results = await db.batch([
    remove("hearts", "recipe_key"),
    remove("unit_choices", "recipe_key"),
    remove("publications", "recipe_id"),
    remove("recipes", "id"),
  ]);
  return results[3].meta.changes
    ? c.json({ ok: true })
    : c.json(
        {
          error:
            "Recipe unavailable, changed or public. Reopen it and try again.",
        },
        409,
      );
});
app.notFound((c) => c.json({ error: "Recipe or page not found." }, 404));
export default app;
