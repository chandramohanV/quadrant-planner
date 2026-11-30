-- Reminders at an exact local moment ("YYYY-MM-DDTHH:MM"), used instead of the lead time when set.
ALTER TABLE tasks ADD COLUMN remind_at TEXT NOT NULL DEFAULT '';
