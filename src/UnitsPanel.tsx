import { useState } from "react";
import { available, type Units } from "./units";
import type { Recipe } from "./recipe";
export function UnitsPanel({
  recipe,
  units,
  apply,
}: {
  recipe: Recipe;
  units: Units;
  apply: (u: Units) => void;
}) {
  const [next, set] = useState(units);
  const items = recipe.ingredients.filter((i) => available(i).length);
  return (
    <div className="account">
      <p>
        Change individual units for cooking and printing. Weight and volume stay
        separate. Spoons and cups keep their original convention.
      </p>
      <button className="outline" onClick={() => set({})}>
        Reset to author’s units
      </button>
      {items.map((i) => (
        <label key={i.id} className="unitrow">
          {i.name}
          <select
            value={next[i.id] ?? i.unit}
            onChange={(e) => set({ ...next, [i.id]: e.target.value })}
          >
            {available(i).map((unit) => (
              <option key={unit} value={unit}>
                {unit}
                {unit === i.unit ? " · default" : ""}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button
        className="primary wide sticky-bottom"
        onClick={() => apply(next)}
      >
        Apply units
      </button>
    </div>
  );
}
