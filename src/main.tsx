import {
  beforeLogin,
  loginHref,
  readCooking,
  writeCooking,
  clearRecovery,
  forgetDraft,
  forgetPreview,
  rememberPreview,
  restorePreview,
  resume,
  type Recovery,
} from "./recovery";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  Navigate,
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
  Check,
  X,
  ExternalLink,
  Pencil,
  Copy,
  FileJson,
} from "lucide-react";
import { fmt } from "./amounts";
import { schema, yieldText, type Recipe, type Ingredient } from "./recipe";
import {
  demoId,
  demoByline,
  originalId,
  publicLink,
  pathId,
  recipePath,
  shortId,
} from "./paths";
import {
  api,
  DraftActions,
  expired,
  message,
  saveDraft,
  type Session,
  type Draft,
  type Document,
} from "./notebook";
import { Adjust, batchOnly } from "./Adjust";
import { Editor } from "./Editor";
import { ImportRecipe } from "./ImportRecipe";
import {
  Brand,
  Profile,
  WritingPage,
  Create,
  MyProfile,
  Sheet,
  SignIn,
} from "./Navigation";
import { JumpBar } from "./StepTracker";
import { Ingredients, Instructions } from "./Ingredients";
import { Home } from "./Home";
import { Problem } from "./Problem";
import { useTitle } from "./title";
import { readRecipe, limit } from "./import";
import { preset, type Units } from "./units";
import demoData from "./pad-thai.json";
import "./style.css";
import "./review.css";
import "./editor.css";
import "./motion.css";
import { Fold } from "./Motion";

const demo = schema.parse(demoData);
type Info = {
  authorId?: string;
  byline?: string;
  ownerDraft?: string;
  units: Units;
  hearts: number;
  liked: boolean;
};
type Actions = { session: Session; preview: (d: Document) => void };
type View = Actions & { doc: Document; info?: Info };
function Cookbook({ doc, info, session, preview }: View) {
  const nav = useNavigate(),
    location = useLocation();
  const { recipe: r, source, dirty, warnings } = doc;
  const [draft, setDraft] = useState(doc.draft);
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
  const [error, fail] = useState<unknown>(location.state?.warning);
  function recipeJson() {
    const pretty = JSON.stringify(r, null, 2);
    return new TextEncoder().encode(pretty).length <= limit
      ? pretty
      : JSON.stringify(r);
  }
  const [clipboard, setClipboard] = useState<"ready" | "copied" | "manual">(
    "ready",
  );
  useEffect(() => {
    if (clipboard !== "copied") return;
    const timer = setTimeout(() => setClipboard("ready"), 2400);
    return () => clearTimeout(timer);
  }, [clipboard]);
  async function copyJson() {
    try {
      await navigator.clipboard.writeText(recipeJson());
      setClipboard("copied");
    } catch {
      setClipboard("manual");
    }
  }
  const [copied, copyLabel] = useState(false);
  const [social, setSocial] = useState({
    hearts: info?.hearts ?? 0,
    liked: info?.liked ?? false,
  });
  const mode = useParams().mode;
  const base = mode
    ? location.pathname.slice(0, -mode.length - 1)
    : location.pathname;
  const progress = scope && !dirty ? "/" + scope : base;
  const [kept] = useState(() => readCooking(session, progress, r));
  const [scale, resize] = useState(kept?.scale ?? 1);
  const [viewed, view] = useState(kept?.step ?? 0);
  // Cook mode has its own history entry, so Back returns to the recipe.
  const cooking = !mode && !!location.state?.cook;
  const step = cooking ? viewed : -1;
  const [list, showList] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const [complete, setComplete] = useState<number[]>(kept?.complete ?? []);
  const active = r.steps.findIndex((_, i) => !complete.includes(i));
  const finished = active === -1;
  const [prompt, ask] = useState("");
  function toggleStep() {
    const undo = complete.includes(step);
    const next = undo
      ? complete.filter((i) => i !== step)
      : [...complete, step];
    setComplete(next);
    const first = r.steps.findIndex((_, n) => !next.includes(n));
    change(first < 0 ? step : first);
  }
  const [done, check] = useState<string[]>(kept?.checked ?? []);
  useEffect(() => {
    writeCooking(session, progress, r, {
      scale,
      step: viewed,
      complete,
      checked: done,
    });
  }, [scale, viewed, complete, done]);
  useTitle(mode ? undefined : r.title);
  const heading = useRef<HTMLHeadingElement>(null);
  const starter = useRef<HTMLButtonElement>(null);
  const wasCooking = useRef(cooking);
  useEffect(() => {
    if (wasCooking.current === cooking) return;
    wasCooking.current = cooking;
    showList(false);
    (cooking ? heading : starter).current?.focus({ preventScroll: true });
  }, [cooking]);
  const [hover, focus] = useState("");
  const [copying, startCopy] = useState(false);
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
  async function changeUnits(system: "metric" | "customary" | "author") {
    if (saving) return;
    const next =
      system === "author" ? {} : preset(r.ingredients, system, scale);
    fail(undefined);
    working(true);
    try {
      if (session.signedIn && scope && !dirty)
        await put(system === "author" ? { reset: true } : { units: next });
      else if (key && !session.signedIn)
        localStorage.setItem(key, JSON.stringify(next));
      setUnits(next);
    } catch (e) {
      fail(e);
    } finally {
      working(false);
    }
  }
  async function unit(i: Ingredient, target: string) {
    if (saving) return;
    const next = { ...units, [i.id]: target };
    fail(undefined);
    working(true);
    try {
      if (session.signedIn && scope && !dirty)
        await put({ ingredient: i.id, unit: target });
      else if (key && !session.signedIn)
        localStorage.setItem(key, JSON.stringify(next));
      setUnits(next);
    } catch (e) {
      fail(e);
    } finally {
      working(false);
    }
  }
  async function heart() {
    if (!session.signedIn) {
      ask("Sign in to give this recipe a heart.");
      return;
    }
    working(true);
    fail(undefined);
    try {
      setSocial(await put<Info>({ heart: !social.liked }));
    } catch (e) {
      fail(e);
    } finally {
      working(false);
    }
  }
  async function share() {
    const link =
      window.location.origin +
      (publicId ? publicLink(publicId) : location.pathname);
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
    // Visibility changes stay in place so the switch can move without resetting the recipe.
    if (!dirty && draft?.id === d.id && !copy) {
      setDraft(d);
      return;
    }
    if (dirty) {
      clearRecovery(session, doc.recovery);
      forgetPreview(session, base);
    }
    nav(recipePath("draft", d.id, r.title), {
      replace: !copy,
      state: { warning },
    });
  }
  async function copy() {
    if (!session.signedIn) {
      ask(
        "Sign in, then choose Make a personal copy to save it in My recipes.",
      );
      return;
    }
    if (copying) return;
    startCopy(true);
    fail(undefined);
    try {
      const { saved, warning } = await saveDraft(r, undefined, units);
      update(saved, true, warning);
    } catch (e) {
      startCopy(false);
      fail(e);
    }
  }
  function change(i: number) {
    showList(false);
    focus("");
    view(i);
    window.scrollTo(0, 0);
    // Keep the page mounted by carrying its key into the new entry.
    if (!cooking)
      nav(location.pathname, {
        state: {
          page: location.state?.page ?? location.key,
          cook: true,
        },
      });
  }
  function leave() {
    focus("");
    nav(-1);
  }
  function finish() {
    setComplete([]);
    check([]);
    resize(1);
    view(0);
    leave();
  }
  function swap() {
    showList(!list);
    focus("");
    window.scrollTo(0, 0);
  }
  function apply(recipe: Recipe, w: string[], recovery?: Recovery) {
    setAdjust(false);
    preview({
      recipe,
      warnings: w,
      draft,
      dirty: true,
      initialUnits: units,
      recovery: recovery ?? doc.recovery,
    });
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
  const owner = source ? (info?.byline ?? demoByline) : session.name || "You";
  const editPath = source
    ? info?.ownerDraft && recipePath("draft", info.ownerDraft, r.title)
    : base;
  if (mode === "edit" || mode === "json") {
    if (source)
      return (
        <Navigate replace to={editPath ? editPath + "/" + mode : publicPath} />
      );
    if (mode === "edit")
      return (
        <main>
          <header className="row">
            <Brand />
            <Profile session={session} />
          </header>
          <Editor
            origin={doc.recovery}
            source={r}
            draft={draft}
            units={units}
            back={base}
            session={session}
            apply={apply}
          />
        </main>
      );
    return (
      <WritingPage session={session} title="Edit recipe JSON" back={base}>
        <ImportRecipe
          session={session}
          initial={recipeJson()}
          draft={dirty ? undefined : draft}
          path={
            draft && !dirty
              ? "/draft/" + draft.id + "/json/" + draft.revision
              : location.pathname
          }
          preview={apply}
        />
      </WritingPage>
    );
  }
  return (
    <main>
      <header className="row">
        <Brand />
        {cooking ? (
          <div className="cook-nav">
            <button onClick={leave}>
              <X />
              Exit Cook mode
            </button>
            <Profile session={session} />
          </div>
        ) : (
          <nav className="recipe-nav">
            <button aria-label="Print" onClick={() => window.print()}>
              <Printer />
              <span>Print</span>
            </button>
            <button
              className="copy-json"
              title="Copy JSON"
              aria-label="Copy JSON"
              onClick={copyJson}
            >
              {clipboard === "copied" ? <Check /> : <FileJson />}
            </button>
            <span className="sr-only" role="status">
              {clipboard === "copied" ? "Recipe JSON copied" : ""}
            </span>

            <button
              aria-label="Share link"
              onClick={() => {
                if (publicPath || (draft && !dirty)) share();
                else
                  tell("Save the recipe and switch it to Public to share it.");
              }}
            >
              <Share2 />
              <span>{copied ? "Copied" : "Share"}</span>
            </button>
            <Profile session={session} />
          </nav>
        )}
      </header>
      <Fold>
        {!cooking && clipboard === "manual" && (
          <div className="manual-json">
            <label>
              Clipboard unavailable. Copy the recipe JSON below.
              <textarea
                readOnly
                autoFocus
                onFocus={(e) => e.target.select()}
                value={recipeJson()}
              />
            </label>
            <button className="outline" onClick={() => setClipboard("ready")}>
              Close
            </button>
          </div>
        )}
        {prompt && (
          <p className="notice" role="status">
            {session.login ? (
              <>
                {prompt}{" "}
                <a href={loginHref()} onClick={beforeLogin}>
                  Sign in
                </a>
              </>
            ) : (
              "Accounts are not set up on this copy of Mise."
            )}
          </p>
        )}
        {!!error && (
          <div className="error" role="alert">
            {typeof error === "string" ? error : <Problem error={error} />}
          </div>
        )}
        {status && (
          <p className="notice" role="status">
            {status}
          </p>
        )}
      </Fold>
      {cooking && (
        <article className="cook">
          <p>
            {r.title} · {label}
          </p>
          <JumpBar
            active={active}
            completed={complete}
            step={step}
            total={r.steps.length}
            change={change}
          />
          <section aria-live="polite">
            <div className="cook-view" key={list ? "list" : step}>
              <div className="tracker-info">
                <div className="eyebrow">
                  {finished
                    ? "All steps done"
                    : step === active
                      ? "Step " + (step + 1) + " of " + r.steps.length
                      : (complete.includes(step) ? "Completed" : "Preview") +
                        " · Step " +
                        (step + 1)}
                </div>
                {!finished && step !== active ? (
                  <button onClick={() => change(active)}>
                    Back to step {active + 1}
                  </button>
                ) : (
                  <small>
                    {complete.length} of {r.steps.length} done
                  </small>
                )}
              </div>
              {finished && (
                <div className="finish-row">
                  <button
                    className="outline"
                    onClick={() => {
                      setComplete([]);
                      check([]);
                      change(0);
                    }}
                  >
                    Cook again
                  </button>
                  <button className="outline" onClick={toggleStep}>
                    Undo step {step + 1}
                  </button>
                </div>
              )}
              {list ? (
                <>
                  <h1>Ingredients</h1>
                  {ingredients}
                </>
              ) : (
                <>
                  <h1 ref={heading} tabIndex={-1}>
                    <Instructions r={r} s={current} prefs={prefs} title />
                  </h1>
                  <Instructions r={r} s={current} prefs={prefs} cooking />
                </>
              )}
            </div>
          </section>
          <footer>
            <button
              className="outline"
              onClick={() => (step ? change(step - 1) : leave())}
            >
              <ArrowLeft />
              {step ? "Back" : "Recipe"}
            </button>
            <button aria-pressed={list} onClick={swap}>
              <ListChecks />
              {list ? "Step " + (step + 1) : "Ingredients"}
            </button>
            {finished ? (
              <button className="primary" onClick={finish}>
                Finish
              </button>
            ) : (
              <button className="primary" disabled={list} onClick={toggleStep}>
                {complete.includes(step) ? "Undo" : "Done"}
              </button>
            )}
          </footer>
        </article>
      )}
      <article className={cooking ? "paper" : ""}>
        <div className="intro">
          {dirty && <div className="eyebrow">Unsaved preview</div>}
          <h1>{r.title}</h1>
          <div className="byline">
            <span>
              By{" "}
              <Link
                className="author-link"
                to={
                  source && info?.authorId
                    ? "/author/" + info.authorId
                    : "/?view=mine"
                }
              >
                {owner}
              </Link>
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
            doc={{ ...doc, draft }}
            session={session}
            update={update}
            deleted={(id) => {
              forgetDraft(session, id);
              nav("/?view=mine", { replace: true });
            }}
            openAccount={() => {
              beforeLogin();
              window.location.assign(loginHref());
            }}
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
            <button
              className="adjust"
              aria-expanded={adjust}
              onClick={() => setAdjust(!adjust)}
            >
              <SlidersHorizontal />
              Adjust
            </button>
          </div>
          <div className="start">
            {editPath ? (
              <button
                className="outline"
                onClick={() => nav(editPath + "/edit")}
              >
                <Pencil />
                Edit
              </button>
            ) : (
              <button
                className="outline personal-copy"
                disabled={copying}
                onClick={copy}
              >
                <Copy />
                {copying ? "Saving copy…" : "Make a personal copy"}
              </button>
            )}
            <button
              className="primary"
              ref={starter}
              onClick={() => change(finished ? 0 : active)}
            >
              <ChefHat />
              {complete.length && !finished ? "Resume" : "Start cooking"}
              <ArrowRight />
            </button>
          </div>
        </div>
        <Fold>
          {adjust && (
            <section className="adjust-box">
              <div className="row">
                <h2>Adjust batch</h2>
                <button
                  aria-label="Close adjustment"
                  className="outline"
                  onClick={() => setAdjust(false)}
                >
                  <X />
                </button>
              </div>
              <fieldset className="measurements" disabled={saving}>
                <legend>Recipe units</legend>
                <button
                  type="button"
                  className="outline"
                  onClick={() => changeUnits("metric")}
                >
                  Metric
                </button>
                <button
                  type="button"
                  className="outline"
                  onClick={() => changeUnits("customary")}
                >
                  US customary
                </button>
                <button
                  type="button"
                  className="outline"
                  onClick={() => changeUnits("author")}
                >
                  Author defaults
                </button>
              </fieldset>
              <Adjust
                units={units}
                key={scale + JSON.stringify(units)}
                r={r}
                scale={scale}
                apply={(v) => {
                  resize(v);
                  setAdjust(false);
                }}
              />
            </section>
          )}
        </Fold>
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
        {!source && (
          <div className="extras">
            <button onClick={() => nav(base + "/json")}>Edit JSON</button>
          </div>
        )}
      </article>
    </main>
  );
}
function Saved({
  privateDraft,
  ...props
}: Actions & { privateDraft?: boolean }) {
  const rawId = pathId(useParams().id ?? "");
  const id = rawId && !privateDraft ? originalId(rawId) : rawId;
  const [view, set] = useState<Pick<View, "doc" | "info">>();
  const [error, fail] = useState<unknown>();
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
      const result = readRecipe(JSON.stringify(recipe), false);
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
      if (current) fail(e);
    });
    return () => {
      current = false;
    };
  }, [id, privateDraft]);
  if (error)
    return (
      <Sheet>
        {message(error)} <Link to="/">Open Mise</Link>
        {privateDraft && expired(error) && <SignIn session={props.session} />}
      </Sheet>
    );
  return view ? (
    <Cookbook {...view} {...props} />
  ) : (
    <Sheet>Opening recipe…</Sheet>
  );
}
function App() {
  const [session, setSession] = useState<Session>();
  const [error, fail] = useState<unknown>();
  const [attempt, retry] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    api<Session>("session")
      .then((s) => {
        // A stale API response without account scope must never use shared storage.
        if (s.signedIn && !s.workspace) s.workspace = crypto.randomUUID();
        resume(s);
        setSession(s);
      })
      .catch(fail);
  }, [attempt]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.key]);
  function preview(doc: Document) {
    const path = recipePath("preview", shortId(), doc.recipe.title);
    if (!session) return;
    const stored = rememberPreview(session, path, doc);
    navigate(path, {
      state: stored
        ? undefined
        : {
            warning:
              "Recovery unavailable. Reloading or signing in will lose this preview.",
          },
    });
  }
  if (!session && error)
    return (
      <Sheet>
        <p role="alert">{message(error)}</p>
        <button
          className="outline"
          onClick={() => {
            fail(undefined);
            retry(attempt + 1);
          }}
        >
          Try again
        </button>
      </Sheet>
    );
  if (!session) return <Sheet>Opening Mise…</Sheet>;
  const props = { session, preview };
  const page = location.state?.page ?? location.key;
  const local =
    location.pathname.startsWith("/preview/") &&
    restorePreview(session, location.pathname.replace(/\/(edit|json)$/, ""));
  return (
    <Routes>
      <Route
        path="/"
        element={<Home key={location.pathname} session={session} />}
      />
      <Route
        path="/author/:author"
        element={<Home key={location.pathname} session={session} />}
      />
      <Route
        path="/profile"
        element={
          <MyProfile
            session={session}
            rename={(name) => setSession({ ...session, name })}
          />
        }
      />
      <Route path="/new" element={<Create manual {...props} />} />
      <Route path="/import" element={<Create {...props} />} />
      <Route
        path="/preview/:id/:mode?"
        element={
          local ? (
            <Cookbook key={page} doc={local} {...props} />
          ) : (
            <Sheet>
              This preview was local to the previous tab.{" "}
              <Link to="/">Open Mise to import again.</Link>
            </Sheet>
          )
        }
      />
      <Route
        path="/draft/:id/:mode?"
        element={<Saved key={page} privateDraft {...props} />}
      />
      <Route path="/r/:id/:mode?" element={<Saved key={page} {...props} />} />
      <Route
        path="*"
        element={
          <Sheet>
            Page not found. <Link to="/">Open Mise</Link>
          </Sheet>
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
