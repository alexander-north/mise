import { useState } from "react";
import { useNavigate } from "react-router";
import {
  api,
  expired,
  message,
  missing,
  saveDraft,
  type Draft,
  type Session,
} from "./notebook";
import type { Recipe } from "./recipe";
import { recipePath } from "./paths";
import { beforeLogin, loginHref, stashWork } from "./recovery";

export function Problem({ error }: { error: unknown }) {
  if (!expired(error)) return <p>{message(error)}</p>;
  return (
    <p>
      Your sign-in has ended.{" "}
      <a href={loginHref()} onClick={beforeLogin}>
        Sign in again
      </a>{" "}
      to continue. Unsaved edits stay in this tab.
    </p>
  );
}

// Someone saved this recipe elsewhere first. Never overwrite it from here.
export function Conflict({
  recipe,
  draft,
  session,
  units,
  saved,
}: {
  recipe: Recipe;
  draft: Draft;
  session: Session;
  units?: Record<string, string>;
  saved: (d: Draft, warning: string) => void;
}) {
  const navigate = useNavigate();
  const [busy, wait] = useState(false);
  const [error, fail] = useState<unknown>();
  return (
    <div className="conflict">
      <p>
        This recipe was changed or deleted elsewhere, so your edits were not
        saved. They are still in this tab.
      </p>
      <div className="choices">
        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={async () => {
            wait(true);
            try {
              await api("drafts/" + draft.id);
              stashWork(
                session,
                "/draft/" + draft.id + "/edit/" + draft.revision,
                recipe,
              );
              navigate(recipePath("draft", draft.id, recipe.title) + "/edit");
            } catch (e) {
              fail(
                missing(e)
                  ? Error(
                      "It was deleted elsewhere. Save yours as a new recipe.",
                    )
                  : e,
              );
              wait(false);
            }
          }}
        >
          Open latest version
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            wait(true);
            try {
              const copy = await saveDraft(recipe, undefined, units);
              saved(copy.saved, copy.warning);
            } catch (e) {
              fail(e);
              wait(false);
            }
          }}
        >
          Save mine as a new recipe
        </button>
      </div>
      {!!error && <Problem error={error} />}
    </div>
  );
}
