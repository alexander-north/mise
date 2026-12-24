-- Reserve a provider call before dispatch. Store neither source nor extracted content.
CREATE TABLE import_reservations (
  owner_id TEXT NOT NULL,
  day TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  PRIMARY KEY(owner_id, day, fingerprint)
) WITHOUT ROWID;
