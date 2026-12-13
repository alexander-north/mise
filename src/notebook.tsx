import { Fold } from "./Motion";
import { available } from "./units";
import { recipePath } from "./paths";
import { useState } from "react";
import { Link } from "react-router";
import type { Recipe } from "./recipe";
import type { Recovery } from "./recovery";
export type Session = {
  workspace?: string;
  hosted?: boolean;
  signedIn: boolean;
  login: boolean;
  name?: string;
};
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
  recovery?: Recovery;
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
export async function saveDraft(
  recipe: Recipe,
  draft?: Draft,
  units: Record<string, string> = {},
) {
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
      .filter(
        (i) => Object.hasOwn(units, i.id) && available(i).includes(units[i.id]),
      )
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
      warning = "Your recipe was saved. Some unit choices could not be saved.";
    }
  return { saved: { ...draft, ...data }, warning };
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
  const { draft, recipe, dirty } = doc;
  async function commit(action: "save" | "public" | "private") {
    setBusy(true);
    setStatus("");
    try {
      if (action === "save") {
        const { saved, warning } = await saveDraft(recipe, draft, units);
        update(saved, false, warning);
      } else if (draft && !dirty) {
        const { slug } = await api<{ slug?: string }>(
          "drafts/" + draft.id + "/publish",
          {
            method: action === "public" ? "POST" : "DELETE",
            body: action === "public" ? session.name : undefined,
            headers: {
              "If-Match": String(draft.revision),
              ...(action === "public" && draft.slug
                ? { "X-Mise-Update": "1" }
                : {}),
            },
          },
        );
        update({
          ...draft,
          slug,
          live: slug ? draft.revision : undefined,
          publishedTitle: slug ? recipe.title : undefined,
        });
        setPublish(false);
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
          onClick={() => commit("save")}
        >
          Save
        </button>
      ) : (
        <>
          <button
            className="visibility"
            role="switch"
            aria-label="Public recipe"
            aria-checked={!!draft.slug}
            disabled={busy}
            onClick={() =>
              draft.slug ? commit("private") : setPublish(!publish)
            }
          >
            <span aria-hidden="true" />
            {draft.slug ? "Public" : "Private"}
          </button>
          {draft.slug && draft.live !== draft.revision && !publish && (
            <button className="outline" onClick={() => setPublish(true)}>
              Update public version
            </button>
          )}
          <Fold>
            {publish && (
              <div className="confirm-public">
                <p>
                  Anyone can read and copy this{" "}
                  {draft.slug ? "version" : "recipe"} under the name{" "}
                  <strong>{session.name}</strong>.
                </p>
                <div className="row">
                  <button disabled={busy} onClick={() => setPublish(false)}>
                    Cancel
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => commit("public")}
                  >
                    {draft.slug ? "Confirm update" : "Make public"}
                  </button>
                </div>
              </div>
            )}
          </Fold>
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
