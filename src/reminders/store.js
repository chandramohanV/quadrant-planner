// D1 storage for reminders: which were already sent, and the devices subscribed to phone notifications.
// These tables sit outside the revisioned state, so writing them never makes the app refuse an edit.
import { loadState } from "../state/store.js";
import { sentKey } from "./due.js";

export function createReminderStore(db) {
  return {
    loadState: () => loadState(db),

    async sentKeys() {
      const { results } = await db.prepare("SELECT task_id, channel, due_key FROM reminders_sent").all();
      return new Set(results.map(row => sentKey(row.task_id, row.channel, row.due_key)));
    },

    // Two overlapping runs may both send; the second record must not fail the run.
    recordSent: (taskId, channel, dueKey, sentAt) => db
      .prepare("INSERT OR IGNORE INTO reminders_sent (task_id, channel, due_key, sent_at) VALUES (?, ?, ?, ?)")
      .bind(taskId, channel, dueKey, sentAt).run(),

    pruneSent: before => db.prepare("DELETE FROM reminders_sent WHERE sent_at < ?").bind(before).run(),

    async subscriptions() {
      const { results } = await db.prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions").all();
      return results.map(row => ({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }));
    },

    saveSubscription: ({ endpoint, keys }, created) => db
      .prepare("INSERT OR REPLACE INTO push_subscriptions (endpoint, p256dh, auth, created) VALUES (?, ?, ?, ?)")
      .bind(endpoint, keys.p256dh, keys.auth, created).run(),

    deleteSubscription: endpoint => db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(endpoint).run(),
  };
}
