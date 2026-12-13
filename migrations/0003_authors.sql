-- Public identifiers do not reveal the issuer/subject pair used for sign-in.
CREATE TABLE public_authors (
 owner_id TEXT PRIMARY KEY,
 public_id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(8)))),
 demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0,1))
);
INSERT INTO public_authors (owner_id)
SELECT DISTINCT r.owner_id FROM recipes r JOIN publications p ON p.recipe_id=r.id;
CREATE TRIGGER published_author AFTER INSERT ON publications
BEGIN
 INSERT INTO public_authors (owner_id)
 SELECT owner_id FROM recipes WHERE id=NEW.recipe_id
 ON CONFLICT(owner_id) DO NOTHING;
END;
