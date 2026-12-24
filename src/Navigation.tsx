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
import { api, message, type Session, type Document } from "./notebook";
import { beforeLogin, loginHref, type Recovery } from "./recovery";
import { useTitle } from "./title";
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
export function Sheet({ children }: { children: ReactNode }) {
  useTitle();
  return <div className="sheet">{children}</div>;
}
// Copies of Mise without an identity provider have nowhere to sign in.
export function SignIn({
  session,
  children,
}: {
  session: Session;
  children?: ReactNode;
}) {
  return session.login ? (
    <a className="primary" href={loginHref()}>
      Sign in
    </a>
  ) : (
    <p>{children ?? "Accounts are not set up on this copy of Mise."}</p>
  );
}
export function Profile({ session }: { session: Session }) {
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
      <div className="profile-panel" inert={!open}>
        {session.signedIn && (
          <>
            <strong>{session.name || "Your account"}</strong>
            <Link to="/profile">
              <UserRound />
              My profile
            </Link>
          </>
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
          session.login && (
            <a href={loginHref()} onClick={beforeLogin}>
              <LogIn />
              Sign in
            </a>
          )
        )}
      </div>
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
  useTitle(title);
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
export function MyProfile({
  session,
  rename,
}: {
  session: Session;
  rename: (name: string) => void;
}) {
  const [name, set] = useState(session.name ?? "");
  const [status, tell] = useState("");
  const [busy, wait] = useState(false);
  return (
    <WritingPage session={session} title="My profile" back="/">
      {session.signedIn ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            wait(true);
            tell("");
            try {
              const data = await api<{ name: string }>("profile", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name }),
              });
              set(data.name);
              rename(data.name);
              tell("Name saved.");
            } catch (e) {
              tell(message(e));
            } finally {
              wait(false);
            }
          }}
        >
          <label>
            Display name
            <input
              required
              maxLength={64}
              value={name}
              disabled={busy}
              onChange={(e) => {
                set(e.target.value);
                tell("");
              }}
            />
          </label>
          <p>This name appears on all your public recipes.</p>
          <div className="actions">
            <button className="primary" disabled={busy || !name.trim()}>
              Save
            </button>
            <span role="status">{status}</span>
          </div>
        </form>
      ) : (
        <SignIn session={session} />
      )}
    </WritingPage>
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
  function apply(
    recipe: Document["recipe"],
    warnings: string[],
    recovery?: Recovery,
  ) {
    preview({ recipe, warnings, dirty: true, recovery });
  }
  if (manual)
    return (
      <main>
        <header className="row">
          <Brand />
          <Profile session={session} />
        </header>
        <Editor session={session} apply={apply} back="/" />
      </main>
    );
  return (
    <WritingPage session={session} title="Import recipe" back="/">
      <ImportRecipe session={session} preview={apply} />
      <Link className="back-link" to="/new">
        Enter manually
      </Link>
    </WritingPage>
  );
}
