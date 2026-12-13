import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { readRecipe } from "./import";
import type { Recipe, Ingredient, Step } from "./recipe";

function Row({
  start,
  children,
}: {
  start: boolean;
  children: React.ReactNode;
}) {
  const [initial] = useState(start);
  return <details open={initial}>{children}</details>;
}
type Use = Step["uses"][number];
function blankIngredient(id: string): Ingredient {
  return { id, name: "", amount: "unknown", unit: "", scaling: "linear" };
}
function blankStep(): Step {
  return { title: "", text: "", uses: [] };
}
function empty(): Recipe {
  return {
    schemaVersion: 1,
    title: "",
    yield: { amount: 1, unit: "batch" },
    ingredients: [blankIngredient("i1")],
    steps: [blankStep()],
  };
}
function asAmount<T extends Use["amount"]>(text: string): T {
  return (
    text.trim() !== "" && Number.isFinite(+text) ? +text : text.trim()
  ) as T;
}
function AmountField({
  value,
  set,
  label,
}: {
  value: Use["amount"];
  set: (a: Use["amount"]) => void;
  label: string;
}) {
  return (
    <label>
      {label}
      <input
        defaultValue={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(asAmount(e.target.value))}
        list="amounts"
        required
      />
    </label>
  );
}
export function Editor({
  source,
  apply,
}: {
  source?: Recipe;
  apply: (r: Recipe, w: string[]) => void;
}) {
  const [recipe, set] = useState(() => structuredClone(source ?? empty()));
  const [errors, report] = useState<string[]>([]);
  const [next, increment] = useState(2);
  const [keys, updateKeys] = useState(() =>
    recipe.steps.map(() => crypto.randomUUID()),
  );
  function change(fn: (r: Recipe) => void) {
    const copy = structuredClone(recipe);
    fn(copy);
    set(copy);
  }
  function submit() {
    const result = readRecipe(JSON.stringify(recipe));
    if (result.ok) apply(result.recipe, result.warnings);
    else report(result.errors);
  }
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <datalist id="amounts">
        {["unknown", "to taste", "as needed", "some", "remaining"].map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <label>
        Recipe title
        <input
          value={recipe.title}
          required
          onChange={(e) => set({ ...recipe, title: e.target.value })}
        />
      </label>
      <label>
        Source URL (optional)
        <input
          type="url"
          placeholder="https://…"
          maxLength={2048}
          value={recipe.sourceUrl ?? ""}
          onChange={(e) =>
            set({ ...recipe, sourceUrl: e.target.value || undefined })
          }
        />
      </label>
      <label>
        Description
        <textarea
          value={recipe.description ?? ""}
          onChange={(e) => set({ ...recipe, description: e.target.value })}
        />
      </label>
      <div className="pair">
        <label>
          Yield
          <input
            type="number"
            step="any"
            required
            defaultValue={recipe.yield.amount}
            onChange={(e) =>
              change((r) => (r.yield.amount = Number(e.target.value)))
            }
          />
        </label>
        {recipe.yield.max && (
          <label>
            Up to
            <input
              type="number"
              step="any"
              defaultValue={recipe.yield.max}
              onChange={(e) =>
                change(
                  (r) => (r.yield.max = Number(e.target.value) || undefined),
                )
              }
            />
          </label>
        )}
        <label>
          Unit
          <input
            required
            value={recipe.yield.unit}
            onChange={(e) => change((r) => (r.yield.unit = e.target.value))}
          />
        </label>
      </div>
      <h3>Ingredients</h3>
      <p className="fine">
        Use decimal amounts, “unknown”, “to taste” or “as needed”. Leave the
        unit blank for a count.
      </p>
      {recipe.ingredients.map((i, n) => {
        function patch(fields: Partial<Ingredient>) {
          change((r) => Object.assign(r.ingredients[n], fields));
        }
        return (
          <Row key={i.id} start={!i.name}>
            <summary>
              {i.name || "New ingredient"} · {i.amount} {i.unit}
            </summary>
            <label>
              Ingredient name
              <input
                required
                value={i.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <div className="pair">
              <AmountField
                label="Amount"
                value={i.amount}
                set={(v) => patch({ amount: v as Ingredient["amount"] })}
              />
              <label>
                Up to
                <input
                  type="number"
                  step="any"
                  defaultValue={i.max}
                  onChange={(e) =>
                    patch({ max: Number(e.target.value) || undefined })
                  }
                />
              </label>
              <label>
                Unit
                <input
                  value={i.unit}
                  onChange={(e) => patch({ unit: e.target.value })}
                />
              </label>
            </div>
            <label>
              Preparation note
              <input
                value={i.note ?? ""}
                onChange={(e) => patch({ note: e.target.value || undefined })}
              />
            </label>
            <label>
              Scaling
              <select
                value={i.scaling}
                onChange={(e) =>
                  patch({ scaling: e.target.value as Ingredient["scaling"] })
                }
              >
                <option value="linear">Proportional</option>
                <option value="whole">Whole items</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </label>
            <button
              type="button"
              disabled={recipe.steps.some((s) =>
                s.uses.some((u) => u.ingredient === i.id),
              )}
              onClick={() => change((r) => r.ingredients.splice(n, 1))}
            >
              <Trash2 />
              Remove ingredient
            </button>
          </Row>
        );
      })}
      <button
        type="button"
        onClick={() => {
          let n = next;
          while (recipe.ingredients.some((i) => i.id === "i" + n)) n++;
          change((r) => r.ingredients.push(blankIngredient("i" + n)));
          increment(n + 1);
        }}
      >
        <Plus />
        Add ingredient
      </button>
      <h3>Method</h3>
      <p className="fine">
        Add an ingredient to a step, then position its quantity token in your
        instructions. Amounts without a token appear above the step.
      </p>
      {recipe.steps.map((s, n) => {
        function patch(fields: Partial<Step>) {
          change((r) => Object.assign(r.steps[n], fields));
        }
        function use(k: number, fields: Partial<Use>) {
          change((r) => Object.assign(r.steps[n].uses[k], fields));
        }
        return (
          <Row key={keys[n]} start={!s.title}>
            <summary>
              {n + 1}. {s.title || "New step"}
            </summary>
            <label>
              Step title
              <input
                required
                value={s.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <label>
              Instructions
              <textarea
                required
                value={s.text}
                onChange={(e) => patch({ text: e.target.value })}
              />
            </label>
            {s.uses.map((u, k) => {
              const i = recipe.ingredients.find((i) => i.id === u.ingredient)!;
              return (
                <div key={u.ingredient} className="pair">
                  <AmountField
                    label={i.name + " · {" + i.id + "} " + i.unit}
                    value={u.amount}
                    set={(v) => use(k, { amount: v })}
                  />
                  {u.max !== undefined && (
                    <label>
                      Up to
                      <input
                        type="number"
                        step="any"
                        defaultValue={u.max}
                        onChange={(e) =>
                          use(k, { max: Number(e.target.value) || undefined })
                        }
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    aria-label={"Remove " + i.name + " from step"}
                    onClick={() =>
                      patch({
                        uses: s.uses.filter((_, j) => j !== k),
                        text: s.text.replaceAll("{" + i.id + "}", ""),
                      })
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              );
            })}
            <select
              aria-label="Add ingredient to step"
              value=""
              onChange={(e) => {
                const i = recipe.ingredients.find(
                  (i) => i.id === e.target.value,
                );
                if (i)
                  patch({
                    uses: [
                      ...s.uses,
                      { ingredient: i.id, amount: i.amount, max: i.max },
                    ],
                  });
              }}
            >
              <option value="">Add ingredient to step…</option>
              {recipe.ingredients
                .filter((i) => !s.uses.some((u) => u.ingredient === i.id))
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
            </select>
            <button
              type="button"
              onClick={() => {
                change((r) => r.steps.splice(n, 1));
                updateKeys(keys.filter((_, j) => j !== n));
              }}
            >
              <Trash2 />
              Remove step
            </button>
          </Row>
        );
      })}
      <button
        type="button"
        onClick={() => {
          change((r) => r.steps.push(blankStep()));
          updateKeys([...keys, crypto.randomUUID()]);
        }}
      >
        <Plus />
        Add step
      </button>
      {errors.length > 0 && (
        <div role="alert" className="error">
          {errors.map((e, i) => (
            <p key={i}>{e}</p>
          ))}
        </div>
      )}
      <button className="primary wide">Preview changes</button>
    </form>
  );
}
