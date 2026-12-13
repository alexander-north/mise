import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import {
  BookOpen,
  Heart,
  Plus,
  ClipboardPaste,
  UserRound,
  ArrowUpRight,
} from "lucide-react";
import {
  type Session,
  type Document,
  type Draft,
  Notebook,
  api,
  message,
} from "./notebook";
import { Editor } from "./Editor";
import { ImportRecipe } from "./ImportRecipe";
import { recipePath } from "./paths";
import { Modal } from "./Modal";
type Card = Draft & {
  title: string;
  steps: number;
  hearts: number;
  description?: string;
};
export function Brand() {
  return (
    <Link to="/" className="brand">
      <BookOpen strokeWidth={1.8} size={28} />
      Mise
    </Link>
  );
}
export function Home({
  session,
  preview,
}: {
  session: Session;
  preview: (d: Document) => void;
}) {
  const [params, set] = useSearchParams();
  const mine = params.get("view")
    ? params.get("view") === "mine"
    : session.signedIn;
  const [modal, show] = useState("");
  const [text, edit] = useState("");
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
      : api<{ cards: Card[]; more: boolean }>("library?offset=" + page * 50);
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
  }, [session.signedIn, mine, page]);
  const apply = (recipe: Document["recipe"], warnings: string[]) =>
    preview({ recipe, warnings, dirty: true });
  return (
    <main className="home">
      <header className="row">
        <Brand />
        <nav>
          <button onClick={() => show("Paste recipe JSON")}>
            <ClipboardPaste />
            Import
          </button>
          <button aria-label="Account" onClick={() => show("Account")}>
            <UserRound />
          </button>
        </nav>
      </header>
      <div className="home-heading">
        <div className="eyebrow">Kitchen notebook</div>
        <div className="row">
          <h1>Recipes</h1>
          <button className="primary" onClick={() => show("New recipe")}>
            <Plus />
            New recipe
          </button>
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
      {mine && !session.signedIn ? (
        <div className="blank">
          <p>Sign in to see your private drafts and published recipes.</p>
          <a className="primary" href="/auth/login?returnTo=/?view=mine">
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
              <h2>Start your collection</h2>
              <p>
                Create a recipe, import JSON or make a private copy from Public
                recipes.
              </p>
              <button
                className="outline"
                onClick={() => set({ view: "public" })}
              >
                Browse public recipes
              </button>
            </div>
          )}
          <div className="cards">
            {cards.map((card) => (
              <Link
                key={card.id ?? card.slug}
                to={recipePath(
                  mine ? "draft" : "r",
                  mine ? card.id : card.slug!,
                  card.title,
                )}
                className="recipe-card"
              >
                <div className="row">
                  <span className="eyebrow">
                    {mine
                      ? !card.slug
                        ? "Private draft"
                        : card.revision === card.live
                          ? "Published"
                          : "Unpublished changes"
                      : card.steps + " steps"}
                  </span>
                  <ArrowUpRight size={19} />
                </div>
                <h2>{card.title}</h2>
                {card.description && <p>{card.description}</p>}
                <div className="card-bottom row">
                  <span>By {mine ? "you" : card.byline}</span>
                  {card.slug && (
                    <span>
                      <Heart size={17} />
                      {card.hearts}
                    </span>
                  )}
                </div>
              </Link>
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
      {modal && (
        <Modal title={modal} close={() => show("")}>
          {modal === "Account" ? (
            <Notebook session={session} close={() => show("")} />
          ) : modal === "New recipe" ? (
            <Editor apply={apply} />
          ) : (
            <>
              <ImportRecipe text={text} edit={edit} preview={apply} />
              <button className="wide" onClick={() => show("New recipe")}>
                Enter manually
              </button>
            </>
          )}
        </Modal>
      )}
    </main>
  );
}
