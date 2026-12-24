import { Fold } from "./Motion";
import { available } from "./units";
import { recipePath } from "./paths";
import { useState } from "react";
import { Link } from "react-router";
import { Trash2 } from "lucide-react";
import { Conflict, Problem } from "./Problem";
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
class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export const expired = (e: unknown) =>
  e instanceof ApiError && e.status === 401;
export const missing = (e: unknown) =>
  e instanceof ApiError && e.status === 404;
export const conflicted = (e: unknown) =>
  e instanceof ApiError && e.status === 409;
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch("/api/" + path, options).catch(() => {
    throw Error("Can’t reach Mise. Check your connection and try again.");
  });
  const data = await res.json<T & { error?: string }>().catch(() => {
    throw new ApiError(
      "Mise is having trouble right now. Try again in a moment.",
      res.status,
    );
  });
  if (!res.ok)
    throw new ApiError(data.error ?? "Please try again.", res.status);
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
  deleted,
  openAccount,
}: {
  doc: Document;
  session: Session;
  units: Record<string, string>;
  update: (d: Draft, copy?: boolean, warning?: string) => void;

  deleted: (id: string) => void;
  openAccount: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState<unknown>();
  const [publish, setPublish] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { draft, recipe, dirty } = doc;
  async function commit(action: "save" | "public" | "private") {
    setBusy(true);
    fail(undefined);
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
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function remove(draft: Draft) {
    setBusy(true);
    fail(undefined);
    try {
      await api("drafts/" + draft.id, {
        method: "DELETE",
        headers: { "If-Match": String(draft.revision) },
      });
      deleted(draft.id);
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  }
  return (
    <div className="actions">
      {!session.signedIn ? (
        session.login ? (
          <button className="outline" onClick={openAccount}>
            Sign in to save
          </button>
        ) : (
          <p>
            Accounts are not set up here. Copy the JSON to keep this recipe.
          </p>
        )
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
            onClick={() => {
              setRemoving(false);
              if (draft.slug) commit("private");
              else setPublish(!publish);
            }}
          >
            <span aria-hidden="true" />
            {draft.slug ? "Public" : "Private"}
          </button>
          {draft.slug && draft.live !== draft.revision && !publish && (
            <button className="outline" onClick={() => setPublish(true)}>
              Update public version
            </button>
          )}
          {!draft.slug && (
            <button
              className="delete-recipe"
              aria-expanded={removing}
              disabled={busy}
              onClick={() => {
                setPublish(false);
                setRemoving(!removing);
              }}
            >
              <Trash2 />
              Delete recipe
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
            {removing && !draft.slug && (
              <div className="confirm-public">
                <p>
                  This permanently deletes <strong>{recipe.title}</strong>. This
                  cannot be undone.
                </p>
                <div className="row">
                  <button disabled={busy} onClick={() => setRemoving(false)}>
                    Cancel
                  </button>
                  <button
                    className="primary danger"
                    disabled={busy}
                    onClick={() => remove(draft)}
                  >
                    Delete permanently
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
      {!!error && (
        <div role="alert">
          {dirty && draft && conflicted(error) ? (
            <Conflict
              recipe={recipe}
              draft={draft}
              session={session}
              units={units}
              saved={(d, warning) => update(d, false, warning)}
            />
          ) : (
            <Problem error={error} />
          )}
        </div>
      )}
    </div>
  );
}
