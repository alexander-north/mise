import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  ClipboardPaste,
  LogIn,
  LogOut,
  Plus,
  UserRound,
  ArrowLeft,
} from "lucide-react";
import { Link, useLocation } from "react-router";
import type { Session, Document } from "./notebook";
import { Editor } from "./Editor";
import { ImportRecipe } from "./ImportRecipe";
export function Brand() {
  return (
    <Link to="/" className="brand">
      <BookOpen strokeWidth={1.8} size={28} />
      Mise
    </Link>
  );
}
export function loginHref(session: Session) {
  return session.login
    ? "/auth/login?returnTo=" +
        encodeURIComponent(location.pathname + location.search)
    : "https://mise.northstarsoftware.com";
}
export function Profile({
  session,
  beforeLogin,
}: {
  session: Session;
  beforeLogin?: () => void;
}) {
  const [open, set] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { key } = useLocation();
  useEffect(() => set(false), [key]);
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) set(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        set(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="profile" ref={root}>
      <button
        ref={trigger}
        aria-label="Account"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        <UserRound />
      </button>
      {open && (
        <div className="profile-panel">
          {session.signedIn && (
            <strong>{session.name || "Your account"}</strong>
          )}
          <Link to="/?view=mine">
            <BookOpen />
            My recipes
          </Link>
          <Link to="/new">
            <Plus />
            New recipe
          </Link>
          <Link to="/import">
            <ClipboardPaste />
            Import
          </Link>
          {session.signedIn ? (
            <form method="post" action="/auth/logout">
              <button>
                <LogOut />
                Sign out
              </button>
            </form>
          ) : (
            <a href={loginHref(session)} onClick={beforeLogin}>
              <LogIn />
              {session.login ? "Sign in" : "Open main site"}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
export function WritingPage({
  session,
  title,
  back,
  children,
}: {
  session: Session;
  title: string;
  back: string;
  children: ReactNode;
}) {
  return (
    <main>
      <header className="row">
        <Brand />
        <Profile session={session} />
      </header>
      <section className="writing">
        <Link className="back-link" to={back}>
          <ArrowLeft size={18} />
          {back === "/" ? "Recipes" : "Back to recipe"}
        </Link>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}
export function Create({
  session,
  preview,
  manual,
}: {
  session: Session;
  preview: (d: Document) => void;
  manual?: boolean;
}) {
  const [text, edit] = useState("");
  function apply(recipe: Document["recipe"], warnings: string[]) {
    preview({ recipe, warnings, dirty: true });
  }
  return (
    <WritingPage
      session={session}
      title={manual ? "New recipe" : "Import recipe"}
      back="/"
    >
      {manual ? (
        <Editor apply={apply} />
      ) : (
        <>
          <ImportRecipe text={text} edit={edit} preview={apply} />
          <Link className="back-link" to="/new">
            Enter manually
          </Link>
        </>
      )}
    </WritingPage>
  );
}
