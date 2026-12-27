import type { Context } from "hono";
import type { Env } from "./index.ts";
import { shortId } from "../src/paths.ts";
import { readRecipe, limit } from "../src/import.ts";

// Callers authenticate, throttle the account and reserve a write before saving.
export async function saveDraft(
  c: Context<Env>,
  owner: string,
  id: string,
  revision: number,
  text: string,
) {
  const parsed = readRecipe(text);
  if (!parsed.ok) return c.json({ error: parsed.errors.join(" ") }, 400);
  const doc = JSON.stringify(parsed.recipe);
  if (new TextEncoder().encode(doc).length > limit)
    return c.json({ error: "Formatted recipe exceeds 128 KiB." }, 413);
  if (id === "new") {
    const newId = shortId();
    const result = await c.env.DB.prepare(
      "INSERT INTO recipes(id,owner_id,draft) SELECT ?,?,? WHERE (SELECT count(*) FROM recipes WHERE owner_id=?)<100",
    )
      .bind(newId, owner, doc, owner)
      .run();
    if (!result.meta.changes)
      return c.json({ error: "Your notebook is full (100 recipes)." }, 409);
    return c.json({ id: newId, revision: 1 }, 201);
  }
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
}
