-- Initial schema: matrices (boards) and their tasks. `position` keeps the app's ordering.
CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL,
  q INTEGER NOT NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  dur INTEGER NOT NULL,
  done INTEGER NOT NULL,
  created INTEGER NOT NULL,
  position INTEGER NOT NULL
);
