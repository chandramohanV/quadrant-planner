-- Reminders: per-task channels and lead time, phone push subscriptions, and which reminders were already sent.
-- The two new tables sit outside the revisioned state, so writing them never makes the app refuse an edit.
ALTER TABLE tasks ADD COLUMN remind_by TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN remind_before INTEGER NOT NULL DEFAULT 60;

CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created INTEGER NOT NULL
);

CREATE TABLE reminders_sent (
  task_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  due_key TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, channel, due_key)
);
