ALTER TABLE publications ADD COLUMN byline TEXT NOT NULL DEFAULT 'Mise cook';
CREATE INDEX publications_by_date ON publications(published_at DESC,slug);
CREATE TABLE hearts (
  recipe_key TEXT NOT NULL,
  reader TEXT NOT NULL,
  PRIMARY KEY (recipe_key,reader)
);
CREATE TABLE unit_choices (
  reader TEXT NOT NULL,
  recipe_key TEXT NOT NULL,
  ingredient TEXT NOT NULL,
  unit TEXT NOT NULL,
  PRIMARY KEY (reader,recipe_key,ingredient)
);
