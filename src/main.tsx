import { UnitsPanel } from "./UnitsPanel";
import { available, type Units } from "./units";
import { Editor } from "./Editor";
import {
  api,
  Notebook,
  DraftActions,
  message,
  type Session,
  type Draft,
  type Document,
} from "./notebook";
import { readRecipe } from "./import";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useNavigate,
  useLocation,
  useParams,
} from "react-router";
import { ImportRecipe } from "./ImportRecipe";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChefHat,
  Check,
  Printer,
  SlidersHorizontal,
  X,
  ListChecks,
  ClipboardPaste,
  UserRound,
} from "lucide-react";
import {
  schema,
  fmt,
  display,
  yieldText,
  type Step,
  type Recipe,
} from "./recipe";
import padThai from "./pad-thai.json";
import "./style.css";
const demo = schema.parse(padThai);
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="sheet">
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Instructions({
  r,
  s,
  scale,
  units,
}: {
  r: Recipe;
  s: Step;
  scale: number;
  units: Units;
}) {
  const separate = s.uses.filter(
    (u) => !s.text.includes("{" + u.ingredient + "}"),
  );
  return (
    <p>
      {separate.map((u) => {
        const i = r.ingredients.find((i) => i.id === u.ingredient)!;
        return (
          <strong className="separate" key={i.id}>
            {display(i, scale, u, units[i.id])} {i.name}
          </strong>
        );
      })}
      {s.text.split(/(\{[a-z0-9_-]+\})/).map((part, k) => {
        const use = s.uses.find((u) => "{" + u.ingredient + "}" === part);
        const i = r.ingredients.find((i) => i.id === use?.ingredient);
        return i && use ? (
          <strong key={k}>{display(i, scale, use, units[i.id])}</strong>
        ) : (
          part
        );
      })}
    </p>
  );
}
function Adjust({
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
  const ratio = Number(value) / base;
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
          <option value="@yield">Yield ({r.yield.unit})</option>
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
      {valid &&
        choices
          .filter(
            (i) =>
              i.scaling === "whole" &&
              Math.abs(
                Number(i.amount) * ratio - Math.round(Number(i.amount) * ratio),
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
      <button className="primary wide" disabled={!valid}>
        Apply batch
      </button>
    </form>
  );
}
function Cookbook({
  doc,
  session,
  preview,
  update,
}: {
  doc: Document;
  session: Session;
  preview: (doc: Document) => void;
  update: (d: Draft) => void;
}) {
  const { recipe: r, warnings } = doc;
  const [text, edit] = useState(
    doc.source || r === demo ? "" : JSON.stringify(r, null, 2),
  );
  const editable = !doc.source && r !== demo;
  const key =
    r === demo
      ? "mise.units.pad-thai.4"
      : doc.source
        ? "mise.units." + doc.source
        : "";
  const [units, setUnits] = useState<Units>(() => {
    try {
      const u = key && JSON.parse(localStorage.getItem(key) ?? "{}");
      return u && typeof u === "object" ? u : {};
    } catch {
      return {};
    }
  });
  function saveUnits(u: Units) {
    setUnits(u);
    try {
      if (key) localStorage.setItem(key, JSON.stringify(u));
    } catch {
      /* Private mode may disable storage. */
    }
    show("");
  }
  const [scale, resize] = useState(1);
  const [step, go] = useState(-1);
  const [modal, show] = useState("");
  const [done, check] = useState<string[]>([]);
  const cooking = step >= 0;
  const current = r.steps[step];
  const change = (i: number) => {
    go(i);
    window.scrollTo(0, 0);
  };
  function apply(recipe: Recipe, w: string[]) {
    show("");
    preview({ recipe, warnings: w, draft: doc.draft, dirty: true });
  }
  const ingredients = (
    <div className="list">
      {r.ingredients.map((i) => (
        <div key={i.id}>
          {i.group && <h3>{i.group}</h3>}
          <button
            className="ingredient"
            aria-pressed={done.includes(i.id)}
            onClick={() =>
              check(
                done.includes(i.id)
                  ? done.filter((id) => id !== i.id)
                  : [...done, i.id],
              )
            }
          >
            <span className="box">
              {done.includes(i.id) && <Check size={14} />}
            </span>
            <span>
              {i.name}
              {i.optional && " (optional)"}
              {i.note && <small>{i.note}</small>}
            </span>
            <b>{display(i, scale, undefined, units[i.id])}</b>
          </button>
        </div>
      ))}
    </div>
  );
  return (
    <main>
      <header className="row">
        <Link className="brand" to="/" onClick={() => change(-1)}>
          <BookOpen strokeWidth={1.8} size={28} />
          Mise
        </Link>
        {cooking ? (
          <button onClick={() => change(-1)}>
            <X />
            Exit Cook mode
          </button>
        ) : (
          <nav>
            <button
              onClick={() =>
                show(editable ? "Edit recipe" : "Paste recipe JSON")
              }
            >
              <ClipboardPaste />
              {editable ? "Edit" : "Import"}
            </button>
            <button onClick={() => window.print()}>
              <Printer />
              Print
            </button>
            <button aria-label="My recipes" onClick={() => show("My recipes")}>
              <UserRound />
            </button>
          </nav>
        )}
      </header>
      {cooking && (
        <article className="cook" key={step}>
          <p>
            {r.title} · {yieldText(r, scale)}
          </p>
          <progress value={step + 1} max={r.steps.length} />
          <section aria-live="polite">
            <div className="eyebrow">
              Step {step + 1} of {r.steps.length}
            </div>
            <h1>{current.title}</h1>
            <Instructions units={units} r={r} s={current} scale={scale} />
          </section>
          <footer>
            <button className="outline" onClick={() => change(step - 1)}>
              <ArrowLeft />
              {step ? "Back" : "Recipe"}
            </button>
            <button onClick={() => show("Ingredients")}>
              <ListChecks />
              Ingredients
            </button>
            <button
              className="primary"
              onClick={() =>
                change(step === r.steps.length - 1 ? -1 : step + 1)
              }
            >
              {step === r.steps.length - 1 ? "Finish" : "Next"}
              <ArrowRight />
            </button>
          </footer>
        </article>
      )}
      <article className={cooking ? "paper" : ""}>
        <div className="intro">
          <div className="eyebrow">
            {r === demo
              ? "Kitchen notebook  /  04    ·    Skillet method"
              : doc.source
                ? "Published recipe"
                : doc.draft && !doc.dirty
                  ? "Private draft"
                  : "Private preview  ·  Unsaved"}
          </div>
          <h1>{r.title}</h1>
          <p>{r.description}</p>
        </div>
        {r !== demo && (
          <DraftActions
            doc={doc}
            session={session}
            update={update}
            saveCopy={() => preview({ recipe: r, warnings, dirty: true })}
            openAccount={() => show("My recipes")}
          />
        )}
        {warnings.length > 0 && (
          <div className="error">
            <b>Check before cooking</b>
            {warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        )}
        <div className="tools row">
          <div>
            <b>{yieldText(r, scale)}</b>
            <div className="sizes">
              {[0.5, 1, 1.5, 2].map((v) => (
                <button
                  key={v}
                  aria-pressed={v === scale}
                  onClick={() => resize(v)}
                >
                  {v === 0.5 ? "½" : v === 1.5 ? "1½" : v}×
                </button>
              ))}
            </div>
            <button className="adjust" onClick={() => show("Adjust batch")}>
              <SlidersHorizontal />
              Adjust
            </button>
          </div>
          <button className="primary" onClick={() => change(0)}>
            <ChefHat />
            Start cooking
            <ArrowRight />
          </button>
        </div>
        <div className="spread">
          <section>
            <div className="row ingredient-title">
              <h2>Ingredients</h2>
              {r.ingredients.some((i) => available(i).length > 0) && (
                <button onClick={() => show("Units")}>Units</button>
              )}
            </div>
            {ingredients}
          </section>
          <section>
            <h2>Method</h2>
            {r.steps.map((s, n) => (
              <div className="step" key={n}>
                <span>{String(n + 1).padStart(2, "0")}</span>
                <div>
                  <h4>
                    <button onClick={() => change(n)}>{s.title}</button>
                  </h4>
                  <Instructions units={units} r={r} s={s} scale={scale} />
                </div>
              </div>
            ))}
          </section>
        </div>
        <div className="extras">
          {r === demo && (
            <button
              className="outline"
              onClick={() => preview({ recipe: r, warnings, dirty: true })}
            >
              Make a private copy
            </button>
          )}
          {editable && (
            <button onClick={() => show("Paste recipe JSON")}>Edit JSON</button>
          )}
          <a
            download="mise-recipe.json"
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(r, null, 2))
            }
          >
            Export original JSON
          </a>
        </div>
      </article>
      {modal && (
        <Modal title={modal} close={() => show("")}>
          {modal === "Units" ? (
            <UnitsPanel recipe={r} units={units} apply={saveUnits} />
          ) : modal === "Edit recipe" || modal === "New recipe" ? (
            <Editor source={editable ? r : undefined} apply={apply} />
          ) : modal === "My recipes" ? (
            <Notebook
              session={session}
              close={() => show("")}
              redirect={
                editable && !doc.draft
                  ? () => {
                      sessionStorage.setItem("mise.pending", JSON.stringify(r));
                    }
                  : undefined
              }
            />
          ) : modal === "Paste recipe JSON" ? (
            <>
              <ImportRecipe text={text} edit={edit} preview={apply} />
              {!editable && (
                <button className="wide" onClick={() => show("New recipe")}>
                  Enter manually
                </button>
              )}
            </>
          ) : modal === "Ingredients" ? (
            ingredients
          ) : (
            <Adjust
              r={r}
              scale={scale}
              apply={(v) => {
                resize(v);
                show("");
              }}
            />
          )}
        </Modal>
      )}
    </main>
  );
}
function App() {
  const [session, setSession] = useState<Session>({
    signedIn: false,
    login: false,
  });
  const [local, save] = useState<Document>();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    api<Session>("session")
      .then(setSession)
      .catch(() => {});
    if (location.pathname === "/preview") {
      const pending = sessionStorage.getItem("mise.pending");
      if (pending) {
        const result = readRecipe(pending);
        if (result.ok)
          save({
            recipe: result.recipe,
            warnings: result.warnings,
            dirty: true,
          });
        sessionStorage.removeItem("mise.pending");
      }
    }
  }, []);
  function preview(doc: Document) {
    save(doc);
    navigate("/preview");
    window.scrollTo(0, 0);
  }
  function update(d: Draft) {
    navigate("/draft/" + d.id, {
      replace: true,
      state: { revision: d.revision, stamp: Date.now() },
    });
  }
  const props = { session, preview, update };
  return (
    <Routes>
      <Route
        path="/preview"
        element={
          local ? (
            <Cookbook key={location.key} doc={local} {...props} />
          ) : (
            <div className="sheet">
              This preview was local to the previous tab.{" "}
              <Link to="/">Open Mise to import again.</Link>
            </div>
          )
        }
      />
      <Route
        path="/draft/:id"
        element={<Saved key={location.key} privateDraft {...props} />}
      />
      <Route path="/r/:id" element={<Saved key={location.key} {...props} />} />
      <Route
        path="/"
        element={
          <Cookbook
            key="demo"
            doc={{ recipe: demo, warnings: [] }}
            {...props}
          />
        }
      />
      <Route
        path="*"
        element={
          <div className="sheet">
            Page not found. <Link to="/">Open Mise</Link>
          </div>
        }
      />
    </Routes>
  );
}
function Saved({
  privateDraft,
  ...props
}: Omit<Parameters<typeof Cookbook>[0], "doc"> & { privateDraft?: boolean }) {
  const { id } = useParams();
  const [doc, set] = useState<Document>();
  const [error, fail] = useState("");
  useEffect(() => {
    async function load() {
      if (!id || !/^[a-f0-9-]{36}$/.test(id))
        throw Error("Invalid recipe link.");
      const row = privateDraft
        ? await api<Draft & { draft: Recipe }>("drafts/" + id)
        : undefined;
      const recipe = row?.draft ?? (await api<Recipe>("public/" + id));
      const result = readRecipe(JSON.stringify(recipe));
      if (!result.ok) throw Error("Could not open this version of the recipe.");
      set({
        recipe,
        warnings: result.warnings,
        ...(row
          ? {
              draft: {
                id,
                revision: row.revision,
                slug: row.slug,
                live: row.live,
              },
            }
          : { source: id }),
      });
    }
    load().catch((e) => fail(message(e)));
  }, [id, privateDraft]);
  if (error)
    return (
      <div className="sheet">
        {error} <Link to="/">Open Mise</Link>
        {privateDraft && !props.session.signedIn && (
          <a
            className="primary"
            href={
              "/auth/login?returnTo=" + encodeURIComponent(location.pathname)
            }
          >
            Sign in
          </a>
        )}
      </div>
    );
  return doc ? (
    <Cookbook doc={doc} {...props} />
  ) : (
    <div className="sheet">Opening recipe…</div>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
