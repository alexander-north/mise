import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readRecipe } from "../src/import.ts";
import { display } from "../src/recipe.ts";
const sample = readFileSync("src/example.json", "utf8").replaceAll(
  "\r\n",
  "\n",
);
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
import {
  originalId,
  publicLink,
  pathId,
  recipePath,
  shortId,
} from "../src/paths.ts";
test("Short recipe URLs strip unsafe characters and survive renames", () => {
  const id = shortId();
  assert.match(id, /^[a-z0-9]{9}$/);
  const first = recipePath("r", id, "Crème brûlée & 1/2 cup <test>? #...");
  assert.equal(first, "/r/" + id + "-creme-brulee-1-2-cup-test");
  for (const title of ["../../", "蒸蛋", "é", "x".repeat(160), "Renamed"]) {
    const path = recipePath("r", id, title);
    assert.match(path, /^\/r\/[a-z0-9]{9}-[a-z0-9-]{1,70}$/);
    assert.equal(pathId(path.split("/")[2]), id);
  }
  for (const key of [id, "junemiso1", "junepear2", "nicobean3", "mise004"]) {
    const link = publicLink(key);
    assert.match(link, /^\/r\/[a-z0-9]{8,9}$/);
    for (const suffix of ["", "-old-title", "-new-title"])
      assert.equal(originalId(pathId(link.slice(3) + suffix)!), key);
  }
  assert.equal(pathId("bad-id"), undefined);
  assert.equal(
    pathId("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"),
    "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  );
});
test("Source URLs are optional web links without embedded credentials", () => {
  const read = (url: string) =>
    readRecipe(JSON.stringify({ ...JSON.parse(sample), sourceUrl: url })).ok;
  assert.ok(read("https://example.org/recipes?a=1"));
  for (const url of [
    "javascript:alert(1)",
    "file:///tmp/a",
    "https://name:password@example.org",
    "//example.org",
    "https://bad address/",
  ])
    assert.equal(read(url), false);
});
import { available, preset } from "../src/units.ts";
test("author defaults, explicit overrides and preparation-specific equivalences", () => {
  const i = {
    id: "flour",
    amount: 120,
    unit: "g",
    name: "All-purpose flour",
    scaling: "linear",
    displayUnit: "US cup",
  } as const;
  assert.equal(display(i, 1), "≈1 US cup");
  assert.equal(display(i, 2, { ingredient: i.id, amount: 60 }), "≈1 US cup");
  assert.equal(display(i, 2, undefined, "g"), "240 g");
  assert.equal(
    display({ ...i, unit: "US cup", amount: 1 }, 1, undefined, "g"),
    "≈120 g",
  );
  assert.equal(display({ ...i, note: "packed" }, 1), "120 g");
  assert.deepEqual(available({ ...i, unit: "cup" }), []);
  assert.equal(preset([i], "metric").flour, "mL");
  assert.equal(
    display({ ...i, name: "Granulated white sugar", amount: 198 }, 1),
    "≈1 US cup",
  );
  const r = JSON.parse(sample);
  r.ingredients[0].displayUnit = "invalid";
  assert.equal(readRecipe(JSON.stringify(r)).ok, false);
});
