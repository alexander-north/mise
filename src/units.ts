import type { Ingredient } from "./recipe.ts";
// NIST Handbook 130, Appendix A. Unqualified cups and spoons have no assumed convention.
const weight: Record<string, number> = {
  g: 1,
  kg: 1000,
  oz: 28.3495,
  lb: 453.59237,
};
const volume: Record<string, number> = {
  mL: 1,
  L: 1000,
  "US fl oz": 29.5735,
  "US cup": 236.588,
};
export type Units = Record<string, string>;
function factors(unit: string) {
  if (Object.hasOwn(weight, unit)) return weight;
  if (Object.hasOwn(volume, unit)) return volume;
}
export const available = (i: Ingredient) =>
  typeof i.amount === "number" ? Object.keys(factors(i.unit) ?? {}) : [];
export function conversion(i: Ingredient, target?: string) {
  const table = factors(i.unit);
  return table && target && Object.hasOwn(table, target)
    ? { unit: target, multiple: table[i.unit] / table[target] }
    : { unit: i.unit, multiple: 1 };
}
