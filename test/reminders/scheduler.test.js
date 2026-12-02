import { test } from "node:test";
import assert from "node:assert/strict";
import { runReminders } from "../../src/reminders/scheduler.js";

const NOW = Date.parse("2026-11-28T15:00:00Z"); // 16:00 in Amsterdam, one hour before the deadline
const TZ = "Europe/Amsterdam";
const task = (over = {}) => ({ id: "t1", boardId: "b1", q: 1, title: "Send invoice", notes: "", date: "2026-11-28",
  time: "17:00", dur: 30, done: false, created: 1, remindBy: ["phone", "email"], remindBefore: 60, remindAt: "", ...over });

function fakeStore(tasks = [task()], sent = []) {
  const recorded = [];
  let prunedBefore = null;
  return {
    recorded,
    prunedBefore: () => prunedBefore,
    loadState: async () => ({ rev: 1, boards: [{ id: "b1", name: "Work" }], tasks }),
    sentKeys: async () => new Set(sent),
    recordSent: async (taskId, channel, dueKey, at) => { recorded.push({ taskId, channel, dueKey, at }); },
    pruneSent: async before => { prunedBefore = before; },
  };
}

const okSender = () => {
  const calls = [];
  const send = async reminder => { calls.push(reminder); return { ok: true }; };
  return Object.assign(send, { calls });
};

const run = (store, senders) => {
  const logs = [];
  return runReminders({ store, senders, now: NOW, timeZone: TZ, log: line => logs.push(line) }).then(summary => ({ summary, logs }));
};

test("sends each due channel and records it", async () => {
  const store = fakeStore();
  const phone = okSender();
  const email = okSender();
  const { summary } = await run(store, { phone, email });
  assert.deepEqual(store.recorded.map(r => r.channel), ["phone", "email"]);
  assert.equal(store.recorded[0].dueKey, "2026-11-28T17:00/60");
  assert.equal(phone.calls[0].text, "⏰ Send invoice is due at 17:00 (Work · Do first)");
  assert.deepEqual(summary, { sent: 2, failed: 0, skipped: 0 });
});

test("records only successful sends", async () => {
  const store = fakeStore();
  const { summary, logs } = await run(store, { phone: async () => ({ ok: false }), email: okSender() });
  assert.deepEqual(store.recorded.map(r => r.channel), ["email"]);
  assert.deepEqual(summary, { sent: 1, failed: 1, skipped: 0 });
  assert.match(logs.join("\n"), /phone.*not sent/);
});

test("a sender that throws is logged and does not stop the others", async () => {
  const store = fakeStore();
  const { summary, logs } = await run(store, { phone: async () => { throw new Error("network down"); }, email: okSender() });
  assert.deepEqual(store.recorded.map(r => r.channel), ["email"]);
  assert.equal(summary.failed, 1);
  assert.match(logs.join("\n"), /network down/);
});

test("email skipped when not configured, phone still sends", async () => {
  const store = fakeStore();
  const { summary, logs } = await run(store, { phone: okSender(), email: null });
  assert.deepEqual(store.recorded.map(r => r.channel), ["phone"]);
  assert.deepEqual(summary, { sent: 1, failed: 0, skipped: 1 });
  assert.match(logs.join("\n"), /email.*not set up/);
});

test("already-sent reminders are not sent again", async () => {
  const store = fakeStore([task()], ["t1|phone|2026-11-28T17:00/60", "t1|email|2026-11-28T17:00/60"]);
  const phone = okSender();
  const { summary } = await run(store, { phone, email: okSender() });
  assert.equal(phone.calls.length, 0);
  assert.deepEqual(summary, { sent: 0, failed: 0, skipped: 0 });
});

test("prunes bookkeeping older than a week", async () => {
  const store = fakeStore([]);
  await run(store, { phone: okSender(), email: okSender() });
  assert.equal(store.prunedBefore(), NOW - 7 * 24 * 3600 * 1000);
});
