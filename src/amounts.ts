// One reading of amounts for every field, and one way of writing them.
const glyphs: Record<string, [number, number]> = {
  "⅛": [1, 8],
  "¼": [1, 4],
  "⅓": [1, 3],
  "⅜": [3, 8],
  "½": [1, 2],
  "⅝": [5, 8],
  "⅔": [2, 3],
  "¾": [3, 4],
  "⅞": [7, 8],
};
const glyph = new RegExp("[" + Object.keys(glyphs).join("") + "]", "g");
// Weights and metric volumes read better on a scale or jug as decimals.
const fractional =
  /^(|(US )?(cup|tsp|tbsp)|teaspoon|tablespoon|pinch|dash|splash|clove|can|jar|pack|bunch|sprig|slice|piece|stick|head|sheet|handful)$/;

export const usesFractions = (unit: string) => fractional.test(unit);
export const fmt = (n: number) =>
  n !== 0 && Math.abs(n) < 0.01
    ? Number(n.toPrecision(3)).toString()
    : String(Number(n.toFixed(2)));

export function parseAmount(text: string): number | undefined {
  const plain = text
    .replace(glyph, (g) => " " + glyphs[g].join("/") + " ")
    .replace("⁄", "/")
    .trim();
  const mixed = plain.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  let n: number;
  if (mixed) n = Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]);
  // A comma is a decimal mark unless it could be separating thousands.
  else if (/^(\d+\.?\d*|\.\d+|0,\d+|\d+,(\d{1,2}|\d{4,}))$/.test(plain))
    n = Number(plain.replace(",", "."));
  else return;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function amountProblem(text: string, min = 0.000001, max = 1000000) {
  if (!text.trim()) return "";
  const n = parseAmount(text);
  if (n === undefined) return "Enter a number such as 2, 0.5 or 1 1/2.";
  if (n < min) return "Enter at least " + editText(min) + ".";
  return n > max ? "Enter " + max + " or less." : "";
}

function nearest(n: number) {
  const whole = Math.floor(n);
  let best: [string, number] = ["", Infinity];
  for (const [g, [top, bottom]] of Object.entries(glyphs)) {
    const gap = Math.abs(n - whole - top / bottom);
    if (gap < best[1]) best = [g, gap];
  }
  return { whole, glyph: best[0], gap: best[1] };
}

// Close enough for ⅓ to stand for 0.33, never for 0.35 or 0.3.
export function formatAmount(n: number, unit: string) {
  const { whole, glyph, gap } = nearest(n);
  return usesFractions(unit) && gap <= Math.min(0.0035, n * 0.011)
    ? (whole || "") + glyph
    : fmt(n);
}

// Editable text must always read back as the number it came from.
export function editText(n: number, unit = "", plain = String(n)) {
  const { whole, glyph } = nearest(n);
  const fraction = (whole ? whole + " " : "") + glyphs[glyph].join("/");
  return (usesFractions(unit) || plain.length > 8) &&
    parseAmount(fraction) === n
    ? fraction
    : plain;
}

// Subtracting shares leaves float dust. Return 2/3 rather than 0.6666666666666667.
export function tidy(n: number) {
  const { whole, glyph, gap } = nearest(n);
  if (gap > 1e-9) return Number(n.toPrecision(12));
  const [top, bottom] = glyphs[glyph];
  return whole + top / bottom;
}
