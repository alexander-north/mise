import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Recipe } from "./recipe";
export type Session = { signedIn: boolean; login: boolean; name?: string };
export type Draft = {
  id: string;
  revision: number;
  slug?: string;
  live?: number;
};
export type Document = {
  recipe: Recipe;
  warnings: string[];
  draft?: Draft;
  source?: string;
  dirty?: boolean;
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
              href={redirect ? "/auth/login?returnTo=/preview" : "/auth/login"}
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
            to={"/draft/" + d.id}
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
  doc,
  session,
  update,
  saveCopy,
  openAccount,
}: {
  doc: Document;
  session: Session;
  update: (d: Draft) => void;
  saveCopy: () => void;
  openAccount: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [publish, setPublish] = useState(false);
  const [copied, setCopied] = useState(false);
  const { draft, recipe, dirty } = doc;
  async function commit(makePublic: boolean) {
    setBusy(true);
    setStatus("");
    try {
      if (makePublic && draft && !dirty) {
        const { slug } = await api<{ slug: string }>(
          "drafts/" + draft.id + "/publish",
          { method: "POST", headers: { "If-Match": String(draft.revision) } },
        );
        update({ ...draft, slug, live: draft.revision });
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
        update({ ...draft, ...data });
      }
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (doc.source)
    return (
      <div className="actions">
        <button className="outline" onClick={saveCopy}>
          Make a private copy
        </button>
      </div>
    );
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
                  Anyone with the link can read and copy this recipe.{" "}
                  {draft.slug
                    ? "This will update the existing public link."
                    : ""}
                </p>
                <div className="row">
                  <button onClick={() => setPublish(false)}>Cancel</button>
                  <button
                    className="primary"
                    disabled={busy}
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
        <>
          <Link to={"/r/" + draft.slug}>View public recipe</Link>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  location.origin + "/r/" + draft.slug,
                );
                setCopied(true);
              } catch {
                setStatus("Open the public recipe to copy its URL.");
              }
            }}
          >
            {copied ? "Link copied" : "Copy link"}
          </button>
        </>
      )}
      {status && <p role="alert">{status}</p>}
    </div>
  );
}
