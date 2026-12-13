import { useState, useEffect } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Plus, ArrowUpRight, Heart, ArrowLeft } from "lucide-react";
import { api, message, type Session, type Draft } from "./notebook";
import { recipePath } from "./paths";
import { Brand, Profile, loginHref } from "./Navigation";
type Card = Draft & {
  title: string;
  steps: number;
  hearts: number;
  description?: string;
  authorId?: string;
  demo?: number;
};
export function Home({ session }: { session: Session }) {
  const [params, set] = useSearchParams();
  const { author } = useParams();
  const mine =
    !author &&
    (params.get("view") ? params.get("view") === "mine" : session.signedIn);
  const [error, fail] = useState("");
  const [page, load] = useState(0);
  const [cards, put] = useState<Card[]>();
  const [more, setMore] = useState(false);
  useEffect(() => {
    let stale = false;
    fail("");
    if (!page) put(undefined);
    if (mine && !session.signedIn) return;
    const fetchCards = mine
      ? api<Card[]>("drafts").then((cards) => ({ cards, more: false }))
      : api<{ cards: Card[]; more: boolean }>(
          "library?offset=" +
            page * 50 +
            (author ? "&author=" + encodeURIComponent(author) : ""),
        );
    fetchCards
      .then((data) => {
        if (!stale) {
          put((before) => [...(page ? (before ?? []) : []), ...data.cards]);
          setMore(data.more);
        }
      })
      .catch((e) => {
        if (!stale) fail(message(e));
      });
    return () => {
      stale = true;
    };
  }, [session.signedIn, mine, page, author]);
  return (
    <main className="home">
      <header className="row">
        <Brand />
        <Profile session={session} />
      </header>
      {author ? (
        <div className="home-heading author-heading">
          <Link to="/?view=public" className="back-link">
            <ArrowLeft size={18} />
            Public recipes
          </Link>
          {cards?.length ? (
            <>
              <h1>{cards[0].byline}</h1>
              <p className="eyebrow">
                {cards[0].demo ? "Demo author · " : ""}Public recipes
              </p>
            </>
          ) : null}
        </div>
      ) : (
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
          <div className="tabs">
            {["My recipes", "Public recipes"].map((label, i) => (
              <button
                key={label}
                aria-pressed={mine === (i === 0)}
                onClick={() => {
                  load(0);
                  set({ view: i ? "public" : "mine" });
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      {mine && !session.signedIn ? (
        <div className="blank">
          <p>Sign in to see your private drafts and published recipes.</p>
          <a className="primary" href={loginHref(session)}>
            Sign in with North Star
          </a>
        </div>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : !cards ? (
        <p>Opening your notebook…</p>
      ) : (
        <>
          {cards.length === 0 && (
            <div className="blank">
              {author ? (
                <h2>No public recipes found</h2>
              ) : (
                <>
                  <h2>Start your collection</h2>
                  <p>
                    Create a recipe, import JSON or make a personal copy from
                    Public recipes.
                  </p>
                  <Link className="back-link" to="/?view=public">
                    Browse public recipes
                  </Link>
                </>
              )}
            </div>
          )}
          <div className="cards">
            {cards.map((card) => (
              <article key={card.id ?? card.slug} className="recipe-card">
                <div className="row">
                  <span className="eyebrow">
                    {mine
                      ? !card.slug
                        ? "Private draft"
                        : card.revision === card.live
                          ? "Published"
                          : "Unpublished changes"
                      : (card.demo ? "Demo · " : "") +
                        card.steps +
                        (card.steps === 1 ? " step" : " steps")}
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
                      <Link
                        className="author-link"
                        to={"/author/" + card.authorId}
                      >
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
          {more && (
            <button
              onClick={() => {
                setMore(false);
                load(page + 1);
              }}
            >
              Show more
            </button>
          )}
        </>
      )}
    </main>
  );
}
