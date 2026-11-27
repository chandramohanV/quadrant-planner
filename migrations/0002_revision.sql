-- Single-row revision counter: every save bumps it, and a save based on an older revision is refused.
CREATE TABLE meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  rev INTEGER NOT NULL
);
INSERT INTO meta (id, rev) VALUES (1, 0);
