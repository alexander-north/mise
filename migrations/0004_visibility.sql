-- Keep the same public URL and heart history when the owner restores visibility.
ALTER TABLE publications ADD COLUMN visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1));
ALTER TABLE public_authors ADD COLUMN display_name TEXT;
UPDATE public_authors SET display_name=(
 SELECT p.byline FROM recipes r JOIN publications p ON p.recipe_id=r.id
 WHERE r.owner_id=public_authors.owner_id ORDER BY p.published_at DESC,p.slug LIMIT 1
);
