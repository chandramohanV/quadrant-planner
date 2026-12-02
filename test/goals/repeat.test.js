import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOccurrence, recordSession, REPEATS } from "../../src/goals/repeat.js";

// 2026-12-01 is a Tuesday.
test("daily: the day after the later of the due date and today", () => {
  assert.equal(nextOccurrence("daily", "2026-12-01", "2026-12-01"), "2026-12-02");
  assert.equal(nextOccurrence("daily", "2026-11-25", "2026-12-01"), "2026-12-02");
  assert.equal(nextOccurrence("daily", "2026-12-03", "2026-12-01"), "2026-12-04");
});

test("weekdays: skips Saturday and Sunday", () => {
  assert.equal(nextOccurrence("weekdays", "2026-12-01", "2026-12-01"), "2026-12-02");
  assert.equal(nextOccurrence("weekdays", "2026-12-04", "2026-12-04"), "2026-12-07"); // Friday → Monday
  assert.equal(nextOccurrence("weekdays", "2026-12-05", "2026-12-05"), "2026-12-07"); // Saturday → Monday
});

test("weekly: same weekday, the first one after today", () => {
  assert.equal(nextOccurrence("weekly", "2026-12-01", "2026-12-01"), "2026-12-08");
  assert.equal(nextOccurrence("weekly", "2026-11-17", "2026-12-01"), "2026-12-08");
  assert.equal(nextOccurrence("weekly", "2026-12-03", "2026-12-01"), "2026-12-10");
});

test("REPEATS lists the allowed values", () => {
  assert.deepEqual(REPEATS, ["daily", "weekdays", "weekly"]);
});

const practice = (over = {}) => ({ id: "t1", repeat: "daily", date: "2026-12-01", time: "07:00", remindAt: "", streak: 4, doneCount: 10, done: false, ...over });

test("a session on time grows the streak, counts, and moves to the next date", () => {
  assert.deepEqual(recordSession(practice(), "2026-12-01"),
    practice({ date: "2026-12-02", streak: 5, doneCount: 11 }));
});

test("a late session restarts the streak at 1", () => {
  const late = recordSession(practice({ date: "2026-11-28" }), "2026-12-01");
  assert.deepEqual([late.date, late.streak, late.doneCount], ["2026-12-02", 1, 11]);
});

test("an exact reminder time moves with the date", () => {
  const moved = recordSession(practice({ date: "2026-12-04", repeat: "weekly", remindAt: "2026-12-04T06:45" }), "2026-12-04");
  assert.deepEqual([moved.date, moved.remindAt], ["2026-12-11", "2026-12-11T06:45"]);
});

test("the task never becomes done", () => {
  assert.equal(recordSession(practice(), "2026-12-01").done, false);
});
