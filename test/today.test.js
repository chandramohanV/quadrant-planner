import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// public/today.js is a classic browser script, so load it the way the page does: as a script defining a global.
const source = readFileSync(new URL("../public/today.js", import.meta.url), "utf8");
const TodayRules = vm.runInNewContext(`${source}\nTodayRules`);

const TODAY = "2026-12-23";
const YESTERDAY = "2026-12-22";
const TOMORROW = "2026-12-24";
const task = (id, fields = {}) => ({ id, q: 1, date: "", time: "", status: "", done: false, ...fields });
const group = (tasks, statusBeforeDone) => TodayRules.groupTasks(tasks, TODAY, statusBeforeDone);
// Arrays created inside the vm context have that context's prototype; copy the ids out before comparing.
const ids = tasks => Array.from(tasks, t => t.id);
const idsByGroup = groups => ({
  overdue: ids(groups.overdue),
  today: ids(groups.today),
  inProgress: ids(groups.inProgress),
  makeTimeFor: ids(groups.makeTimeFor),
});
const nothing = { overdue: [], today: [], inProgress: [], makeTimeFor: [] };

test("overdue is sorted by date then time, untimed last, and later dates are in no group", () => {
  const groups = group([
    task("late-untimed", { date: YESTERDAY }),
    task("late-afternoon", { date: YESTERDAY, time: "16:00" }),
    task("tomorrow", { date: TOMORROW, q: 2 }),
    task("late-morning", { date: YESTERDAY, time: "08:00" }),
    task("oldest", { date: "2026-11-30", time: "23:00" }),
  ]);
  assert.deepEqual(idsByGroup(groups), { ...nothing, overdue: ["oldest", "late-morning", "late-afternoon", "late-untimed"] });
});

test("today lists timed tasks by time, then untimed ones by quadrant", () => {
  const groups = group([
    task("q4", { date: TODAY, q: 4 }),
    task("14:00", { date: TODAY, time: "14:00" }),
    task("q2", { date: TODAY, q: 2 }),
    task("09:00", { date: TODAY, time: "09:00", q: 4 }),
    task("q1", { date: TODAY, q: 1 }),
  ]);
  assert.deepEqual(ids(groups.today), ["09:00", "14:00", "q1", "q2", "q4"]);
});

test("started tasks without a due date are in progress, a dated one is only in its date's group", () => {
  const groups = group([
    task("blocked", { status: "blocked", q: 3 }),
    task("todo", { status: "todo" }),
    task("doing", { status: "doing" }),
    task("doing-today", { status: "doing", date: TODAY }),
  ]);
  assert.deepEqual(idsByGroup(groups), { ...nothing, today: ["doing-today"], inProgress: ["blocked", "doing"] });
});

test("a started task due later is in progress", () => {
  const groups = group([task("later", { date: TOMORROW, status: "doing" })]);
  assert.deepEqual(idsByGroup(groups), { ...nothing, inProgress: ["later"] });
});

test("make time for holds undated Schedule tasks that are not started, in saved order", () => {
  const groups = group([
    task("second-quadrant-b", { q: 2 }),
    task("other-quadrant", { q: 3 }),
    task("started", { q: 2, status: "doing" }),
    task("second-quadrant-a", { q: 2, status: "todo" }),
  ]);
  assert.deepEqual(idsByGroup(groups),
    { ...nothing, inProgress: ["started"], makeTimeFor: ["second-quadrant-b", "second-quadrant-a"] });
});

test("done tasks are left out", () => {
  const groups = group([
    task("overdue", { date: YESTERDAY, done: true }),
    task("today", { date: TODAY, done: true }),
    task("undated", { q: 2, done: true }),
  ]);
  assert.deepEqual(idsByGroup(groups), nothing);
});

test("a kept done task stays in its group but is not counted as left", () => {
  const groups = group([
    task("done", { date: TODAY, done: true, status: "done" }),
    task("open", { date: TODAY }),
    task("late", { date: YESTERDAY }),
  ], () => "");
  assert.deepEqual(ids(groups.today), ["done", "open"]);
  assert.equal(TodayRules.countLeft(groups), 2);
});

test("a kept done task is grouped by the status it had before the tick", () => {
  const before = { doing: "doing", todo: "todo" };
  const groups = group([
    task("doing", { q: 2, done: true, status: "done" }),
    task("todo", { q: 1, done: true, status: "done" }),
  ], t => before[t.id]);
  assert.deepEqual(idsByGroup(groups), { ...nothing, inProgress: ["doing"] });
  assert.equal(groups.inProgress[0].status, "done");
});

test("a done task with no earlier status to restore is left out", () => {
  const groups = group([task("done", { date: TODAY, done: true })], () => null);
  assert.deepEqual(idsByGroup(groups), nothing);
});

test("each task appears at most once and the input is not reordered", () => {
  const tasks = [
    task("today-late", { date: TODAY, time: "18:00", q: 2, status: "doing" }),
    task("today-early", { date: TODAY, time: "07:00", q: 2 }),
    task("overdue", { date: YESTERDAY, q: 2, status: "blocked" }),
    task("started", { q: 2, status: "doing" }),
  ];
  const before = ids(tasks);
  const all = Object.values(group(tasks)).flatMap(ids);
  assert.deepEqual([...all].sort(), [...before].sort());
  assert.deepEqual(ids(tasks), before);
});

test("no tasks give four empty groups", () => {
  assert.deepEqual(idsByGroup(group([])), nothing);
});

test("a tile lists the first four titles and counts the rest", () => {
  const titles = count => TodayRules.tileTitles(Array.from({ length: count }, (_, i) => task(`t${i}`)));
  for (const [count, shown, moreCount] of [[0, 0, 0], [3, 3, 0], [6, 4, 2]]) {
    const tile = titles(count);
    assert.deepEqual([tile.shown.length, tile.moreCount], [shown, moreCount], `${count} tasks`);
  }
  assert.deepEqual(ids(titles(6).shown), ["t0", "t1", "t2", "t3"]);
});

test("a task is started when it is in progress or blocked", () => {
  assert.deepEqual(["doing", "blocked", "todo", ""].map(status => TodayRules.isStarted(task("t", { status }))), [true, true, false, false]);
});

test("a tile can list more titles", () => {
  const tile = TodayRules.tileTitles(Array.from({ length: 8 }, (_, i) => task(`t${i}`)), 6);
  assert.deepEqual([tile.shown.length, tile.moreCount], [6, 2]);
});
