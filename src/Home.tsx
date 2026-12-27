import { useState, useEffect, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Plus, ArrowUpRight, Heart, ArrowLeft } from "lucide-react";
import { api, expired, type Session, type Draft } from "./notebook";
import { recipePath } from "./paths";
import { Brand, Profile, SignIn } from "./Navigation";
import { Problem } from "./Problem";
import { useTitle } from "./title";
type Card = Draft & {
  title: string;
  steps: number;
  hearts: number;
  description?: string;
  authorId?: string;
};
const views = {
  mine: "My recipes",
  public: "Public recipes",
  hearted: "Hearted",
};
type View = keyof typeof views;
export function Home({ session }: { session: Session }) {
  const [params, set] = useSearchParams();
  const { author } = useParams();
  const asked = params.get("view");
  const view: View = author
    ? "public"
    : asked === "mine" || asked === "hearted"
      ? asked
      : asked || !session.signedIn
        ? "public"
        : "mine";
  useTitle(author ? undefined : views[view]);
  return (
    <main className="home">
      <header className="row">
        <Brand />
        <Profile session={session} />
      </header>
      {!author && (
        <>
          <div className="home-heading">
            <div className="eyebrow">Kitchen notebook</div>
            <div className="row">
              <h1>Recipes</h1>
              <Link className="primary new-recipe" to="/new">
                <Plus />
                New recipe
              </Link>
            </div>
          </div>
          <div className="tabs home-tabs">
            {(Object.keys(views) as View[])
              .filter((name) => name !== "hearted" || session.signedIn)
              .map((name) => (
                <button
                  key={name}
                  aria-pressed={view === name}
                  onClick={() => set({ view: name })}
                >
                  {views[name]}
                </button>
              ))}
          </div>
        </>
      )}
      {view !== "public" && !session.signedIn ? (
        <div className="blank">
          {session.login && <p>Sign in to see your recipes.</p>}
          <SignIn session={session}>
            Accounts are not set up on this copy of Mise. Public recipes are
            open to everyone.
          </SignIn>
        </div>
      ) : (
        <Shelf key={view} view={view} author={author} />
      )}
      <nav className="mise-info" aria-label="About Mise">
        <a href="/support">Support</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
      </nav>
    </main>
  );
}
function Shelf({ view, author }: { view: View; author?: string }) {
  const [params, set] = useSearchParams();
  const query = params.get("q") ?? "";
  const mine = view === "mine";
  const [typed, type] = useState(query);
  const [byTitle, sort] = useState(false);
  const [cards, put] = useState<Card[]>();
  const [more, setMore] = useState(false);
  const [page, turn] = useState(0);
  const [busy, wait] = useState(true);
  const [error, fail] = useState<unknown>();
  // Only the latest request may change the page.
  const latest = useRef(0);
  const written = useRef(query);
  async function load(page: number) {
    const request = ++latest.current;
    fail(undefined);
    wait(true);
    try {
      const data = mine
        ? { cards: await api<Card[]>("drafts"), more: false }
        : await api<{ cards: Card[]; more: boolean }>(
            (view === "hearted" ? "hearted" : "library") +
              "?" +
              new URLSearchParams({
                offset: String(page * 50),
                q: query,
                ...(author ? { author } : {}),
              }),
          );
      if (request !== latest.current) return;
      put((before) => [...(page ? (before ?? []) : []), ...data.cards]);
      setMore(data.more);
      turn(page);
    } catch (e) {
      if (request === latest.current) fail(e);
    }
    if (request === latest.current) wait(false);
  }
  // My recipes arrive in full, so they are filtered here.
  useEffect(() => {
    void load(0);
    return () => {
      latest.current++;
    };
  }, [mine ? "" : query, author]);
  // Keep the search in the address so Back returns to the same results.
  useEffect(() => {
    if (typed.trim() === query) return;
    const timer = setTimeout(() => {
      written.current = typed.trim();
      const next = new URLSearchParams(params);
      if (written.current) next.set("q", written.current);
      else next.delete("q");
      if (!author) next.set("view", view);
      set(next, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    if (query !== written.current) {
      written.current = query;
      type(query);
    }
  }, [query]);
  const name = author && cards?.[0]?.byline;
  const [heading, remember] = useState("");
  if (name && name !== heading) remember(name);
  useTitle(author ? heading && heading + " recipes" : views[view]);
  const words = typed.trim().toLowerCase();
  const shown =
    mine && cards
      ? cards.filter((card) =>
          (card.title + "\n" + (card.description ?? ""))
            .toLowerCase()
            .includes(words),
        )
      : cards;
  if (mine && byTitle) shown?.sort((a, b) => a.title.localeCompare(b.title));
  const searching = mine ? words : query;
  return (
    <>
      {author && (
        <div className="home-heading author-heading">
          <Link to="/?view=public" className="back-link">
            <ArrowLeft size={18} />
            Public recipes
          </Link>
          {heading && <h1>{heading} recipes</h1>}
        </div>
      )}
      {(searching || typed || (cards?.length ?? 0) > 1) && (
        <div className="search">
          <input
            type="search"
            aria-label="Search recipes"
            placeholder="Search recipes"
            maxLength={80}
            value={typed}
            onChange={(e) => type(e.target.value)}
          />
          {mine && (
            <select
              aria-label="Sort recipes"
              value={byTitle ? "title" : "recent"}
              onChange={(e) => sort(e.target.value === "title")}
            >
              <option value="recent">Recent</option>
              <option value="title">A–Z</option>
            </select>
          )}
        </div>
      )}
      <p className="sr-only" role="status">
        {searching && shown && !busy
          ? shown.length +
            (more ? " or more" : "") +
            (shown.length === 1 ? " recipe found" : " recipes found")
          : ""}
      </p>
      {!shown && !error && <p>Opening your notebook…</p>}
      {shown?.length === 0 && !error && (
        <div className="blank">
          {searching ? (
            <>
              <h2>No matches</h2>
              <p>Nothing here has “{searching}” in its title or description.</p>
              <button className="outline" onClick={() => type("")}>
                Clear search
              </button>
            </>
          ) : author ? (
            <h2>No public recipes found</h2>
          ) : view === "hearted" ? (
            <>
              <h2>No hearted recipes yet</h2>
              <p>
                Give a public recipe a heart to find it here again. Recipes
                their authors take private leave this list.
              </p>
              <Link className="back-link" to="/?view=public">
                Browse public recipes
              </Link>
            </>
          ) : (
            <>
              <h2>Start your collection</h2>
              <p>
                Create a recipe, import JSON or make a personal copy from Public
                recipes.
              </p>
              <Link className="back-link" to="/?view=public">
                Browse public recipes
              </Link>
            </>
          )}
        </div>
      )}
      <div className="cards">
        {shown?.map((card) => (
          <article key={card.id ?? card.slug} className="recipe-card">
            <div className="row">
              <span className="eyebrow">
                {mine
                  ? !card.slug
                    ? "Private"
                    : card.revision === card.live
                      ? "Public"
                      : "Unpublished changes"
                  : card.steps + (card.steps === 1 ? " step" : " steps")}
              </span>
              <ArrowUpRight size={19} />
            </div>
            <h2>
              <Link
                to={recipePath(
                  mine ? "draft" : "r",
                  mine ? card.id : card.slug!,
                  card.title,
                )}
              >
                {card.title}
              </Link>
            </h2>
            {card.description && <p>{card.description}</p>}
            <div className="card-bottom row">
              <span>
                By{" "}
                {mine ? (
                  "you"
                ) : (
                  <Link className="author-link" to={"/author/" + card.authorId}>
                    {card.byline}
                  </Link>
                )}
              </span>
              {card.slug && (
                <span>
                  <Heart size={17} />
                  {card.hearts}
                </span>
              )}
            </div>
          </article>
        ))}
      </div>
      {!!error && (
        <div className="error load-error" role="alert">
          <Problem error={error} />
          {!expired(error) && (
            <button
              className="outline"
              onClick={() => load(cards && more ? page + 1 : 0)}
            >
              Try again
            </button>
          )}
        </div>
      )}
      {more && !error && (
        <button disabled={busy} onClick={() => load(page + 1)}>
          {busy ? "Loading…" : "Show more"}
        </button>
      )}
    </>
  );
}
