import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  Routes,
  Route,
  useLocation,
  useNavigate,
  useParams,
} from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  ChefHat,
  Heart,
  ListChecks,
  Printer,
  Share2,
  SlidersHorizontal,
  UserRound,
  X,
  ExternalLink,
  Pencil,
  Copy,
} from "lucide-react";
import { schema, fmt, yieldText, type Recipe, type Ingredient } from "./recipe";
import { demoId, demoByline, pathId, recipePath, shortId } from "./paths";
import {
  api,
  Notebook,
  DraftActions,
  message,
  type Session,
  type Draft,
  type Document,
} from "./notebook";
import { Adjust, batchOnly } from "./Adjust";
import { Editor } from "./Editor";
import { ImportRecipe } from "./ImportRecipe";
import { Modal } from "./Modal";
import { Ingredients, Instructions } from "./Ingredients";
import { Home, Brand } from "./Home";
import { readRecipe } from "./import";
import type { Units } from "./units";
import demoData from "./pad-thai.json";
import "./style.css";
import "./review.css";

const demo = schema.parse(demoData);
type Info = {
  byline?: string;
  ownerDraft?: string;
  units: Units;
  hearts: number;
  liked: boolean;
};
type Actions = { session: Session; preview: (d: Document) => void };
type View = Actions & { doc: Document; info?: Info };
function JumpBar({
  step,
  total,
  change,
}: {
  step: number;
  total: number;
  change: (n: number) => void;
}) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [step]);
  return (
    <div className="jump" role="group" aria-label="Jump to step">
      {Array.from({ length: total }, (_, n) => (
        <button
          aria-label={"Go to step " + (n + 1)}
          key={n}
          ref={step === n ? active : null}
          className={n < step ? "past" : ""}
          aria-current={step === n ? "step" : undefined}
          onClick={() => change(n)}
        >
          {n + 1}
        </button>
      ))}
    </div>
  );
}

function Cookbook({ doc, info, session, preview }: View) {
  const nav = useNavigate(),
    location = useLocation();
  const { recipe: r, draft, source, dirty, warnings } = doc;
  const scope = source ? "r/" + source : draft ? "draft/" + draft.id : "";
  const publicId = source ?? draft?.slug;
  const publicPath = publicId
    ? recipePath("r", publicId, draft?.publishedTitle ?? r.title)
    : "";
  const key =
    source === demoId
      ? "mise.units.pad-thai.4"
      : source
        ? "mise.units." + source
        : "";
  const [units, setUnits] = useState<Units>(() => {
    if (doc.initialUnits) return doc.initialUnits;
    if (session.signedIn) return info?.units ?? {};
    try {
      const u = key && JSON.parse(localStorage.getItem(key) ?? "{}");
      return u && typeof u === "object" ? u : {};
    } catch {
      return {};
    }
  });
  const [saving, working] = useState(false);
  const [status, tell] = useState("");
  const [error, fail] = useState(location.state?.warning ?? "");
  const [copied, copyLabel] = useState(false);
  const [social, setSocial] = useState({
    hearts: info?.hearts ?? 0,
    liked: info?.liked ?? false,
  });
  const [text, edit] = useState(source ? "" : JSON.stringify(r, null, 2));
  const [scale, resize] = useState(1);
  const [step, go] = useState(-1);
  const [list, showList] = useState(false);
  const [modal, show] = useState(
    location.state?.edit && !source ? "Edit recipe" : "",
  );
  const [done, check] = useState<string[]>([]);
  const [hover, focus] = useState("");
  const [copying, startCopy] = useState(false);
  const cooking = step >= 0;
  const current = r.steps[step];
  const label = batchOnly(r) ? fmt(scale) + "× batch" : yieldText(r, scale);
  const multipliers = Array.from(
    new Set([
      0.25,
      0.5,
      0.75,
      1,
      1.25,
      1.5,
      1.75,
      2,
      2.5,
      3,
      4,
      5,
      6,
      8,
      10,
      scale,
    ]),
  ).sort((a, b) => a - b);
  async function put<T>(data: unknown) {
    return api<T>("info/" + scope, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  }
  async function unit(i: Ingredient, target: string) {
    if (saving) return;
    const next = { ...units, [i.id]: target };
    fail("");
    working(true);
    try {
      if (session.signedIn && scope && !dirty)
        await put({ ingredient: i.id, unit: target });
      else if (key && !session.signedIn)
        localStorage.setItem(key, JSON.stringify(next));
      setUnits(next);
    } catch (e) {
      fail("Couldn’t save that unit. " + message(e));
    } finally {
      working(false);
    }
  }
  async function heart() {
    if (!session.signedIn) {
      show("Sign in to heart");
      return;
    }
    working(true);
    fail("");
    try {
      setSocial(await put<Info>({ heart: !social.liked }));
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  async function share() {
    const link = window.location.origin + (publicPath || location.pathname);
    try {
      await navigator.clipboard.writeText(link);
      copyLabel(true);
      tell(
        publicPath
          ? "Public link copied"
          : "Private link copied. Only you can open it.",
      );
      setTimeout(() => {
        copyLabel(false);
        tell("");
      }, 3500);
    } catch {
      tell("Copy this link: " + link);
    }
  }
  function update(d: Draft, copy = false, warning = "") {
    nav(recipePath("draft", d.id, r.title), {
      replace: !copy,
      state: { copy, warning },
    });
  }
  async function copy() {
    if (!session.signedIn) {
      show("Sign in to copy");
      return;
    }
    if (copying) return;
    startCopy(true);
    fail("");
    try {
      const saved = await api<Draft>("drafts/new", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(r),
      });
      update(saved, true);
    } catch (e) {
      startCopy(false);
      fail(message(e));
    }
  }
  function change(i: number) {
    showList(false);
    focus("");
    go(i);
    window.scrollTo(0, 0);
  }
  function swap() {
    showList(!list);
    focus("");
    window.scrollTo(0, 0);
  }
  function apply(recipe: Recipe, w: string[]) {
    show("");
    preview({ recipe, warnings: w, draft, dirty: true, initialUnits: units });
  }
  const prefs = {
    units,
    unit,
    scale,
    busy: saving,
    marked: hover ? [...done, hover] : done,
  };
  const ingredients = (
    <Ingredients
      recipe={r}
      prefs={prefs}
      done={done}
      hover={focus}
      toggle={(id) =>
        check(done.includes(id) ? done.filter((i) => i !== id) : [...done, id])
      }
      resize={cooking ? undefined : resize}
    />
  );
  const owner = source
    ? (info?.byline ?? demoByline)
    : draft
      ? "You" + (session.name ? " · " + session.name : "")
      : "You · unsaved";
  function startEdit() {
    if (source && info?.ownerDraft) {
      nav(recipePath("draft", info.ownerDraft, r.title), {
        state: { edit: true },
      });
      return;
    }
    show("Edit recipe");
  }
  return (
    <main>
      <header className="row">
        <Brand />
        {cooking ? (
          <button onClick={() => change(-1)}>
            <X />
            Exit Cook mode
          </button>
        ) : (
          <nav className="recipe-nav">
            <button aria-label="Print" onClick={() => window.print()}>
              <Printer />
              <span>Print</span>
            </button>
            <button aria-label="Account" onClick={() => show("Account")}>
              <UserRound />
            </button>
            <button
              aria-label="Share link"
              onClick={() => {
                if (publicPath || (draft && !dirty)) share();
                else
                  tell(
                    "Save a private draft first. Publish it to share with others.",
                  );
              }}
            >
              <Share2 />
              <span>{copied ? "Copied" : "Share"}</span>
            </button>
          </nav>
        )}
      </header>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {status && (
        <p className="notice" role="status">
          {status}
        </p>
      )}
      {cooking && (
        <article className="cook">
          <p>
            {r.title} · {label}
          </p>
          <JumpBar step={step} total={r.steps.length} change={change} />
          <section aria-live="polite">
            <div className="eyebrow">
              Step {step + 1} of {r.steps.length}
            </div>
            {list ? (
              <>
                <h1>Ingredients</h1>
                {ingredients}
              </>
            ) : (
              <>
                <h1>
                  <Instructions r={r} s={current} prefs={prefs} title />
                </h1>
                <Instructions r={r} s={current} prefs={prefs} cooking />
              </>
            )}
          </section>
          <footer>
            <button className="outline" onClick={() => change(step - 1)}>
              <ArrowLeft />
              {step ? "Back" : "Recipe"}
            </button>
            <button aria-pressed={list} onClick={swap}>
              <ListChecks />
              {list ? "Step " + (step + 1) : "Ingredients"}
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
            {source === demoId
              ? "Kitchen notebook  /  04    ·    Skillet method"
              : source
                ? "Published recipe"
                : dirty
                  ? "Private preview · Unsaved"
                  : location.state?.copy
                    ? "Your private copy · Saved"
                    : draft?.slug
                      ? "Your recipe"
                      : "Your private draft"}
          </div>
          <h1>{r.title}</h1>
          <div className="byline">
            <span>
              By {owner}
              {source && info?.ownerDraft ? " (you)" : ""}
            </span>
            {r.sourceUrl && (
              <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">
                Source <ExternalLink size={14} />
              </a>
            )}
            {publicId && (
              <button
                className="heart"
                onClick={heart}
                aria-label={social.liked ? "Remove heart" : "Give heart"}
                aria-pressed={social.liked}
                disabled={saving}
              >
                <Heart fill={social.liked ? "currentColor" : "none"} />
                {social.hearts}
              </button>
            )}
          </div>
          <p>{r.description}</p>
        </div>
        {!source && (
          <DraftActions
            units={units}
            doc={doc}
            session={session}
            update={update}
            openAccount={() => show("Account")}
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
          <div className="resize">
            <select
              aria-label="Batch multiplier"
              value={scale}
              onChange={(e) => resize(Number(e.target.value))}
            >
              {multipliers.map((v) => (
                <option key={v} value={v}>
                  {fmt(v)}×
                </option>
              ))}
            </select>
            <b className={batchOnly(r) ? "paper-only" : ""}>{label}</b>
            <button className="adjust" onClick={() => show("Adjust batch")}>
              <SlidersHorizontal />
              Adjust
            </button>
          </div>
          <div className="start">
            <button className="outline" onClick={startEdit}>
              <Pencil />
              Edit
            </button>
            <button className="primary" onClick={() => change(0)}>
              <ChefHat />
              Start cooking
              <ArrowRight />
            </button>
          </div>
        </div>
        {source && (
          <button className="copy-action" disabled={copying} onClick={copy}>
            <Copy />
            {copying ? "Saving copy…" : "Make a private copy"}
          </button>
        )}
        <div className="spread">
          <section>
            <h2>Ingredients</h2>
            {ingredients}
          </section>
          <section>
            <h2>Method</h2>
            {r.steps.map((s, n) => (
              <div className="step" key={n}>
                <span>{String(n + 1).padStart(2, "0")}</span>
                <div>
                  <h4>
                    <button onClick={() => change(n)}>
                      <Instructions r={r} s={s} prefs={prefs} title />
                    </button>
                  </h4>
                  <Instructions r={r} s={s} prefs={prefs} />
                </div>
              </div>
            ))}
          </section>
        </div>
        <div className="extras">
          {!source && (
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
          {modal === "Edit recipe" ? (
            <>
              {source && (
                <p className="fine">
                  Your edits open as a private preview. The original will stay
                  unchanged.
                </p>
              )}
              <Editor source={r} apply={apply} />
            </>
          ) : modal === "Paste recipe JSON" ? (
            <ImportRecipe text={text} edit={edit} preview={apply} />
          ) : modal === "Adjust batch" ? (
            <Adjust
              r={r}
              scale={scale}
              apply={(v) => {
                resize(v);
                show("");
              }}
            />
          ) : (
            <Notebook
              session={session}
              close={() => show("")}
              redirect={
                dirty && !draft
                  ? () => {
                      sessionStorage.setItem(
                        "mise.pending." + location.pathname,
                        JSON.stringify(r),
                      );
                    }
                  : undefined
              }
            />
          )}
        </Modal>
      )}
    </main>
  );
}
function Saved({
  privateDraft,
  ...props
}: Actions & { privateDraft?: boolean }) {
  const id = pathId(useParams().id ?? "");
  const [view, set] = useState<Pick<View, "doc" | "info">>();
  const [error, fail] = useState("");
  useEffect(() => {
    let current = true;
    async function load() {
      if (!id) throw Error("Invalid recipe link.");
      const row = privateDraft
        ? await api<Draft & { draft: Recipe }>("drafts/" + id)
        : undefined;
      const recipe =
        row?.draft ??
        (id === demoId ? demo : await api<Recipe>("public/" + id));
      const result = readRecipe(JSON.stringify(recipe));
      if (!result.ok) throw Error("Could not open this version of the recipe.");
      const info = await api<Info>("info/" + (row ? "draft/" : "r/") + id);
      if (current)
        set({
          doc: {
            recipe: result.recipe,
            warnings: result.warnings,
            ...(row
              ? {
                  draft: {
                    id,
                    revision: row.revision,
                    slug: row.slug,
                    live: row.live,
                    byline: row.byline,
                    publishedTitle: row.publishedTitle,
                  },
                }
              : { source: id }),
          },
          info,
        });
    }
    load().catch((e) => {
      if (current) fail(message(e));
    });
    return () => {
      current = false;
    };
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
  return view ? (
    <Cookbook {...view} {...props} />
  ) : (
    <div className="sheet">Opening recipe…</div>
  );
}
function App() {
  const [session, setSession] = useState<Session>();
  const previews = useRef(new Map<string, Document>());
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const key = "mise.pending." + location.pathname;
    if (location.pathname.startsWith("/preview/")) {
      const pending = sessionStorage.getItem(key);
      if (pending) {
        const result = readRecipe(pending);
        if (result.ok)
          previews.current.set(location.pathname, {
            recipe: result.recipe,
            warnings: result.warnings,
            dirty: true,
          });
        sessionStorage.removeItem(key);
      }
    }
    api<Session>("session")
      .then(setSession)
      .catch(() => setSession({ signedIn: false, login: false }));
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.key]);
  function preview(doc: Document) {
    const path = recipePath("preview", shortId(), doc.recipe.title);
    previews.current.set(path, doc);
    navigate(path);
  }
  if (!session) return <div className="sheet">Opening Mise…</div>;
  const props = { session, preview };
  const local = previews.current.get(location.pathname);
  return (
    <Routes>
      <Route path="/" element={<Home {...props} />} />
      <Route
        path="/preview/:id"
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
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
