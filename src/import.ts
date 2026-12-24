import { available } from "./units.ts";
import { fmt } from "./amounts.ts";
import { schema, type Recipe, type Step } from "./recipe.ts";

export const limit = 128 * 1024;
type Result =
  | { ok: true; recipe: Recipe; warnings: string[] }
  | { ok: false; errors: string[] };
function invalid(...errors: string[]): Result {
  return { ok: false, errors };
}

// Check keys before JSON.parse replaces earlier entries. JSON.parse handles syntax.
function checkTokens(text: string) {
  const levels: Set<string>[] = [];
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/g)) {
    if (token === "[" || token === "{") levels.push(new Set());
    if (token === "]" || token === "}") levels.pop();
    if (levels.length > 12)
      throw Error("Nesting exceeds 12 levels. Use the flat recipe structure.");
    if (token.endsWith(":")) {
      const key = JSON.parse(token.slice(0, -1));
      const keys = levels.at(-1);
      if (keys?.has(key))
        throw Error(
          "Duplicate key “" +
            String(key).slice(0, 80) +
            "”. Keep only one value per field.",
        );
      keys?.add(key);
    }
  }
}
// Chat replies often arrive as one Markdown code block.
export const unfence = (text: string) =>
  text.match(/^\s*```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```\s*$/)?.[1] ?? text;
const fields: Record<string, string> = {
  sourceUrl: "Source URL",
  uses: "Ingredient",
  text: "Instructions",
  group: "Section heading",
  note: "Preparation note",
};
function fieldName(path: PropertyKey[]) {
  return path
    .map((part) =>
      typeof part === "number"
        ? String(part + 1)
        : part === "ingredients" || part === "steps"
          ? String(part).slice(0, -1)
          : (fields[String(part)] ?? String(part)),
    )
    .join(" ")
    .replace(/^./, (c) => c.toUpperCase());
}
// Ids and field paths help someone editing JSON. Everyone else sees names.
export function readRecipe(text: string, forJson = true): Result {
  if (text.length > limit || new TextEncoder().encode(text).length > limit)
    return invalid(
      "Recipe exceeds 128 KiB. Remove embedded images or shorten the text.",
    );
  let raw: unknown;
  try {
    checkTokens(text);
    raw = JSON.parse(text);
  } catch (e) {
    return invalid(
      e instanceof Error && !(e instanceof SyntaxError)
        ? e.message
        : "Invalid JSON. Paste a single object without Markdown fences. " +
            (e instanceof Error ? e.message.slice(0, 160) : ""),
    );
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    return invalid(
      ...parsed.error.issues
        .slice(0, 12)
        .map((e) =>
          forJson
            ? (e.path.join(".") || "Recipe") + " · " + e.message
            : fieldName(e.path) +
              " · " +
              (e.code === "too_small" && e.origin === "string"
                ? "Fill this in."
                : e.message),
        ),
    );
  const r = parsed.data;
  const errors: string[] = [],
    warnings: string[] = [];
  if (r.yield.max !== undefined && r.yield.max < r.yield.amount)
    errors.push("yield.max must be at least yield.amount.");
  const index = new Map(r.ingredients.map((i) => [i.id, i]));
  if (index.size !== r.ingredients.length)
    errors.push("ingredients · Give each ingredient a unique id.");
  const named = (id: string) => (forJson ? id : (index.get(id)?.name ?? id));
  const uses = new Map<string, Array<{ n: number; u: Step["uses"][number] }>>();
  for (const [n, step] of r.steps.entries()) {
    const seen = new Set<string>();
    const path = "Step " + (n + 1);
    for (const u of step.uses) {
      if (!index.has(u.ingredient))
        errors.push(
          path + " · Unknown ingredient “" + u.ingredient + "”. Check its id.",
        );
      if (seen.has(u.ingredient))
        errors.push(
          path +
            " · Combine repeated uses of " +
            named(u.ingredient) +
            " or split this step.",
        );
      seen.add(u.ingredient);
      if (
        u.max !== undefined &&
        (typeof u.amount !== "number" || u.max < u.amount)
      )
        errors.push(
          path + " · Check the range for " + named(u.ingredient) + ".",
        );
      const entries = uses.get(u.ingredient) ?? [];
      entries.push({ n: n + 1, u });
      uses.set(u.ingredient, entries);
    }
    const refs = step.text.match(/\{[^{}]*\}/g) ?? [];
    if (/[{}]/.test(step.text.replace(/\{[^{}]*\}/g, "")))
      errors.push(path + " · Close every {ingredient} placeholder.");
    for (const ref of refs)
      if (!seen.has(ref.slice(1, -1)))
        errors.push(
          path + " · Add a use for " + ref + " or correct the placeholder.",
        );
  }
  for (const i of r.ingredients) {
    const entries = uses.get(i.id) ?? [];
    const name = forJson ? i.name + " (" + i.id + ")" : i.name;
    const unit = i.unit && " " + i.unit;
    if (
      i.max !== undefined &&
      (typeof i.amount !== "number" || i.max < i.amount)
    )
      errors.push(name + " · Check the ingredient range.");
    if (i.displayUnit && !available(i).includes(i.displayUnit))
      errors.push(
        name + " · Choose an available display unit or remove displayUnit.",
      );
    if (!entries.length)
      warnings.push(name + " has no step. Check where it belongs.");
    if (
      i.amount === "unknown" ||
      entries.some(({ u }) => u.amount === "unknown")
    )
      warnings.push(name + " has an unknown amount.");
    const remaining = entries.findIndex(({ u }) => u.amount === "remaining");
    if (
      remaining !== -1 &&
      (remaining === 0 || remaining !== entries.length - 1)
    )
      errors.push(
        name +
          " · Use “remaining” only after an earlier use, in the final step for this ingredient.",
      );
    if (entries.some(({ u }) => u.amount === "some"))
      warnings.push(name + " has an unspecified split.");
    if (typeof i.amount !== "number" || !entries.length) continue;
    const measured = entries.filter(({ u }) => typeof u.amount === "number");
    const sum = measured.reduce((a, { u }) => a + Number(u.amount), 0);
    const upper = measured.reduce(
      (a, { u }) => a + Number(u.max ?? u.amount),
      0,
    );
    const complete = measured.length === entries.length;
    const delta = sum - i.amount;
    const high = upper - (i.max ?? i.amount);
    const flexible = entries.some(({ u }) => u.extraAsNeeded);
    if (flexible && !i.max)
      errors.push(
        name +
          " · Supply a total range for extra water or other additions as needed.",
      );
    if (
      delta > 1e-8 ||
      high > 1e-8 ||
      (complete && (delta < -1e-8 || (!flexible && high < -1e-8))) ||
      (remaining >= 0 && delta >= 0 && !i.max)
    ) {
      const d = Math.abs(delta) > 1e-8 ? delta : high;
      const totals = entries
        .map(
          ({ n, u }) =>
            "step " + n + " (" + u.amount + (u.max ? "–" + u.max : "") + ")",
        )
        .join(", ");
      errors.push(
        name +
          " · " +
          totals +
          " vs " +
          i.amount +
          (i.max ? "–" + i.max : "") +
          unit +
          ". " +
          (d === 0
            ? "Nothing left for the remainder"
            : fmt(Math.abs(d)) + unit + (d > 0 ? " excess" : " unallocated")) +
          ". Correct the total or step amounts.",
      );
    }
  }
  return errors.length
    ? invalid(...errors.slice(0, 12))
    : { ok: true, recipe: r, warnings };
}
