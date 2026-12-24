import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  amountProblem,
  editText,
  formatAmount,
  parseAmount,
  tidy,
} from "../src/amounts.ts";
import {
  moveIngredient,
  nextUse,
  removeIngredient,
  splitNote,
} from "../src/arrange.ts";
import { readRecipe, unfence } from "../src/import.ts";
import { display, type Ingredient, type Step } from "../src/recipe.ts";
import { preset } from "../src/units.ts";

const item = (fields: Partial<Ingredient> = {}): Ingredient => ({
  id: "x",
  name: "Milk",
  amount: 1,
  unit: "US cup",
  scaling: "linear",
  ...fields,
});

test("amounts read fractions and reject anything uncertain", () => {
  for (const [text, n] of [
    ["1/2", 0.5],
    [" 1 1/2 ", 1.5],
    ["½", 0.5],
    ["1½", 1.5],
    ["1 ⅔", 1 + 2 / 3],
    ["1⁄3", 1 / 3],
    ["5/16", 0.3125],
    ["2", 2],
    ["2.", 2],
    [".5", 0.5],
    ["1,5", 1.5],
    ["0,125", 0.125],
  ] as const)
    assert.equal(parseAmount(text), n, text);
  for (const text of [
    "",
    "0",
    "-1",
    "1/0",
    "1/",
    "1/2/3",
    "1.5 1/2",
    "1.5½",
    "½½",
    "1-2",
    "1,000",
    "1.000,5",
    "1e3",
    "0x10",
    "2 cups",
    "Infinity",
  ])
    assert.equal(parseAmount(text), undefined, text);
  assert.equal(amountProblem(""), "");
  assert.equal(amountProblem("1/2"), "");
  assert.match(amountProblem("half"), /such as/);
  assert.match(amountProblem("1", 2), /at least 2/);
  assert.match(amountProblem("1000001"), /or less/);
});
test("displayed fractions stay close and edited text stays exact", () => {
  assert.equal(formatAmount(1 / 3, "US cup"), "⅓");
  assert.equal(formatAmount(0.33, "US cup"), "⅓");
  assert.equal(formatAmount(2.5, ""), "2½");
  for (const n of [0.3, 0.35, 0.66, 0.13, 0.06, 0.49, 2, 1.1])
    assert.equal(formatAmount(n, "cup"), String(n));
  for (const unit of ["g", "kg", "mL", "L", "oz", "US fl oz", "ml"])
    assert.equal(formatAmount(0.5, unit), "0.5");
  assert.equal(editText(0.5, "cup"), "1/2");
  assert.equal(editText(1 + 1 / 3, "cup"), "1 1/3");
  assert.equal(editText(0.33, "cup"), "0.33");
  assert.equal(editText(0.5, "g"), "0.5");
  for (let n = 1; n < 4000; n++)
    for (const value of [n / 8, n / 3, n / 7, n / 100])
      for (const unit of ["cup", "g"])
        assert.equal(parseAmount(editText(value, unit)), value);
  assert.equal(tidy(1 - 1 / 3), 2 / 3);
  assert.equal(tidy(0.3 - 0.1), 0.2);
  assert.equal(display(item(), 1.5), "1½ US cup");
});
test("unit presets suit the amount and leave matching units alone", () => {
  const unit = (
    fields: Partial<Ingredient>,
    system: "metric" | "customary",
    scale?: number,
  ) => preset([item(fields)], system, scale).x;
  const mL = (amount: number, scale?: number) =>
    unit({ amount, unit: "mL" }, "customary", scale);
  assert.equal(mL(8), "US tsp");
  assert.equal(mL(48), "US tbsp");
  assert.equal(mL(240), "US cup");
  assert.equal(mL(8, 4), "US tbsp");
  assert.equal(
    unit({ amount: 8, unit: "mL", scaling: "fixed" }, "customary", 40),
    "US tsp",
  );
  assert.equal(unit({ amount: 220, unit: "g" }, "customary"), "oz");
  assert.equal(unit({ amount: 2, unit: "kg" }, "customary"), "lb");
  assert.equal(unit({ amount: 0.1, unit: "US tsp" }, "customary"), "US tsp");
  assert.equal(unit({ amount: 5, unit: "US fl oz" }, "customary"), "US fl oz");
  assert.equal(unit({ amount: 2, unit: "kg" }, "metric"), "kg");
  assert.equal(unit({ amount: 3, unit: "lb" }, "metric"), "kg");
  assert.equal(unit({ amount: 1, unit: "US tsp" }, "metric"), "mL");
  assert.equal(unit({ amount: 1, unit: "clove" }, "metric"), undefined);
});
test("moving and removing ingredients keeps section headings in place", () => {
  const list = [
    item({ id: "a" }),
    item({ id: "b", group: "Sauce" }),
    item({ id: "c" }),
    item({ id: "d", group: "Topping" }),
  ];
  const shape = (l: Ingredient[]) =>
    l.map((i) => i.id + (i.group ? ":" + i.group : "")).join(" ");
  assert.equal(shape(moveIngredient(list, 2, -1)), "a c:Sauce b d:Topping");
  // Crossing a heading changes section before it changes position.
  assert.equal(shape(moveIngredient(list, 1, -1)), "a b c:Sauce d:Topping");
  assert.equal(moveIngredient(list, 0, -1), list);
  assert.equal(shape(removeIngredient(list, 1)), "a c:Sauce d:Topping");
  assert.equal(shape(removeIngredient(list, 2)), "a b:Sauce d:Topping");
  assert.equal(shape(list), "a b:Sauce c d:Topping");
});
test("a later step starts with what is left", () => {
  const oil = item({ amount: 3, unit: "" });
  const step = (amount?: Step["uses"][number]["amount"]): Step => ({
    title: "Cook",
    text: "Cook.",
    uses: amount === undefined ? [] : [{ ingredient: "x", amount }],
  });
  assert.equal(nextUse(oil, [step()]).amount, 3);
  assert.equal(nextUse(oil, [step(1), step()]).amount, 2);
  assert.equal(nextUse(oil, [step(3), step()]).amount, 0);
  assert.equal(nextUse(oil, [step("some"), step()]).amount, "some");
  assert.equal(
    nextUse(item({ amount: 1 }), [step(1 / 3), step()]).amount,
    2 / 3,
  );
  assert.equal(nextUse(item({ amount: "to taste" }), []).amount, "to taste");
  const none = [step(3), step(0)];
  assert.match(splitNote(oil, none, none[1]), /already used/);
  const over = [step(3), step(1)];
  assert.equal(splitNote(oil, over, over[1]), "Steps use 4 of 3.");
});
test("one outer code fence is ignored and form errors avoid ids", () => {
  const sample = readFileSync("src/example.json", "utf8");
  assert.ok(readRecipe(unfence("```json\n" + sample + "\n```\n")).ok);
  assert.equal(unfence(sample), sample);
  assert.equal(
    readRecipe(unfence("Here:\n```\n" + sample + "\n```")).ok,
    false,
  );
  const r = JSON.parse(sample);
  r.steps[0].uses[0].amount = 9999;
  r.steps[0].title = " ";
  const read = () => readRecipe(JSON.stringify(r), false);
  let result = read();
  assert.ok(!result.ok);
  assert.deepEqual(result.errors, ["Step 1 title · Fill this in."]);
  r.steps[0].title = "Cook";
  result = read();
  assert.ok(!result.ok);
  assert.doesNotMatch(result.errors[0], /\([a-z]+\) ·/);
});
