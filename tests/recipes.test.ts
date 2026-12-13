import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readRecipe } from "../src/import.ts";
import { display } from "../src/recipe.ts";
const sample = readFileSync("src/example.json", "utf8");
const pad = readFileSync("src/pad-thai.json", "utf8");
test("Validate the published demo, including ranged water and four oil allocations", () => {
  const r = readRecipe(pad);
  assert.ok(r.ok);
  assert.deepEqual(r.warnings, []);
  const oil = r.recipe.ingredients.find((i) => i.id === "oil")!;
  assert.equal(display(oil, 2), "96 mL");
  assert.deepEqual(
    r.recipe.steps.flatMap((s) =>
      s.uses
        .filter((u) => u.ingredient === "oil")
        .map((u) => display(oil, 2, u)),
    ),
    ["20 mL", "20 mL", "28 mL", "28 mL"],
  );
  assert.equal(display(oil, 115 / 220), "25.09 mL");
});
test("split example has no discrepancies", () => {
  const result = readRecipe(sample);
  assert.ok(result.ok);
  assert.deepEqual(result.warnings, []);
  const bad = readRecipe(sample.replace('"amount": 20', '"amount": 25'));
  assert.ok(!bad.ok);
  assert.match(bad.errors[0], /step 1 .*step 2 .*5 mL excess/);
});
test("reject malformed, oversized and ambiguous data", () => {
  for (const s of [
    sample.replace(
      '"oil",\n          "amount": 20',
      '"missing",\n          "amount": 20',
    ),
    sample.replace('"oil"', '"missing"'),
    sample.replace("{", '{"owner":"other",'),
    sample.replace("{", '{"title":"conflict",'),
    sample.replace("{", '{"tit\\u006ce":"duplicate",'),
    sample.replace("400", "1e309"),
    sample.replace("400", "-1"),
    "[".repeat(13) + "]".repeat(13),
    " ".repeat(131073),
    sample.replace("Crisp", "🍳".repeat(34000)),
  ]) {
    assert.equal(readRecipe(s).ok, false);
  }
});
test("weight, volume, fixed and unknown measurements", () => {
  const item = {
    id: "sugar",
    name: "Sugar",
    amount: 100,
    unit: "g",
    scaling: "linear",
  } as const;
  assert.equal(display(item, 1, undefined, "oz"), "3.53 oz");
  assert.equal(display(item, 1, undefined, "US fl oz"), "100 g");
  assert.equal(
    display({ ...item, amount: 30, unit: "mL" }, 2, undefined, "US fl oz"),
    "2.03 US fl oz",
  );
  assert.equal(display({ ...item, scaling: "fixed" }, 2), "100 g");
  assert.equal(display({ ...item, amount: "unknown" }, 2), "amount unknown");
});
