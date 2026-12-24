import { fmt, tidy } from "./amounts.ts";
import type { Ingredient, Recipe, Step } from "./recipe.ts";
type Use = Step["uses"][number];

// A heading belongs to the first ingredient under it. Spell it out for every
// ingredient while moving one, then keep only the first of each section.
export function moveIngredient(list: Ingredient[], n: number, by: 1 | -1) {
  let group: string | undefined;
  const all = list.map((i) => ({ ...i, group: (group = i.group ?? group) }));
  const item = all[n],
    other = all[n + by];
  if (!item || !other) return list;
  if (item.group !== other.group) item.group = other.group;
  else [all[n], all[n + by]] = [other, item];
  group = undefined;
  return all.map(({ group: own, ...i }): Ingredient => {
    const first = own !== group;
    group = own;
    return first && own ? { ...i, group: own } : i;
  });
}
export function removeIngredient(list: Ingredient[], n: number) {
  const { group } = list[n];
  const next = list[n + 1];
  return list.flatMap((i, k) =>
    k === n
      ? []
      : i === next && group && !next.group
        ? [{ ...next, group }]
        : [i],
  );
}

function shares(i: Ingredient, steps: Step[], except?: Step) {
  const uses = steps
    .filter((s) => s !== except)
    .flatMap((s) => s.uses.filter((u) => u.ingredient === i.id));
  const measured = uses.every((u) => typeof u.amount === "number");
  const sum = (part: (u: Use) => number) =>
    uses.reduce((total, u) => total + part(u), 0);
  return {
    uses,
    measured,
    low: measured ? sum((u) => Number(u.amount)) : 0,
    high: measured ? sum((u) => Number(u.max ?? u.amount)) : 0,
  };
}
// Start a new use with what the other steps leave. Zero means none is left.
export function nextUse(i: Ingredient, steps: Step[]): Use {
  const { uses, measured, low, high } = shares(i, steps);
  if (typeof i.amount !== "number" || !uses.length)
    return { ingredient: i.id, amount: i.amount, max: i.max };
  if (!measured) return { ingredient: i.id, amount: "some" };
  const amount = tidy(Math.max(0, i.amount - low));
  const max = i.max && tidy(Math.max(0, i.max - high));
  return amount > 1e-8
    ? { ingredient: i.id, amount, max: max && max > amount ? max : undefined }
    : { ingredient: i.id, amount: 0 };
}
export function splitNote(i: Ingredient, steps: Step[], step: Step) {
  const own = step.uses.find((u) => u.ingredient === i.id);
  if (typeof i.amount !== "number" || typeof own?.amount !== "number")
    return "";
  const all = shares(i, steps);
  const total = (n: number) => fmt(n) + (i.unit && " " + i.unit);
  if (all.uses.length < 2 || !all.measured) return "";
  if (!own.amount && all.low >= i.amount - 1e-8)
    return (
      "All " +
      total(i.amount) +
      " is already used in other steps. Lower an amount there to share it."
    );
  return all.low > i.amount + 1e-8 && !i.max
    ? "Steps use " + total(all.low) + " of " + total(i.amount) + "."
    : "";
}
