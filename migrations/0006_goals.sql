-- Goals with ordered stages, and the task fields that link tasks to them and make practice repeat.
CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL,
  title TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  target_date TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE stages (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL,
  title TEXT NOT NULL,
  position INTEGER NOT NULL
);

ALTER TABLE tasks ADD COLUMN goal_id TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN stage_id TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN repeat TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN done_count INTEGER NOT NULL DEFAULT 0;
