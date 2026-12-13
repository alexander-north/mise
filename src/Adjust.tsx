import { Fold } from "./Motion";
import { useState } from "react";
import { fmt, yieldText, type Recipe } from "./recipe";
export const batchOnly = (r: Recipe) =>
  r.yield.amount === 1 && !r.yield.max && /\bbatch$/i.test(r.yield.unit);
export function Adjust({
  r,
  scale,
  apply,
}: {
  r: Recipe;
  scale: number;
  apply: (v: number) => void;
}) {
  const choices = r.ingredients.filter(
    (i) => typeof i.amount === "number" && !i.max && i.scaling !== "fixed",
  );
  const [id, pick] = useState(choices[0]?.id ?? "");
  const ing = choices.find((i) => i.id === id);
  const base = id === "@yield" ? r.yield.amount : Number(ing?.amount ?? 1);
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
            set(
              fmt(
                (e.target.value === "@yield"
                  ? r.yield.amount
                  : Number(
                      choices.find((i) => i.id === e.target.value)?.amount ?? 1,
                    )) * scale,
              ),
            );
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
        {ing?.unit ? "(" + ing.unit + ")" : ""}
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
      <Fold>
        {valid &&
          choices
            .filter(
              (i) =>
                i.scaling === "whole" &&
                Math.abs(
                  Number(i.amount) * ratio -
                    Math.round(Number(i.amount) * ratio),
                ) > 1e-8,
            )
            .map((i) => {
              const count = Number(i.amount) * ratio;
              return (
                <div key={i.id}>
                  <p>
                    {i.name} · {fmt(count)} at this size
                  </p>
                  {[Math.floor(count), Math.ceil(count)]
                    .filter((x) => x > 0 && x / Number(i.amount) <= 100)
                    .map((n) => (
                      <button
                        type="button"
                        key={n}
                        onClick={() => {
                          pick(i.id);
                          set(String(n));
                        }}
                      >
                        {n} · {yieldText(r, n / Number(i.amount))}
                      </button>
                    ))}
                </div>
              );
            })}
      </Fold>
      <button className="primary wide" disabled={!valid}>
        Apply batch
      </button>
    </form>
  );
}
