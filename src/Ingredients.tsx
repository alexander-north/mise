import { WholeOptions } from "./Adjust";
import { Fold } from "./Motion";
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import {
  display,
  yieldText,
  type Recipe,
  type Ingredient,
  type Step,
} from "./recipe";
import { amountProblem, editText, fmt, parseAmount } from "./amounts";
import { AmountInput } from "./AmountInput";
import { equivalent, chart, available, conversion, type Units } from "./units";

export type Choices = {
  units: Units;
  scale: number;
  unit: (i: Ingredient, target: string) => void;
  marked: string[];
  busy: boolean;
};
function UnitSelect({
  i,
  prefs,
  children,
}: {
  i: Ingredient;
  prefs: Choices;
  children?: ReactNode;
}) {
  const options = available(i);
  if (!options.length)
    return children ? (
      <span
        className="original-unit"
        title="Only the original unit is available"
      >
        {children}
      </span>
    ) : (
      <small>{i.unit || "Count"}</small>
    );
  const select = (
    <select
      aria-label={"Unit for " + i.name}
      disabled={prefs.busy}
      value={conversion(i, prefs.units[i.id]).unit}
      onChange={(e) => prefs.unit(i, e.target.value)}
    >
      {options.map((u) => (
        <option key={u} value={u}>
          {u}
          {u === i.unit ? " · original" : ""}
        </option>
      ))}
    </select>
  );
  return children ? (
    <span className="unit-pill">
      {children}
      <ChevronDown size={15} />
      {select}
    </span>
  ) : (
    <label>Unit{select}</label>
  );
}
function optionsNote(i: Ingredient) {
  if (!available(i).length)
    return <small>No conversion is defined for this unit.</small>;
  const grams = equivalent(i);
  return (
    <small className="conversion-note">
      {grams ? (
        <a href={chart} target="_blank" rel="noreferrer">
          1 US cup ≈ {grams} g · King Arthur Baking
        </a>
      ) : (
        "No weight-to-volume equivalent for this ingredient."
      )}
    </small>
  );
}
function Controls({
  recipe,
  i,
  prefs,
  resize,
  close,
}: {
  recipe: Recipe;
  i: Ingredient;
  prefs: Choices;
  resize?: (v: number) => void;
  close: () => void;
}) {
  const { unit, multiple } = conversion(i, prefs.units[i.id]);
  const base = Number(i.amount) * multiple;
  const now = base * prefs.scale;
  const shown = editText(now, unit, fmt(now));
  const [value, set] = useState(shown);
  const ratio =
    value === shown ? prefs.scale : (parseAmount(value) ?? NaN) / base;
  const valid = ratio >= 0.001 && ratio <= 100;
  const scalable =
    resize && typeof i.amount === "number" && i.scaling !== "fixed";
  return (
    <div className="inline-controls">
      <div className="unit-line">
        <UnitSelect i={i} prefs={prefs} />
        <button
          className="close"
          aria-label="Close quantity controls"
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      {optionsNote(i)}
      {scalable && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) {
              resize(ratio);
              close();
            }
          }}
        >
          <label>
            Quantity {unit && "(" + unit + ")"}
            {i.max ? " · lower end" : ""}
            <AmountInput
              aria-label={"Quantity for " + i.name}
              text={value}
              set={set}
              unit={unit}
              problem={amountProblem(value, 0, Infinity)}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button className="primary" disabled={!valid}>
            Scale recipe
          </button>
        </form>
      )}
      {scalable && valid && (
        <WholeOptions
          r={recipe}
          ratio={ratio}
          onPick={(_id, _n, factor) => set(String(base * factor))}
        />
      )}
      {scalable ? (
        <small>
          {valid
            ? yieldText(recipe, ratio) +
              " · " +
              fmt(ratio * 100) +
              "% of original"
            : "Enter an amount between 0.001× and 100×."}
        </small>
      ) : resize ? (
        <small>Fixed or unmeasured quantities can’t set the batch.</small>
      ) : null}
    </div>
  );
}
export function Ingredients({
  recipe,
  prefs,
  done,
  toggle,
  hover,
  resize,
}: {
  recipe: Recipe;
  prefs: Choices;
  done: string[];
  toggle: (id: string) => void;
  hover: (id: string) => void;
  resize?: (n: number) => void;
}) {
  const [open, setOpen] = useState("");
  return (
    <div className="list">
      {recipe.ingredients.map((i) => {
        const checked = done.includes(i.id);
        const value = display(i, prefs.scale, undefined, prefs.units[i.id]);
        const editable =
          available(i).length > 0 ||
          (!!resize && typeof i.amount === "number" && i.scaling !== "fixed");
        return (
          <div key={i.id}>
            {i.group && <h3>{i.group}</h3>}
            <div
              className="ingredient"
              onMouseEnter={() => hover(i.id)}
              onMouseLeave={() => hover("")}
            >
              <button
                className="check-item"
                aria-pressed={checked}
                onClick={() => {
                  hover("");
                  toggle(i.id);
                }}
                onFocus={() => hover(i.id)}
                onBlur={() => hover("")}
              >
                <span className="box">{checked && <Check size={14} />}</span>
                <span>
                  {i.name}
                  {i.optional && " (optional)"}
                  {i.note && <small>{i.note}</small>}
                </span>
              </button>
              {editable ? (
                <button
                  className="amount"
                  aria-label={i.name + ", " + value}
                  aria-expanded={open === i.id}
                  onClick={() => setOpen(open === i.id ? "" : i.id)}
                >
                  <span key={value}>{value}</span>
                  <ChevronDown size={15} />
                </button>
              ) : (
                <b>{value}</b>
              )}
            </div>
            <Fold>
              {open === i.id && (
                <div>
                  <Controls
                    recipe={recipe}
                    key={i.id + prefs.units[i.id] + ":" + prefs.scale}
                    i={i}
                    prefs={prefs}
                    resize={resize}
                    close={() => setOpen("")}
                  />
                </div>
              )}
            </Fold>
          </div>
        );
      })}
    </div>
  );
}

// Explicit uses disambiguate similar ingredients. Only unambiguous names
// may highlight later mentions of prepared components without another use.
export function mentions(recipe: Recipe, step: Step, marked: string[]) {
  const ids = new Set(step.uses.map((u) => u.ingredient));
  const terms = new Set<string>();
  for (const i of recipe.ingredients.filter((i) => marked.includes(i.id))) {
    const words = i.name
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    const aliases = [
      i.name,
      ...(words.length > 1 ? [words.slice(-2).join(" "), words.at(-1)!] : []),
      ...(words.includes(i.id) ? [i.id] : []),
    ];
    for (const word of aliases) {
      if (word.length < 2) continue;
      const owners = recipe.ingredients.filter((other) =>
        other.name.toLowerCase().includes(word.toLowerCase()),
      );
      if (
        owners.length === 1 ||
        (ids.has(i.id) &&
          owners.filter((other) => ids.has(other.id)).length === 1)
      )
        terms.add(word.toLowerCase());
    }
  }
  const keys = [...terms]
    .sort((a, b) => b.length - a.length)
    .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return keys.length
    ? new RegExp(
        "(?<![\\p{L}\\p{N}])(" + keys.join("|") + ")(?![\\p{L}\\p{N}])",
        "giu",
      )
    : null;
}

export function Instructions({
  r,
  s,
  prefs,
  cooking = false,
  title = false,
}: {
  r: Recipe;
  s: Step;
  prefs: Choices;
  cooking?: boolean;
  title?: boolean;
}) {
  const names = mentions(r, s, prefs.marked);
  const shown = (text: string) =>
    names
      ? text.split(names).map((t, j) => (j % 2 ? <mark key={j}>{t}</mark> : t))
      : text;
  if (title) return <>{shown(s.title)}</>;
  function amount(u: Step["uses"][number]) {
    const i = r.ingredients.find((i) => i.id === u.ingredient)!;
    const value = (
      <strong key={prefs.units[i.id] ?? i.unit}>
        {display(i, prefs.scale, u, prefs.units[i.id])}
      </strong>
    );
    const control =
      cooking && typeof u.amount === "number" ? (
        <UnitSelect i={i} prefs={prefs}>
          {value}
        </UnitSelect>
      ) : (
        value
      );
    return prefs.marked.includes(i.id) ? <mark>{control}</mark> : control;
  }
  return (
    <p>
      {s.uses
        .filter((u) => !s.text.includes("{" + u.ingredient + "}"))
        .map((u) => (
          <span className="separate" key={u.ingredient}>
            {amount(u)}{" "}
            {shown(r.ingredients.find((i) => i.id === u.ingredient)!.name)}
          </span>
        ))}
      {s.text.split(/(\{[a-z0-9_-]+\})/).map((part, k) => {
        const u = s.uses.find((u) => "{" + u.ingredient + "}" === part);
        return <span key={k}>{u ? amount(u) : shown(part)}</span>;
      })}
    </p>
  );
}
