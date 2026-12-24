import { Fold } from "./Motion";
import { conversion, type Units } from "./units";
import { useState } from "react";
import { fmt, yieldText, type Recipe } from "./recipe";
export const batchOnly = (r: Recipe) =>
  r.yield.amount === 1 && !r.yield.max && /\bbatch$/i.test(r.yield.unit);
export function WholeOptions({
  r,
  ratio,
  onPick,
}: {
  r: Recipe;
  ratio: number;
  onPick: (id: string, count: number, factor: number) => void;
}) {
  return (
    <Fold>
      {r.ingredients.map((i) => {
        if (typeof i.amount !== "number" || i.max || i.scaling !== "whole")
          return null;
        const base = i.amount;
        const count = base * ratio;
        if (Math.abs(count - Math.round(count)) <= 1e-8) return null;
        return (
          <div className="whole-options" key={i.id}>
            <p>
              {i.name} · {fmt(count)} at this size
            </p>
            {[Math.floor(count), Math.ceil(count)]
              .filter((n) => n / base >= 0.001 && n / base <= 100)
              .map((n) => (
                <button
                  type="button"
                  key={n}
                  onClick={() => onPick(i.id, n, n / base)}
                >
                  {n} · {yieldText(r, n / base)}
                </button>
              ))}
          </div>
        );
      })}
    </Fold>
  );
}
export function Adjust({
  units,
  r,
  scale,
  apply,
}: {
  units: Units;
  r: Recipe;
  scale: number;
  apply: (v: number) => void;
}) {
  const choices = r.ingredients.filter(
    (i) => typeof i.amount === "number" && !i.max && i.scaling !== "fixed",
  );
  const [id, pick] = useState(choices[0]?.id ?? "");
  const ing = choices.find((i) => i.id === id);
  function amountOf(key: string) {
    const i = choices.find((i) => i.id === key);
    return key === "@yield"
      ? r.yield.amount
      : i
        ? Number(i.amount) * conversion(i, units[i.id]).multiple
        : 1;
  }
  const base = amountOf(id);
  const unit = ing ? conversion(ing, units[ing.id]).unit : "";
  const [value, set] = useState(fmt(base * scale));
  const ratio = value === fmt(base * scale) ? scale : Number(value) / base;
  const valid = ratio >= 0.001 && ratio <= 100;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) apply(ratio);
      }}
    >
      <label>
        Scale by
        <select
          value={id}
          onChange={(e) => {
            pick(e.target.value);
            set(fmt(amountOf(e.target.value) * scale));
          }}
        >
          <option value="">Batch multiplier</option>
          {!batchOnly(r) && (
            <option value="@yield">Yield ({r.yield.unit})</option>
          )}
          {choices.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {id === "@yield"
          ? "Desired yield"
          : ing
            ? "Amount on hand"
            : "Multiplier"}{" "}
        {unit ? "(" + unit + ")" : ""}
        <input
          required
          type="number"
          step="any"
          inputMode="decimal"
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <p role="status">
        {valid
          ? "Makes " +
            yieldText(r, ratio) +
            " · " +
            fmt(ratio * 100) +
            "% of original"
          : "Choose between 0.001× and 100×."}
      </p>
      {valid && (
        <WholeOptions
          r={r}
          ratio={ratio}
          onPick={(id, n) => {
            const i = choices.find((i) => i.id === id)!;
            pick(id);
            set(String(n * conversion(i, units[id]).multiple));
          }}
        />
      )}
      <button className="primary wide" disabled={!valid}>
        Apply batch
      </button>
    </form>
  );
}
