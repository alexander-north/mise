-- One row per writer and one aggregate. No per-request events or IPs.
CREATE TABLE mise_writer_usage (
  owner TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  used INTEGER NOT NULL CHECK (used BETWEEN 1 AND 500)
);

CREATE TABLE mise_usage (
  id INTEGER PRIMARY KEY CHECK (id=1),
  day TEXT NOT NULL,
  used INTEGER NOT NULL CHECK (used BETWEEN 0 AND 5000),
  writer TEXT,
  cost INTEGER
);
INSERT INTO mise_usage(id,day,used) VALUES (1,date('now'),0);

-- Updating both counters in a single statement prevents concurrent overspend.
CREATE TRIGGER mise_charge_writer AFTER UPDATE OF writer ON mise_usage
BEGIN
  INSERT INTO mise_writer_usage(owner,day,used)
  VALUES(NEW.writer,NEW.day,NEW.cost)
  ON CONFLICT(owner) DO UPDATE SET
    used=CASE WHEN day=excluded.day THEN used+excluded.used ELSE excluded.used END,
    day=excluded.day;
END;
