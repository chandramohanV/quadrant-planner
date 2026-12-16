-- When a task was completed (epoch ms); 0 means not done or unknown.
ALTER TABLE tasks ADD COLUMN done_at INTEGER NOT NULL DEFAULT 0;
