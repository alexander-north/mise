import { accountLimit, reserve } from "./guards.ts";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Env } from "./index.ts";
import { createAuthClient } from "./xauth/index.ts";
import { demoId, demoByline } from "../src/paths.ts";
import demo from "../src/pad-thai.json" with { type: "json" };
import { available } from "../src/units.ts";
import type { Recipe } from "../src/recipe.ts";

export const library = new Hono<Env>();
// The account reading this page, if any.
async function readerOf(c: Context<Env>) {
  if (new URL(c.req.url).origin !== c.env.APP_ORIGIN) return "";
  const user = await createAuthClient(c.env).getSession(c.req.raw);
  return user ? JSON.stringify([user.issuer, user.sub]) : "";
}
library.get("/library", (c) => shelf(c));
library.get("/hearted", async (c) => {
  const reader = await readerOf(c);
  return reader
    ? shelf(c, reader)
    : c.json({ error: "Sign in to see your hearted recipes." }, 401);
});
// Visible publications only. A reader narrows them to that account's hearts.
async function shelf(c: Context<Env>, reader = "") {
  const q = (c.req.query("q") ?? "").trim();
  if (q.length > 80) return c.json({ error: "Search is too long." }, 400);
  const author = c.req.query("author") ?? "";
  const offset = Number(c.req.query("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0)
    return c.json({ error: "Invalid offset" }, 400);
  return c.json(await searchShelf(c.env.DB, q, offset, author, reader));
}

export async function searchShelf(
  db: D1Database,
  q: string,
  offset: number,
  author = "",
  reader = "",
) {
  // D1 caps LIKE patterns at 50 bytes. instr has no wildcards to escape.
  const rows = await db
    .prepare(
      `SELECT slug,COALESCE(a.display_name,p.byline) AS byline,a.public_id AS authorId,a.demo AS demo,json_extract(document,'$.title') AS title,
 substr(json_extract(document,'$.description'),1,200) AS description,
 json_array_length(document,'$.steps') AS steps,
 (SELECT count(*) FROM hearts h WHERE h.recipe_key=p.recipe_id) AS hearts
 FROM publications p JOIN recipes r ON r.id=p.recipe_id JOIN public_authors a ON a.owner_id=r.owner_id WHERE p.visible=1 AND (?='' OR a.public_id=?)
 AND (?='' OR instr(lower(json_extract(document,'$.title')),lower(?)) OR instr(lower(json_extract(document,'$.description')),lower(?)))
 AND (?='' OR EXISTS (SELECT 1 FROM hearts mine WHERE mine.recipe_key=p.recipe_id AND mine.reader=?)) ORDER BY published_at DESC,slug LIMIT 51 OFFSET ?`,
    )
    .bind(author, author, q, q, q, reader, reader, offset)
    .all();
  const cards = rows.results.slice(0, 50);
  const found = (demo.title + "\n" + demo.description)
    .toLowerCase()
    .includes(q.toLowerCase());
  if (!offset && found && (!author || author === "mise")) {
    const hearts = await db
      .prepare(
        "SELECT count(*) AS n,count(CASE WHEN reader=? THEN 1 END) AS own FROM hearts WHERE recipe_key=?",
      )
      .bind(reader, demoId)
      .first<{ n: number; own: number }>();
    if (!reader || hearts?.own)
      cards.unshift({
        slug: demoId,
        authorId: "mise",
        demo: 1,
        title: demo.title,
        description: demo.description,
        byline: demoByline,
        steps: demo.steps.length,
        hearts: hearts?.n ?? 0,
      });
  }
  return { cards, more: rows.results.length > 50 };
}

library.use(
  "/info/*",
  bodyLimit({
    maxSize: 16384,
    onError: (c) => c.json({ error: "Request too large." }, 413),
  }),
);
const preference = z.strictObject({
  ingredient: z.string().max(40),
  unit: z.string().max(32),
});
library.on(["GET", "PUT"], "/info/:kind/:id", async (c) => {
  const { kind, id } = c.req.param();
  if (kind !== "draft" && kind !== "r") return c.notFound();
  const sameSite = new URL(c.req.url).origin === c.env.APP_ORIGIN;
  const user = sameSite
    ? await createAuthClient(c.env).getSession(c.req.raw)
    : undefined;
  const reader = user ? JSON.stringify([user.issuer, user.sub]) : "";
  if (c.req.method === "PUT") {
    if (!user) return c.json({ error: "Sign in to save this change." }, 401);
    if (c.req.header("Origin") !== c.env.APP_ORIGIN)
      return c.json({ error: "Request origin mismatch." }, 403);
  }
  if (c.req.method === "PUT") {
    const denied = await accountLimit(c, reader);
    if (denied) return denied;
  }
  type RecordRow = {
    key: string;
    authorId?: string;
    demo?: number;
    author: string;
    document: string;
    byline: string;
    slug: string | null;
  };
  const row: RecordRow | null =
    kind === "r" && id === demoId
      ? {
          key: demoId,
          author: "demo",
          authorId: "mise",
          demo: 1,
          document: JSON.stringify(demo),
          byline: demoByline,
          slug: demoId,
        }
      : kind === "r"
        ? await c.env.DB.prepare(
            "SELECT recipe_id AS key,r.owner_id AS author,a.public_id AS authorId,a.demo AS demo,document,COALESCE(a.display_name,byline) AS byline,slug FROM publications JOIN recipes r ON r.id=recipe_id JOIN public_authors a ON a.owner_id=r.owner_id WHERE visible=1 AND slug=?",
          )
            .bind(id)
            .first<RecordRow>()
        : await c.env.DB.prepare(
            "SELECT id AS key,owner_id AS author,draft AS document,byline,slug FROM recipes LEFT JOIN publications ON id=recipe_id AND visible=1 WHERE id=? AND owner_id=?",
          )
            .bind(id, reader)
            .first<RecordRow>();
  if (!row) return c.notFound();
  const key = row.key;
  if (c.req.method === "PUT") {
    const data = await c.req.json().catch(() => null);
    // Resets can remove every stored preference for this recipe.
    const cost =
      data?.reset === true
        ? 200
        : Math.max(1, Math.min(200, Object.keys(data?.units ?? {}).length));
    const denied = await reserve(c, reader, Math.ceil(cost / 5));
    if (denied) return denied;
    if (z.strictObject({ reset: z.literal(true) }).safeParse(data).success) {
      await c.env.DB.prepare(
        "DELETE FROM unit_choices WHERE reader=? AND recipe_key=?",
      )
        .bind(reader, key)
        .run();
      return c.json({ ok: true });
    }
    const group = z
      .strictObject({ units: z.record(z.string().max(40), z.string().max(32)) })
      .safeParse(data);
    if (group.success) {
      const items = (JSON.parse(row.document) as Recipe).ingredients;
      const choices = Object.entries(group.data.units);
      if (
        choices.length > 200 ||
        choices.some(([id, target]) => {
          const i = items.find((i) => i.id === id);
          return !i || !available(i).includes(target);
        })
      )
        return c.json({ error: "Unavailable unit." }, 400);
      await c.env.DB.prepare(
        "INSERT OR REPLACE INTO unit_choices(reader,recipe_key,ingredient,unit) SELECT ?,?,key,value FROM json_each(?)",
      )
        .bind(reader, key, JSON.stringify(group.data.units))
        .run();
      return c.json({ ok: true });
    }
    const choice = preference.safeParse(data);
    if (choice.success) {
      const { ingredient, unit } = choice.data;
      const item = (JSON.parse(row.document) as Recipe).ingredients.find(
        (i) => i.id === ingredient,
      );
      if (!item || !available(item).includes(unit))
        return c.json({ error: "Unavailable unit." }, 400);
      await c.env.DB.prepare(
        "INSERT INTO unit_choices(reader,recipe_key,ingredient,unit) VALUES(?,?,?,?) ON CONFLICT(reader,recipe_key,ingredient) DO UPDATE SET unit=excluded.unit",
      )
        .bind(reader, key, ingredient, unit)
        .run();
      return c.json({ ok: true });
    }
    const heart = z.strictObject({ heart: z.boolean() }).safeParse(data);
    if (!heart.success || !row.slug)
      return c.json({ error: "Choose a published recipe." }, 400);
    await c.env.DB.prepare(
      heart.data.heart
        ? "INSERT OR IGNORE INTO hearts(recipe_key,reader) VALUES(?,?)"
        : "DELETE FROM hearts WHERE recipe_key=? AND reader=?",
    )
      .bind(key, reader)
      .run();
  }
  const counts = await c.env.DB.prepare(
    "SELECT count(*) AS hearts, count(CASE WHEN reader=? THEN 1 END) AS liked FROM hearts WHERE recipe_key=?",
  )
    .bind(reader, key)
    .first<{ hearts: number; liked: number }>();
  const choices = user
    ? (
        await c.env.DB.prepare(
          "SELECT ingredient,unit FROM unit_choices WHERE reader=? AND recipe_key=?",
        )
          .bind(reader, key)
          .all<{ ingredient: string; unit: string }>()
      ).results
    : [];
  return c.json({
    hearts: counts?.hearts ?? 0,
    liked: !!counts?.liked,
    byline: row.byline,
    authorId: row.authorId,
    demo: !!row.demo,
    ownerDraft: reader === row.author ? key : undefined,
    units: Object.fromEntries(choices.map((x) => [x.ingredient, x.unit])),
  });
});
