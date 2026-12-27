import { z } from "zod";
import { display, yieldText, type Recipe } from "../src/recipe.ts";
import { readRecipe } from "../src/import.ts";

export const batchOptions = {
  multiplier: z.number().min(0.001).max(100).optional(),
  targetYield: z
    .number()
    .positive()
    .optional()
    .describe(
      "Desired quantity in the recipe's yield unit. Uses the lower end of a range.",
    ),
  onHand: z
    .strictObject({
      ingredient: z.string().max(40),
      amount: z.number().positive(),
      unit: z.string().max(32),
    })
    .optional()
    .describe("Use a measured ingredient ID and its exact source unit."),
};

export function prepareBatch(
  recipe: Recipe,
  options: z.infer<z.ZodObject<typeof batchOptions>>,
) {
  const { multiplier, targetYield, onHand } = options;
  if (
    [multiplier, targetYield, onHand].filter((v) => v !== undefined).length > 1
  )
    return { error: "Choose only one of multiplier, targetYield or onHand." };
  let factor = targetYield
    ? targetYield / recipe.yield.amount
    : (multiplier ?? 1);
  if (onHand) {
    const ingredient = recipe.ingredients.find(
      (i) => i.id === onHand.ingredient,
    );
    if (
      !ingredient ||
      typeof ingredient.amount !== "number" ||
      ingredient.max ||
      ingredient.scaling === "fixed" ||
      ingredient.unit !== onHand.unit
    )
      return {
        error:
          "Choose a scalable ingredient with one numeric amount and use its source unit.",
      };
    factor = onHand.amount / ingredient.amount;
  }
  if (!(factor >= 0.001 && factor <= 100))
    return { error: "Choose between 0.001× and 100×." };

  // Scale source quantities, never rounded labels. Step allocations follow their ingredient.
  const scaled = structuredClone(recipe);
  const fixed = new Set(
    scaled.ingredients.filter((i) => i.scaling === "fixed").map((i) => i.id),
  );
  function resize(item: { amount: string | number; max?: number }) {
    if (typeof item.amount === "number") item.amount *= factor;
    if (item.max !== undefined) item.max *= factor;
  }
  resize(scaled.yield);
  for (const ingredient of scaled.ingredients)
    if (!fixed.has(ingredient.id)) resize(ingredient);
  for (const step of scaled.steps)
    for (const use of step.uses) if (!fixed.has(use.ingredient)) resize(use);
  const parsed = readRecipe(JSON.stringify(scaled));
  if (!parsed.ok) return { error: parsed.errors.join(" ") };
  const { warnings } = parsed;
  if (factor !== 1)
    warnings.push(
      "Check quantities written directly in instructions. Times and temperatures stay unchanged.",
    );
  for (const i of scaled.ingredients) {
    if (
      i.scaling === "whole" &&
      typeof i.amount === "number" &&
      Math.abs(i.amount - Math.round(i.amount)) > 1e-8
    )
      warnings.push(
        i.name +
          " is a fractional whole item. Adjust the batch before rounding.",
      );
  }
  return { recipe: parsed.recipe, multiplier: factor, warnings };
}

export function cardData(recipe: Recipe) {
  const index = new Map(recipe.ingredients.map((i) => [i.id, i]));
  return {
    yield: yieldText(recipe, 1),
    amounts: recipe.ingredients.map((i) => display(i, 1)),
    directions: recipe.steps.map((step) => {
      const labels = new Map(
        step.uses.map((u) => [
          u.ingredient,
          display(index.get(u.ingredient)!, 1, u),
        ]),
      );
      const extra = step.uses
        .filter((u) => !step.text.includes("{" + u.ingredient + "}"))
        .map(
          (u) => labels.get(u.ingredient) + " " + index.get(u.ingredient)!.name,
        );
      return [
        ...extra,
        step.text.replace(/\{([a-z0-9_-]+)\}/g, (_, key) => labels.get(key)!),
      ].join(" · ");
    }),
  };
}
