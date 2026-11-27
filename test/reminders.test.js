import { test } from "node:test";
import assert from "node:assert/strict";
import { zonedTimeToUtc, dueReminders } from "../src/reminders.js";

const TZ = "Europe/Amsterdam";
const at = iso => Date.parse(iso);
const task = (over = {}) => ({ id: "t1", boardId: "b1", q: 1, title: "Send invoice", notes: "", date: "2026-11-28",
  time: "17:00", dur: 30, done: false, created: 1, remindBy: ["phone"], remindBefore: 60, ...over });
const stateWith = (...tasks) => ({ boards: [{ id: "b1", name: "Work" }], tasks });
const due = (state, now, sent = new Set()) => dueReminders(state, sent, now, TZ);

test("zonedTimeToUtc converts Amsterdam winter and summer time", () => {
  assert.equal(zonedTimeToUtc("2026-11-28", "17:00", TZ), at("2026-11-28T16:00:00Z"));
  assert.equal(zonedTimeToUtc("2026-07-01", "17:00", TZ), at("2026-07-01T15:00:00Z"));
});

test("zonedTimeToUtc handles DST", () => {
  assert.equal(zonedTimeToUtc("2026-03-29", "03:30", TZ), at("2026-03-29T01:30:00Z"));
  assert.equal(zonedTimeToUtc("2026-10-25", "12:00", TZ), at("2026-10-25T11:00:00Z"));
  assert.equal(zonedTimeToUtc("2026-03-28", "23:00", TZ), at("2026-03-28T22:00:00Z"));
});

test("fires at deadline minus lead time", () => {
  const [reminder] = due(stateWith(task()), at("2026-11-28T15:00:00Z"));
  assert.deepEqual({ ...reminder, text: undefined, title: undefined, body: undefined },
    { taskId: "t1", channel: "phone", dueKey: "2026-11-28T17:00/60", text: undefined, title: undefined, body: undefined });
});

test("not before fireAt", () => {
  assert.deepEqual(due(stateWith(task()), at("2026-11-28T14:59:00Z")), []);
});

test("one reminder per channel", () => {
  const reminders = due(stateWith(task({ remindBy: ["phone", "email"] })), at("2026-11-28T15:05:00Z"));
  assert.deepEqual(reminders.map(r => r.channel), ["phone", "email"]);
});

test("date-only counts as 09:00", () => {
  const dateOnly = task({ time: "", remindBefore: 0 });
  assert.deepEqual(due(stateWith(dateOnly), at("2026-11-28T07:59:00Z")), []);
  const [reminder] = due(stateWith(dateOnly), at("2026-11-28T08:00:00Z"));
  assert.equal(reminder.dueKey, "2026-11-28T09:00/0");
});

test("tasks without reminders, without dates or done never fire", () => {
  const now = at("2026-11-28T16:00:00Z");
  assert.deepEqual(due(stateWith(task({ remindBy: [] }), task({ id: "t2", date: "", time: "" }), task({ id: "t3", done: true })), now), []);
});

test("already-sent channel is skipped", () => {
  const sent = new Set(["t1|phone|2026-11-28T17:00/60"]);
  const reminders = due(stateWith(task({ remindBy: ["phone", "email"] })), at("2026-11-28T15:30:00Z"), sent);
  assert.deepEqual(reminders.map(r => r.channel), ["email"]);
});

test("changed deadline re-arms", () => {
  const sent = new Set(["t1|phone|2026-11-28T17:00/60"]);
  const moved = task({ time: "18:00" });
  assert.deepEqual(due(stateWith(moved), at("2026-11-28T16:30:00Z"), sent).map(r => r.dueKey), ["2026-11-28T18:00/60"]);
  assert.deepEqual(due(stateWith(task()), at("2026-11-28T16:30:00Z"), sent), []);
});

test("message text says when it is due", () => {
  const [soon] = due(stateWith(task()), at("2026-11-28T15:00:00Z"));
  assert.equal(soon.text, "⏰ Send invoice is due at 17:00 (Work · Do first)");
  assert.equal(soon.title, "⏰ Send invoice");
  assert.equal(soon.body, "Due at 17:00 · Work · Do first");
  const [dayBefore] = due(stateWith(task({ remindBefore: 1440 })), at("2026-11-27T16:00:00Z"));
  assert.equal(dayBefore.text, "⏰ Send invoice is due tomorrow at 17:00 (Work · Do first)");
  const [dateOnly] = due(stateWith(task({ time: "", remindBefore: 60 })), at("2026-11-28T07:00:00Z"));
  assert.equal(dateOnly.text, "⏰ Send invoice is due today (Work · Do first)");
});

test("overdue wording within 24h", () => {
  const [late] = due(stateWith(task()), at("2026-11-28T20:00:00Z"));
  assert.equal(late.text, "⏰ Send invoice is now overdue (Work · Do first)");
  assert.equal(late.body, "Overdue · Work · Do first");
});

test("nothing after 24h", () => {
  assert.deepEqual(due(stateWith(task()), at("2026-11-29T16:00:01Z")), []);
});
