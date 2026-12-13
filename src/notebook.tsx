import { recipePath } from "./paths";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Recipe } from "./recipe";
export type Session = { signedIn: boolean; login: boolean; name?: string };
export type Draft = {
  id: string;
  revision: number;
  slug?: string;
  live?: number;
  publishedTitle?: string;
  byline?: string;
};
export type Document = {
  recipe: Recipe;
  warnings: string[];
  draft?: Draft;
  source?: string;
  dirty?: boolean;
  initialUnits?: Record<string, string>;
};
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch("/api/" + path, options);
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw Error(data.error ?? "Please try again.");
  return data;
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Please try again.";
export function Notebook({
  session,
  close,
  redirect,
}: {
  session: Session;
  close: () => void;
  redirect?: () => void;
}) {
  const [list, setList] = useState<(Draft & { title: string })[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (session.signedIn)
      api<(Draft & { title: string })[]>("drafts")
        .then(setList)
        .catch((e) => setError(message(e)));
  }, [session.signedIn]);
  if (!session.signedIn)
    return (
      <div className="account">
        <p>
          Sign in to keep private drafts and publish recipes when you’re ready.
        </p>
        {session.login ? (
          <>
            {redirect && (
              <p>
                Your preview will stay in this tab through sign-in. Save it when
                you return.
              </p>
            )}
            <a
              className="primary"
              onClick={redirect}
              href={
                "/auth/login?returnTo=" +
                encodeURIComponent(location.pathname + location.search)
              }
            >
              Sign in with North Star
            </a>
          </>
        ) : (
          <a className="primary" href="https://mise.northstarsoftware.com">
            Open Mise on the main site
          </a>
        )}
      </div>
    );
  return (
    <div className="account">
      <p>Signed in{session.name ? " as " + session.name : ""}</p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !list ? (
        <p>Loading…</p>
      ) : list.length === 0 ? (
        <p>Use Import to add your first recipe.</p>
      ) : (
        list.map((d) => (
          <Link
            className="entry"
            onClick={close}
            key={d.id}
            to={recipePath("draft", d.id, d.title)}
          >
            {d.title}
            <small>
              {!d.slug
                ? "Private draft"
                : d.revision === d.live
                  ? "Published"
                  : "Unpublished changes"}
            </small>
          </Link>
        ))
      )}
      <form method="post" action="/auth/logout">
        <button className="outline">Sign out</button>
      </form>
    </div>
  );
}
export function DraftActions({
  units,
  doc,
  session,
  update,

  openAccount,
}: {
  doc: Document;
  session: Session;
  units: Record<string, string>;
  update: (d: Draft, copy?: boolean, warning?: string) => void;

  openAccount: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [publish, setPublish] = useState(false);
  const [byline, name] = useState(
    doc.draft?.byline ||
      (session.name && !session.name.includes("@")
        ? session.name
        : "Mise cook"),
  );
  const { draft, recipe, dirty } = doc;
  async function commit(makePublic: boolean) {
    setBusy(true);
    setStatus("");
    try {
      if (makePublic && draft && !dirty) {
        const { slug } = await api<{ slug: string }>(
          "drafts/" + draft.id + "/publish",
          {
            method: "POST",
            body: byline,
            headers: { "If-Match": String(draft.revision) },
          },
        );
        update({
          ...draft,
          slug,
          live: draft.revision,
          publishedTitle: recipe.title,
        });
        setPublish(false);
      } else {
        const data = await api<Draft>("drafts/" + (draft?.id ?? "new"), {
          method: "PUT",
          body: JSON.stringify(recipe),
          headers: {
            "Content-Type": "application/json",
            ...(draft ? { "If-Match": String(draft.revision) } : {}),
          },
        });
        let warning = "";
        const choices = Object.fromEntries(
          recipe.ingredients
            .filter((i) => Object.hasOwn(units, i.id))
            .map((i) => [i.id, units[i.id]]),
        );
        if (Object.keys(choices).length)
          try {
            await api("info/draft/" + data.id, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ units: choices }),
            });
          } catch {
            warning =
              "Your recipe was saved. Some unit choices could not be saved.";
          }
        update({ ...draft, ...data }, false, warning);
      }
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="actions">
      {!session.signedIn ? (
        <button className="outline" onClick={openAccount}>
          Sign in to save
        </button>
      ) : dirty || !draft ? (
        <button
          className="outline"
          disabled={busy}
          onClick={() => commit(false)}
        >
          Save private draft
        </button>
      ) : (
        <>
          <span>Draft saved</span>
          {draft.live !== draft.revision &&
            (!publish ? (
              <button className="outline" onClick={() => setPublish(true)}>
                {draft.slug ? "Publish changes" : "Publish"}
              </button>
            ) : (
              <div>
                <p>
                  This recipe and byline will appear in Public recipes. Anyone
                  can read and copy it.{" "}
                  {draft.slug
                    ? "This will update the existing public link."
                    : ""}
                </p>
                <label>
                  Public byline
                  <input
                    maxLength={64}
                    required
                    value={byline}
                    onChange={(e) => name(e.target.value)}
                  />
                </label>
                <div className="row">
                  <button onClick={() => setPublish(false)}>Cancel</button>
                  <button
                    className="primary"
                    disabled={busy || !byline.trim()}
                    onClick={() => commit(true)}
                  >
                    Confirm publication
                  </button>
                </div>
              </div>
            ))}
        </>
      )}
      {draft?.slug && (
        <Link
          to={recipePath("r", draft.slug, draft.publishedTitle ?? recipe.title)}
        >
          View public recipe
        </Link>
      )}
      {status && <p role="alert">{status}</p>}
    </div>
  );
}
