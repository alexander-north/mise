import type { Ingredient } from "./recipe.ts";
// NIST Handbook 130, Appendix A. Never assume a convention for generic cups or spoons.
const mass: Record<string, number> = {
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
};
const cup = 236.5882365;
const volume: Record<string, number> = {
  mL: 1,
  L: 1000,
  "US fl oz": cup / 8,
  "US cup": cup,
  "US tsp": cup / 48,
  "US tbsp": cup / 16,
};
export type Units = Record<string, string>;
export const chart =
  "https://www.kingarthurbaking.com/learn/ingredient-weight-chart";
// King Arthur Baking, Ingredient Weight Chart. Only unqualified, exact matches.
const gramsPerCup = new Map([
  ["all-purpose flour", 120],
  ["all purpose flour", 120],
  ["cornstarch", 112],
  ["granulated white sugar", 198],
  ["white granulated sugar", 198],
]);
export function equivalent(i: Ingredient) {
  return i.note ? undefined : gramsPerCup.get(i.name.trim().toLowerCase());
}
function factors(unit: string) {
  if (Object.hasOwn(mass, unit)) return mass;
  if (Object.hasOwn(volume, unit)) return volume;
}
export function available(i: Ingredient) {
  const table = factors(i.unit);
  if (typeof i.amount !== "number" || !table) return [];
  return Object.keys(table).concat(
    equivalent(i) ? Object.keys(table === mass ? volume : mass) : [],
  );
}
export function conversion(i: Ingredient, target?: string) {
  const from = factors(i.unit);
  const unit = [target, i.displayUnit].find(
    (u) => u && available(i).includes(u),
  );
  if (!unit || !from) return { unit: i.unit, multiple: 1, estimated: false };
  const to = factors(unit)!;
  const density = (equivalent(i) ?? 1) / cup;
  const multiplier = from === to ? 1 : from === mass ? 1 / density : density;
  return {
    unit,
    multiple: (from[i.unit] * multiplier) / to[unit],
    estimated: from !== to,
  };
}
export function preset(
  ingredients: Ingredient[],
  system: "metric" | "customary",
) {
  const units: Units = Object.create(null);
  for (const i of ingredients) {
    if (!available(i).length) continue;
    const byMass = factors(conversion(i).unit) === mass;
    units[i.id] =
      system === "metric" ? (byMass ? "g" : "mL") : byMass ? "oz" : "US fl oz";
  }
  return units;
}
