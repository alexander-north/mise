import { useEffect, useState } from "react";
import type { Recipe } from "./recipe";
import type { Document, Session } from "./notebook";
import { readRecipe } from "./import";

type Entry<T> = { id: string; value: T };
export type Recovery = { path: string; id: string };
const pending = "mise.resume";
const memory = new Map<string, Entry<unknown>>();
const key = (session: Session, path: string) =>
  "mise.work.1." +
  (session.signedIn ? session.workspace : "guest") +
  ":" +
  path;

function read<T>(name: string): Entry<T> | undefined {
  try {
    const entry =
      memory.get(name) ?? JSON.parse(sessionStorage.getItem(name) ?? "null");
    if (typeof entry?.id === "string" && entry.value != null)
      return entry as Entry<T>;
  } catch {
    return memory.get(name) as Entry<T> | undefined;
  }
}

function write<T>(name: string, entry?: Entry<T>) {
  if (entry) memory.set(name, entry);
  else memory.delete(name);
  try {
    if (entry) sessionStorage.setItem(name, JSON.stringify(entry));
    else sessionStorage.removeItem(name);
    memory.delete(name);
    return true;
  } catch {
    return false;
  }
}

function namesWith(prefix: string) {
  const names = new Set(memory.keys());
  try {
    for (const name of Object.keys(sessionStorage)) names.add(name);
  } catch {
    /* Blocked storage holds nothing to find. */
  }
  return [...names].filter((name) => name.startsWith(prefix));
}

// Only the guest page that initiated sign-in may move to an account.
export function loginHref() {
  return (
    "/auth/login?returnTo=" +
    encodeURIComponent(location.pathname + location.search)
  );
}
export function beforeLogin() {
  try {
    sessionStorage.setItem(pending, location.pathname);
  } catch {
    /* The form warns when tab storage is unavailable. */
  }
}
export function resume(session: Session) {
  let path;
  try {
    path = sessionStorage.getItem(pending);
    sessionStorage.removeItem(pending);
  } catch {
    return;
  }
  if (
    !session.signedIn ||
    !session.workspace ||
    !path ||
    path !== location.pathname
  )
    return;
  const guest = { signedIn: false, login: true };
  const move = (path: string) => {
    const from = key(guest, path),
      to = key(session, path);
    const entry = read(from);
    if (entry && !read(to) && write(to, entry)) write(from);
  };
  const base = path.replace(/\/(edit|json)$/, "");
  if (base.startsWith("/preview/")) {
    const preview = read<Document>(key(guest, base));
    const origin = preview?.value.recovery;
    if (origin && read(key(guest, origin.path))?.id === origin.id)
      move(origin.path);
    move(base);
  }
  if (path !== base || path === "/new" || path === "/import") move(path);
}

export function useRecovery<T>(session: Session, initial: T, path: string) {
  const name = key(session, path);
  const [entry, setEntry] = useState(() => read<T>(name));
  const [failed, warn] = useState(() => memory.has(name));
  useEffect(() => {
    if (!failed) return;
    const warnOnLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warnOnLeave);
    return () => window.removeEventListener("beforeunload", warnOnLeave);
  }, [failed]);
  function set(value: T) {
    const next = { id: crypto.randomUUID(), value };
    setEntry(next);
    warn(!write(name, next));
  }
  function discard() {
    clearRecovery(session, entry && { path, id: entry.id });
    setEntry(undefined);
    warn(false);
  }
  return {
    discard,
    value: entry?.value ?? initial,
    set,
    recovery: entry ? { path, id: entry.id } : undefined,
    notice: (reset: () => void) =>
      entry && (
        <Notice
          failed={failed}
          discard={() => {
            discard();
            reset();
          }}
        />
      ),
  };
}
function Notice({ failed, discard }: { failed: boolean; discard: () => void }) {
  const [asking, ask] = useState(false);
  return (
    <div className="fine">
      {failed ? (
        <span role="alert">
          Recovery unavailable. Reloading or signing in will lose these changes.
        </span>
      ) : (
        "Unsaved changes kept in this tab until you close it."
      )}{" "}
      {asking ? (
        <div className="confirm-discard" role="group" aria-label="Discard">
          <span>Discard them for good?</span>
          <button type="button" autoFocus onClick={() => ask(false)}>
            Keep editing
          </button>
          <button type="button" className="danger-text" onClick={discard}>
            Yes, discard
          </button>
        </div>
      ) : (
        <button className="back-link" type="button" onClick={() => ask(true)}>
          Discard changes
        </button>
      )}
    </div>
  );
}

// Work is filed under the revision it started from. When the recipe moves on,
// offer the older work instead of applying it.
export function useOlderWork<T>(
  session: Session,
  base?: string,
  revision?: number,
) {
  const [older, put] = useState(() => {
    if (!base) return;
    const prefix = key(session, base + "/");
    const names = namesWith(prefix)
      .filter((name) => Number(name.slice(prefix.length)) !== revision)
      .sort(
        (a, b) =>
          Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)),
      );
    const entry = names.map((name) => read<T>(name)).find(Boolean);
    return entry && { value: entry.value, names };
  });
  function drop() {
    older?.names.forEach((name) => write(name));
    put(undefined);
  }
  return (restore: (value: T) => void) =>
    older && (
      <div className="notice" role="status">
        <p>
          This recipe changed after you started some edits that were never
          saved. The latest version is shown here. Restoring replaces it with
          your edits in this form. Nothing is saved until you choose to.
        </p>
        <div className="choices">
          <button
            type="button"
            className="outline"
            onClick={() => {
              restore(older.value);
              drop();
            }}
          >
            Restore my edits
          </button>
          <button type="button" onClick={drop}>
            Delete my edits
          </button>
        </div>
      </div>
    );
}
export function stashWork(session: Session, path: string, recipe: Recipe) {
  write(key(session, path), { id: crypto.randomUUID(), value: recipe });
}

// Kitchen progress. Any change to the recipe starts it afresh.
export type Cooking = {
  scale: number;
  step: number;
  complete: number[];
  checked: string[];
};
const cookKey = (session: Session, path: string) =>
  key(session, path).replace("mise.work", "mise.cook");
function fingerprint(r: Recipe) {
  let hash = 0;
  for (const c of JSON.stringify(r))
    hash = (Math.imul(hash, 31) + c.codePointAt(0)!) | 0;
  return String(hash);
}
export function readCooking(
  session: Session,
  path: string,
  r: Recipe,
): Cooking | undefined {
  const entry = read<Cooking>(cookKey(session, path));
  if (entry?.id !== fingerprint(r)) return;
  const { scale, step, complete, checked } = entry.value;
  if (
    scale >= 0.001 &&
    scale <= 100 &&
    r.steps[step] &&
    Array.isArray(complete) &&
    complete.every((n) => r.steps[n]) &&
    Array.isArray(checked)
  )
    return entry.value;
}
export function writeCooking(
  session: Session,
  path: string,
  r: Recipe,
  value: Cooking,
) {
  const idle =
    value.scale === 1 &&
    !value.step &&
    !value.complete.length &&
    !value.checked.length;
  write(
    cookKey(session, path),
    idle ? undefined : { id: fingerprint(r), value },
  );
}

// Saving an older preview must never erase a newer edit.
export function clearRecovery(session: Session, recovery?: Recovery) {
  if (!recovery) return;
  const name = key(session, recovery.path);
  if (read(name)?.id === recovery.id) write(name);
}

// A deleted recipe must not leave its edits or progress behind in this tab.
export function forgetDraft(session: Session, id: string) {
  const path = "/draft/" + id;
  for (const prefix of [key(session, path), cookKey(session, path)])
    namesWith(prefix).forEach((name) => write(name));
}

export function rememberPreview(session: Session, path: string, doc: Document) {
  return write(key(session, path), { id: crypto.randomUUID(), value: doc });
}
export function forgetPreview(session: Session, path: string) {
  if (path.startsWith("/preview/")) write(key(session, path));
}
export function restorePreview(session: Session, path: string) {
  const doc = read<Document>(key(session, path))?.value;
  if (!doc?.recipe) return;
  const result = readRecipe(JSON.stringify(doc.recipe), false);
  if (result.ok)
    return { ...doc, recipe: result.recipe, warnings: result.warnings };
}
