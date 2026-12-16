-- Opt-in task progress: a status ('' means not tracked) and, for blocked tasks, why.
ALTER TABLE tasks ADD COLUMN status TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN blocked_reason TEXT NOT NULL DEFAULT '';
