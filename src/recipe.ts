import { conversion } from "./units.ts";
import { z } from "zod";
const label = z.string().trim().min(1).max(160);
const id = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const quantity = z.number().min(0.000001).max(1000000);
const amount = z.union([
  quantity,
  z.enum(["unknown", "to taste", "as needed"]),
]);
const use = z.strictObject({
  ingredient: id,
  amount: z.union([amount, z.enum(["remaining", "some"])]),
  max: quantity.optional(),
  extraAsNeeded: z.boolean().optional(),
});
export const schema = z.strictObject({
  schemaVersion: z.literal(1),
  title: label,
  sourceUrl: z
    .string()
    .trim()
    .max(2048)
    .regex(/^https?:\/\/[^\s\\]+$/i)
    .url()
    .refine((value) => {
      try {
        const u = new URL(value);
        return !u.username && !u.password;
      } catch {
        return false;
      }
    }, "Use a web address without login details.")
    .optional(),
  description: z.string().max(600).optional(),
  yield: z.strictObject({
    amount: quantity,
    unit: label,
    max: quantity.optional(),
  }),
  ingredients: z
    .array(
      z.strictObject({
        id,
        name: label,
        amount,
        unit: z.string().max(32),
        displayUnit: z.string().min(1).max(32).optional(),
        scaling: z.enum(["linear", "whole", "fixed"]),
        max: quantity.optional(),
        note: label.optional(),
        group: label.optional(),
        approximate: z.boolean().optional(),
        optional: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(200),
  steps: z
    .array(
      z.strictObject({
        title: label,
        text: z.string().trim().min(1).max(3000),
        uses: z.array(use).max(200),
      }),
    )
    .min(1)
    .max(200),
});
export type Recipe = z.infer<typeof schema>;
export type Ingredient = Recipe["ingredients"][number];
export type Step = Recipe["steps"][number];
export const fmt = (n: number) =>
  n !== 0 && Math.abs(n) < 0.01
    ? Number(n.toPrecision(3)).toString()
    : String(Number(n.toFixed(2)));
export function display(
  i: Ingredient,
  scale: number,
  u?: Step["uses"][number],
  target?: string,
) {
  const { amount, max } = u ?? i;
  if (typeof amount !== "number")
    return amount === "unknown" ? "amount unknown" : amount;
  const { unit, multiple, estimated } = conversion(i, target);
  const factor = (i.scaling === "fixed" ? 1 : scale) * multiple;
  return (
    (i.approximate || estimated ? "≈" : "") +
    fmt(amount * factor) +
    (max ? "–" + fmt(max * factor) : "") +
    (unit ? " " + unit : "")
  );
}
export function yieldText(r: Recipe, scale: number) {
  const { amount, max, unit } = r.yield;
  return (
    fmt(amount * scale) +
    (max ? "–" + fmt(max * scale) : "") +
    " " +
    (scale * amount > 1 && unit.endsWith("batch")
      ? unit + "es"
      : scale * amount === 1 &&
          !max &&
          /^(servings|portions|pieces|pancakes|cookies|muffins)$/i.test(unit)
        ? unit.slice(0, -1)
        : unit)
  );
}
