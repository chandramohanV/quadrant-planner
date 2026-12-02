import { test } from "node:test";
import assert from "node:assert/strict";
import { createReminderStore } from "../../src/reminders/store.js";
import { createFakeD1 } from "../helpers/fake-d1.js";

test("sentKeys joins task, channel and due key", async () => {
  const db = createFakeD1({ reminders_sent: [{ task_id: "t1", channel: "phone", due_key: "2026-11-28T17:00/60" }] });
  assert.deepEqual([...await createReminderStore(db).sentKeys()], ["t1|phone|2026-11-28T17:00/60"]);
});

test("recordSent ignores a repeat instead of failing", async () => {
  const db = createFakeD1();
  await createReminderStore(db).recordSent("t1", "email", "k", 5);
  assert.match(db.runs[0].sql, /INSERT OR IGNORE INTO reminders_sent/);
  assert.deepEqual(db.runs[0].args, ["t1", "email", "k", 5]);
});

test("subscriptions map rows to the browser's shape", async () => {
  const db = createFakeD1({ push_subscriptions: [{ endpoint: "https://p/1", p256dh: "P", auth: "A", created: 1 }] });
  assert.deepEqual(await createReminderStore(db).subscriptions(), [{ endpoint: "https://p/1", keys: { p256dh: "P", auth: "A" } }]);
});

test("saveSubscription replaces an existing endpoint and deleteSubscription removes it", async () => {
  const db = createFakeD1();
  const store = createReminderStore(db);
  await store.saveSubscription({ endpoint: "https://p/1", keys: { p256dh: "P", auth: "A" } }, 9);
  await store.deleteSubscription("https://p/1");
  assert.match(db.runs[0].sql, /INSERT OR REPLACE INTO push_subscriptions/);
  assert.deepEqual(db.runs[0].args, ["https://p/1", "P", "A", 9]);
  assert.deepEqual([db.runs[1].sql, db.runs[1].args], ["DELETE FROM push_subscriptions WHERE endpoint = ?", ["https://p/1"]]);
});

test("pruneSent deletes rows sent before the cutoff", async () => {
  const db = createFakeD1();
  await createReminderStore(db).pruneSent(100);
  assert.deepEqual([db.runs[0].sql, db.runs[0].args], ["DELETE FROM reminders_sent WHERE sent_at < ?", [100]]);
});
