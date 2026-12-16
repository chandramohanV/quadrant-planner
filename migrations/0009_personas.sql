-- Work and Personal personas: each matrix belongs to one, and each persona has its own reminder window.
ALTER TABLE boards ADD COLUMN persona TEXT NOT NULL DEFAULT 'personal';

CREATE TABLE personas (
  id TEXT PRIMARY KEY,
  remind_from TEXT NOT NULL DEFAULT '',
  remind_to TEXT NOT NULL DEFAULT '',
  remind_days TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6',
  default_board_id TEXT NOT NULL DEFAULT ''
);

INSERT INTO personas (id) VALUES ('work'), ('personal');
