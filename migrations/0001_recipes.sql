CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  draft TEXT NOT NULL CHECK (json_valid(draft)),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX recipes_by_owner ON recipes(owner_id, updated_at DESC);
CREATE TABLE publications (
  slug TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL UNIQUE REFERENCES recipes(id),
  document TEXT NOT NULL CHECK (json_valid(document)),
  revision INTEGER NOT NULL,
  published_at INTEGER NOT NULL DEFAULT (unixepoch())
);
