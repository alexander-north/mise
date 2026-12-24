import { available, equivalent, chart } from "./units";
import { Fold, AutoHeight } from "./Motion";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { readRecipe } from "./import";
import { display, type Recipe, type Ingredient, type Step } from "./recipe";
import { recipePath } from "./paths";
import { AmountInput } from "./AmountInput";
import { amountProblem, editText, parseAmount } from "./amounts";
import {
  moveIngredient,
  nextUse,
  removeIngredient,
  splitNote,
} from "./arrange";
import { Conflict, Problem } from "./Problem";
import { useTitle } from "./title";
import {
  useOlderWork,
  useRecovery,
  clearRecovery,
  forgetPreview,
  type Recovery,
} from "./recovery";
import { conflicted, saveDraft, type Draft, type Session } from "./notebook";

type Use = Step["uses"][number];
type Quantity = Pick<Use, "amount" | "max">;
const measures = [
  "g",
  "kg",
  "oz",
  "lb",
  "mL",
  "L",
  "tsp",
  "tbsp",
  "cup",
  "US cup",
  "US tsp",
  "US tbsp",
  "US fl oz",
  "pinch",
  "dash",
  "splash",
  "clove",
  "can",
  "jar",
  "pack",
  "bunch",
  "sprig",
  "slice",
  "piece",
  "stick",
  "head",
  "sheet",
  "handful",
];
const yields = [
  "batch",
  "servings",
  "portions",
  "pieces",
  "pancakes",
  "loaves",
  "cookies",
  "muffins",
  ...measures,
];
const scaling = {
  linear: [
    "Proportional",
    "Double the batch and 100 g of flour becomes 200 g.",
  ],
  whole: [
    "Whole items",
    "Scales proportionally. Adjust suggests batch sizes that use whole items, like eggs.",
  ],
  fixed: [
    "Fixed amount",
    "Stays the same at any batch size, like oil for greasing one pan.",
  ],
};
function blankIngredient(id: string): Ingredient {
  return { id, name: "", amount: 0, unit: "", scaling: "linear" };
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
function UnitField({
  unit,
  set,
  yieldUnit = false,
}: {
  unit: string;
  set: (unit: string) => void;
  yieldUnit?: boolean;
}) {
  const options = yieldUnit ? yields : ["", ...measures];
  return (
    <label>
      {yieldUnit ? "Yield unit" : "Unit"}
      <select value={unit} onChange={(e) => set(e.target.value)}>
        {!options.includes(unit) && <option>{unit}</option>}
        {options.map((v) => (
          <option value={v} key={v}>
            {v || "Count"}
          </option>
        ))}
      </select>
    </label>
  );
}
function NumberField({
  value,
  label,
  set,
  unit,
  minimum = 0.000001,
}: {
  minimum?: number;
  value: number;
  label: string;
  unit?: string;
  set: (v: number) => void;
}) {
  const plain = value ? editText(value, unit) : "";
  const [raw, write] = useState(plain);
  // Unreadable text is stored as 0, which can never be saved.
  const text = (parseAmount(raw) ?? 0) === value ? raw : plain;
  return (
    <label>
      {label}
      <AmountInput
        aria-label={label}
        text={text}
        unit={unit}
        problem={amountProblem(text, Math.max(minimum, 0.000001))}
        set={(text) => {
          write(text);
          set(parseAmount(text) ?? 0);
        }}
      />
    </label>
  );
}
function AmountFields({
  value,
  set,
  step = false,
  canFinish = false,
  unit,
  setUnit,
}: {
  value: Quantity;
  set: (q: Quantity) => void;
  step?: boolean;
  canFinish?: boolean;
  unit: string;
  setUnit?: (v: string) => void;
}) {
  const { amount, max } = value;
  const measured = typeof amount === "number";
  const range = max !== undefined;
  const suffix = step && unit ? " (" + unit + ")" : "";
  return (
    <AutoHeight>
      <div className="field-grid">
        <label>
          {step ? "Step quantity" : "Quantity"}
          <select
            value={measured ? (range ? "range" : "exact") : amount}
            onChange={(e) => {
              const kind = e.target.value;
              const amount =
                kind === "exact" || kind === "range"
                  ? measured
                    ? value.amount
                    : 0
                  : (kind as Exclude<Use["amount"], number>);
              set({ amount, max: kind === "range" ? 0 : undefined });
            }}
          >
            <option value="exact">Exact</option>
            <option value="range">Range</option>
            <option value="to taste">To taste</option>
            <option value="as needed">As needed</option>
            <option value="unknown">Unknown</option>
            {step && (
              <>
                <option value="some">Some</option>
                {(canFinish || amount === "remaining") && (
                  <option value="remaining">Remaining</option>
                )}
              </>
            )}
          </select>
        </label>
        {measured && setUnit && <UnitField unit={unit} set={setUnit} />}
      </div>
      {amount === "some" && (
        <p className="fine">
          Use part of the ingredient here. Save the rest for later.
        </p>
      )}
      {amount === "remaining" && (
        <p className="fine">Use everything left after the earlier steps.</p>
      )}
      {measured && (
        <div className="field-grid">
          <NumberField
            label={(range ? "Minimum" : "Amount") + suffix}
            unit={unit}
            value={amount}
            set={(amount) => set({ amount, max })}
          />
          {range && (
            <NumberField
              label={"Maximum" + suffix}
              unit={unit}
              minimum={amount}
              value={max}
              set={(max) => set({ amount, max })}
            />
          )}
        </div>
      )}
    </AutoHeight>
  );
}
function Row({
  id,
  start,
  children,
}: {
  id: string;
  start: boolean;
  children: React.ReactNode;
}) {
  const [initial] = useState(start);
  return (
    <details open={initial} data-row={id}>
      {children}
    </details>
  );
}
const written = (text: string) => (text.trim() ? text : undefined);
function RowActions({
  name,
  kind,
  first,
  last,
  move,
  remove,
}: {
  name: string;
  kind: "ingredient" | "step";
  first: boolean;
  last: boolean;
  move: (by: 1 | -1) => void;
  remove?: () => void;
}) {
  return (
    <div className="row-actions">
      {remove && (
        <button type="button" className="remove" onClick={remove}>
          <Trash2 />
          Remove {kind}
        </button>
      )}
      <button
        type="button"
        data-move="-1"
        aria-label={"Move " + name + " up"}
        disabled={first}
        onClick={() => move(-1)}
      >
        <ArrowUp />
      </button>
      <button
        type="button"
        data-move="1"
        aria-label={"Move " + name + " down"}
        disabled={last}
        onClick={() => move(1)}
      >
        <ArrowDown />
      </button>
    </div>
  );
}
function StepEditor({
  id,
  move,
  s,
  n,
  ingredients,
  steps,
  patch,
  remove,
}: {
  id: string;
  move: (by: 1 | -1) => void;
  s: Step;
  n: number;
  ingredients: Ingredient[];
  steps: Step[];
  patch: (fields: Partial<Step>) => void;
  remove: () => void;
}) {
  const text = useRef<HTMLTextAreaElement>(null);
  function insert(id: string) {
    const field = text.current!;
    const at = field.selectionStart;
    const token =
      (/\S$/.test(s.text.slice(0, at)) ? " " : "") +
      "{" +
      id +
      "}" +
      (/^[\p{L}\p{N}]/u.test(s.text.slice(field.selectionEnd)) ? " " : "");
    patch({
      text: s.text.slice(0, at) + token + s.text.slice(field.selectionEnd),
    });
    field.focus();
    requestAnimationFrame(() => {
      if (document.activeElement !== field) return;
      field.setSelectionRange(at + token.length, at + token.length);
    });
  }
  const preview = s.text.replace(/\{([a-z0-9_-]+)\}/g, (token, id) => {
    const i = ingredients.find((i) => i.id === id),
      u = s.uses.find((u) => u.ingredient === id);
    return i && u ? display(i, 1, u) : token;
  });
  return (
    <Row id={id} start={!s.title}>
      <summary>
        <span className="step-number">{String(n + 1).padStart(2, "0")}</span>
        <span className="step-overview">
          {s.title || "New step"}
          <small>{preview}</small>
        </span>
        <ChevronDown />
      </summary>
      <label>
        Step title
        <input
          required
          value={s.title}
          maxLength={160}
          onChange={(e) => patch({ title: e.target.value })}
        />
      </label>
      <label>
        Instructions
        <textarea
          required
          ref={text}
          value={s.text}
          maxLength={3000}
          onChange={(e) => patch({ text: e.target.value })}
        />
      </label>
      <Fold>
        {s.uses.map((u, k) => {
          const i = ingredients.find((i) => i.id === u.ingredient)!;
          const note = splitNote(i, steps, s);
          return (
            <div key={i.id}>
              <details className="step-use">
                <summary>
                  <span>{i.name}</span>
                  <span className="edit-quantity">
                    {u.amount ? display(i, 1, u) : "Set amount"}
                  </span>
                  <ChevronDown />
                </summary>
                <AmountFields
                  step
                  canFinish={
                    steps
                      .slice(0, n)
                      .some((step) =>
                        step.uses.some((a) => a.ingredient === i.id),
                      ) &&
                    !steps
                      .slice(n + 1)
                      .some((step) =>
                        step.uses.some((a) => a.ingredient === i.id),
                      )
                  }
                  value={u}
                  unit={i.unit}
                  set={(q) =>
                    patch({
                      uses: s.uses.map((a, j) =>
                        j === k ? { ...a, ...q } : a,
                      ),
                    })
                  }
                />
                <div className="row">
                  <button
                    type="button"
                    className="insert"
                    onClick={() => insert(i.id)}
                  >
                    Insert amount in instructions
                  </button>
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
              </details>
              {note && <p className="fine">{note}</p>}
            </div>
          );
        })}
      </Fold>
      <select
        aria-label="Add ingredient to step"
        value=""
        onChange={(e) => {
          const i = ingredients.find((i) => i.id === e.target.value);
          if (i)
            patch({
              uses: [...s.uses, nextUse(i, steps)],
            });
        }}
      >
        <option value="">Add ingredient to step…</option>
        {ingredients
          .filter(
            (i) => i.name.trim() && !s.uses.some((u) => u.ingredient === i.id),
          )
          .map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
      </select>
      <RowActions
        kind="step"
        name={s.title || "step " + (n + 1)}
        first={!n}
        last={n === steps.length - 1}
        move={move}
        remove={remove}
      />
    </Row>
  );
}
export function Editor({
  source,
  draft,
  back,
  session,
  units,
  apply,
  origin,
}: {
  origin?: Recovery;
  source?: Recipe;
  draft?: Draft;
  back: string;
  session: Session;
  units?: Record<string, string>;
  apply: (r: Recipe, w: string[], recovery?: Recovery) => void;
}) {
  const navigate = useNavigate();
  const work = useRecovery(
    session,
    source ?? empty(),
    draft && !back.startsWith("/preview/")
      ? "/draft/" + draft.id + "/edit/" + draft.revision
      : location.pathname,
  );
  const older = useOlderWork<Recipe>(
    session,
    draft && !back.startsWith("/preview/")
      ? "/draft/" + draft.id + "/edit"
      : undefined,
    draft?.revision,
  );
  const recipe = work.value;
  useTitle(source ? "Edit " + recipe.title : "New recipe");
  const [errors, report] = useState<string[]>([]);
  const [failure, fail] = useState<unknown>();
  const [round, restart] = useState(0);
  const [removed, setRemoved] = useState<{
    kind: "ingredient" | "step";
    name: string;
    recipe: Recipe;
    keys: string[];
  }>();
  // Where to put the cursor once the next change is on screen.
  const target = useRef<string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const wanted = target.current;
    target.current = [];
    for (const selector of wanted) {
      const el = form.current!.querySelector<HTMLElement>(selector);
      if (!el || el.matches(":disabled")) continue;
      el.focus();
      break;
    }
  });
  function set(recipe: Recipe) {
    setRemoved(undefined);
    work.set(recipe);
  }
  function replace(next: Recipe) {
    report([]);
    fail(undefined);
    setRemoved(undefined);
    updateKeys(next.steps.map(() => crypto.randomUUID()));
    restart(round + 1);
  }
  const row = (id: string) => '[data-row="' + id + '"] ';
  const follow = (id: string, by: number) =>
    (target.current = [by, -by].map(
      (way) => row(id) + '[data-move="' + way + '"]',
    ));
  const [busy, wait] = useState(false);
  const [next, increment] = useState(2);
  const [keys, updateKeys] = useState<string[]>(() =>
    recipe.steps.map(() => crypto.randomUUID()),
  );
  const errorBox = useRef<HTMLDivElement>(null);
  function addIngredient() {
    let n = next;
    while (recipe.ingredients.some((i) => i.id === "i" + n)) n++;
    change((r) => r.ingredients.push(blankIngredient("i" + n)));
    increment(n + 1);
    target.current = [row("i" + n) + "input"];
  }
  // Enter walks through the form. Only the Save button saves.
  function enter(e: React.KeyboardEvent) {
    const field = e.target as HTMLElement;
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    if (field.matches(".intro h1 textarea")) {
      e.preventDefault();
      field
        .closest(".intro")!
        .querySelector<HTMLElement>("h1 + textarea")!
        .focus();
    }
    if (!field.matches("input")) return;
    e.preventDefault();
    const box = field.closest<HTMLElement>("[data-row]");
    if (!box) return;
    const fields = [
      ...box.querySelectorAll<HTMLElement>(
        "input:not([type=checkbox]),textarea",
      ),
    ].filter((el) => !el.closest(".step-use"));
    const n = recipe.ingredients.findIndex((i) => i.id === box.dataset.row);
    // Name, amount, then the next ingredient. The rest is optional.
    const after = fields[fields.indexOf(field) + 1];
    if (n < 0 || (field === fields[0] && after?.closest(".field-grid"))) {
      after?.focus();
      return;
    }
    const following = recipe.ingredients[n + 1];
    if (!following) {
      if (recipe.ingredients[n].name.trim()) addIngredient();
      return;
    }
    const name = form.current!.querySelector<HTMLElement>(
      row(following.id) + "input",
    )!;
    name.closest("details")!.open = true;
    name.focus();
  }
  function done(saved: Draft, title: string, warning: string) {
    clearRecovery(session, work.recovery);
    clearRecovery(session, origin);
    forgetPreview(session, back);
    navigate(recipePath("draft", saved.id, title), {
      replace: true,
      state: { warning },
    });
  }
  const undo = (kind: "ingredient" | "step") =>
    removed?.kind === kind && (
      <p className="notice undo" role="status">
        Removed {removed.name}.
        <button
          type="button"
          onClick={() => {
            work.set(removed.recipe);
            updateKeys(removed.keys);
            setRemoved(undefined);
          }}
        >
          Undo
        </button>
      </p>
    );
  function change(fn: (r: Recipe) => void) {
    const copy = structuredClone(recipe);
    fn(copy);
    set(copy);
  }
  async function submit() {
    if (busy) return;
    fail(undefined);
    const result = readRecipe(JSON.stringify(recipe), false);
    if (!result.ok) {
      report(result.errors);
      errorBox.current?.focus();
      return;
    }
    if (!session.signedIn) {
      apply(result.recipe, result.warnings, work.recovery ?? origin);
      return;
    }
    report([]);
    wait(true);
    try {
      const { saved, warning } = await saveDraft(result.recipe, draft, units);
      done(saved, result.recipe.title, warning);
    } catch (e) {
      wait(false);
      fail(e);
      errorBox.current?.focus();
    }
  }
  return (
    <form
      className="editor"
      ref={form}
      onKeyDown={enter}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onInvalidCapture={(e) => {
        const el = e.target as HTMLElement;
        let parent = el.closest("details");
        while (parent) {
          parent.open = true;
          parent = parent.parentElement?.closest("details") ?? null;
        }
      }}
    >
      <fieldset key={round} disabled={busy}>
        <AutoHeight>
          <div className="intro">
            <h1>
              <textarea
                aria-label="Recipe title"
                rows={1}
                placeholder="Recipe title"
                required
                maxLength={160}
                value={recipe.title}
                onChange={(e) => set({ ...recipe, title: e.target.value })}
              />
            </h1>
            <textarea
              aria-label="Description"
              placeholder="Add a description"
              rows={1}
              maxLength={600}
              value={recipe.description ?? ""}
              onChange={(e) =>
                set({ ...recipe, description: e.target.value || undefined })
              }
            />
            <input
              aria-label="Source URL (optional)"
              type="url"
              placeholder="Source URL (optional)"
              maxLength={2048}
              value={recipe.sourceUrl ?? ""}
              onChange={(e) =>
                set({ ...recipe, sourceUrl: e.target.value || undefined })
              }
            />
          </div>
        </AutoHeight>
        <AutoHeight>
          <div className="tools row">
            <div className="yield-fields">
              <NumberField
                label="Yield"
                value={recipe.yield.amount}
                set={(amount) => change((r) => (r.yield.amount = amount))}
              />
              {recipe.yield.max !== undefined && (
                <NumberField
                  label="Maximum"
                  value={recipe.yield.max}
                  minimum={recipe.yield.amount}
                  set={(v) => change((r) => (r.yield.max = v))}
                />
              )}
              <UnitField
                yieldUnit
                unit={recipe.yield.unit}
                set={(unit) => change((r) => (r.yield.unit = unit))}
              />
              <button
                type="button"
                className="range-button"
                onClick={() =>
                  change(
                    (r) =>
                      (r.yield.max = r.yield.max === undefined ? 0 : undefined),
                  )
                }
              >
                {recipe.yield.max === undefined ? "+ Range" : "Exact yield"}
              </button>
            </div>
            <div className="start">
              <Link className="back-link" to={back}>
                Back
              </Link>
              <button className="primary">
                {busy ? "Saving…" : session.signedIn ? "Save" : "Preview"}
              </button>
            </div>
          </div>
        </AutoHeight>
        {work.notice(() => replace(source ?? empty()))}
        {older((recipe) => {
          work.set(recipe);
          replace(recipe);
        })}
        {draft?.slug && (
          <p className="fine">
            Save your edits here, then update the public version when ready.
          </p>
        )}
        <div
          ref={errorBox}
          tabIndex={-1}
          role="alert"
          className={errors.length || failure ? "error" : ""}
        >
          {errors.map((error, i) => (
            <p key={i}>{error}</p>
          ))}
          {draft && conflicted(failure) ? (
            <Conflict
              recipe={recipe}
              draft={draft}
              session={session}
              units={units}
              saved={(saved, warning) => done(saved, recipe.title, warning)}
            />
          ) : (
            !!failure && <Problem error={failure} />
          )}
        </div>
        <div className="spread">
          <section>
            <h2>Ingredients</h2>
            <Fold>
              {recipe.ingredients.map((i, n) => {
                const linked = recipe.steps.some((s) =>
                  s.uses.some((u) => u.ingredient === i.id),
                );
                function patch(fields: Partial<Ingredient>) {
                  change((r) => {
                    if ("amount" in fields) {
                      const uses = r.steps
                        .flatMap((s) => s.uses)
                        .filter((u) => u.ingredient === i.id);
                      if (
                        uses.length === 1 &&
                        uses[0].amount === i.amount &&
                        uses[0].max === i.max
                      )
                        Object.assign(uses[0], {
                          amount: fields.amount,
                          max: fields.max,
                        });
                    }
                    const changed = Object.assign(r.ingredients[n], fields);
                    if (
                      changed.displayUnit &&
                      !available(changed).includes(changed.displayUnit)
                    )
                      delete changed.displayUnit;
                  });
                }
                return (
                  <Row key={i.id} id={i.id} start={!i.name}>
                    <summary>
                      <span>{i.name || "New ingredient"}</span>
                      <span className="edit-quantity">
                        {i.amount ? display(i, 1) : ""}
                      </span>
                      <ChevronDown />
                    </summary>
                    <label>
                      Ingredient name
                      <input
                        required
                        maxLength={160}
                        value={i.name}
                        onChange={(e) => patch({ name: e.target.value })}
                      />
                    </label>
                    <AmountFields
                      value={i}
                      unit={i.unit}
                      setUnit={(unit) => patch({ unit })}
                      set={(q) =>
                        patch({
                          amount: q.amount as Ingredient["amount"],
                          max: q.max,
                        })
                      }
                    />
                    {available(i).length > 0 && (
                      <label>
                        Display unit
                        <select
                          value={i.displayUnit ?? ""}
                          onChange={(e) =>
                            patch({ displayUnit: e.target.value || undefined })
                          }
                        >
                          <option value="">Original ({i.unit})</option>
                          {available(i)
                            .filter((u) => u !== i.unit)
                            .map((u) => (
                              <option key={u}>{u}</option>
                            ))}
                        </select>
                      </label>
                    )}
                    {available(i).length > 0 && equivalent(i) && (
                      <p className="fine">
                        Approximate ·{" "}
                        <a href={chart} target="_blank" rel="noreferrer">
                          1 US cup ≈ {equivalent(i)} g
                        </a>
                      </p>
                    )}
                    {typeof i.amount === "number" && (
                      <>
                        <label>
                          Scaling
                          <select
                            value={i.scaling}
                            onChange={(e) =>
                              patch({
                                scaling: e.target
                                  .value as Ingredient["scaling"],
                              })
                            }
                          >
                            {Object.entries(scaling).map(([value, [label]]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <p className="fine">{scaling[i.scaling][1]}</p>
                      </>
                    )}
                    <label>
                      Preparation note
                      <input
                        maxLength={160}
                        placeholder="e.g. finely chopped"
                        value={i.note ?? ""}
                        onChange={(e) =>
                          patch({ note: written(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Section heading
                      <input
                        maxLength={160}
                        placeholder="e.g. For the sauce"
                        value={i.group ?? ""}
                        onChange={(e) =>
                          patch({ group: written(e.target.value) })
                        }
                      />
                    </label>
                    <label className="check-field">
                      <input
                        type="checkbox"
                        checked={!!i.optional}
                        onChange={(e) =>
                          patch({ optional: e.target.checked || undefined })
                        }
                      />
                      Optional ingredient
                    </label>
                    {linked && (
                      <p className="fine">
                        Remove this ingredient from its steps to delete it.
                      </p>
                    )}
                    <RowActions
                      kind="ingredient"
                      name={i.name || "new ingredient"}
                      first={!n}
                      last={n === recipe.ingredients.length - 1}
                      move={(by) => {
                        change((r) => {
                          r.ingredients = moveIngredient(r.ingredients, n, by);
                        });
                        follow(i.id, by);
                      }}
                      remove={
                        linked
                          ? undefined
                          : () => {
                              change((r) => {
                                r.ingredients = removeIngredient(
                                  r.ingredients,
                                  n,
                                );
                              });
                              setRemoved({
                                kind: "ingredient",
                                name: i.name || "new ingredient",
                                recipe,
                                keys,
                              });
                              target.current = [".undo button"];
                            }
                      }
                    />
                  </Row>
                );
              })}
            </Fold>
            {undo("ingredient")}
            <button
              className="outline wide"
              type="button"
              onClick={addIngredient}
            >
              <Plus />
              Add ingredient
            </button>
          </section>
          <section>
            <h2>Method</h2>
            <p className="fine">
              Numbers you type in instructions stay fixed, including times and
              temperatures. Add an ingredient to the step and choose “Insert
              amount in instructions” to scale its quantity with the batch.
            </p>
            <Fold>
              {recipe.steps.map((s, n) => (
                <StepEditor
                  key={keys[n]}
                  s={s}
                  n={n}
                  ingredients={recipe.ingredients}
                  steps={recipe.steps}
                  patch={(fields) =>
                    change((r) => Object.assign(r.steps[n], fields))
                  }
                  id={keys[n]}
                  move={(by) => {
                    const swap = <T,>(list: T[]) => {
                      const next = [...list];
                      [next[n], next[n + by]] = [next[n + by], next[n]];
                      return next;
                    };
                    change((r) => {
                      r.steps = swap(r.steps);
                    });
                    updateKeys(swap(keys));
                    follow(keys[n], by);
                  }}
                  remove={() => {
                    change((r) => r.steps.splice(n, 1));
                    updateKeys(keys.filter((_, j) => j !== n));
                    setRemoved({
                      kind: "step",
                      name: s.title || "step " + (n + 1),
                      recipe,
                      keys,
                    });
                    target.current = [".undo button"];
                  }}
                />
              ))}
            </Fold>
            {undo("step")}
            <button
              className="outline wide"
              type="button"
              onClick={() => {
                const key = crypto.randomUUID();
                change((r) => r.steps.push(blankStep()));
                updateKeys([...keys, key]);
                target.current = [row(key) + "input"];
              }}
            >
              <Plus />
              Add step
            </button>
          </section>
        </div>
      </fieldset>
    </form>
  );
}
