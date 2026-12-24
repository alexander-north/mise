import { useEffect, useState } from "react";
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

// Only the guest page that initiated sign-in may move to an account.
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
        <div className="fine">
          {failed ? (
            <span role="alert">
              Recovery unavailable. Reloading or signing in will lose these
              changes.
            </span>
          ) : (
            "Unsaved changes kept in this tab until you close it."
          )}{" "}
          <button
            className="back-link"
            type="button"
            onClick={() => {
              discard();
              reset();
            }}
          >
            Discard changes
          </button>
        </div>
      ),
  };
}

// Saving an older preview must never erase a newer edit.
export function clearRecovery(session: Session, recovery?: Recovery) {
  if (!recovery) return;
  const name = key(session, recovery.path);
  if (read(name)?.id === recovery.id) write(name);
}

// A deleted recipe must not leave its unsaved edits behind in this tab.
export function forgetDraft(session: Session, id: string) {
  const prefix = key(session, "/draft/" + id);
  try {
    for (const name of Object.keys(sessionStorage))
      if (name.startsWith(prefix)) sessionStorage.removeItem(name);
  } catch {
    /* Blocked storage holds nothing to clear. */
  }
  for (const name of [...memory.keys()])
    if (name.startsWith(prefix)) memory.delete(name);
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
  const result = readRecipe(JSON.stringify(doc.recipe));
  if (result.ok)
    return { ...doc, recipe: result.recipe, warnings: result.warnings };
}
