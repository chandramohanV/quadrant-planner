import { test } from "node:test";
import assert from "node:assert/strict";
import { validateState } from "../../src/state/validate.js";
import { loadState, saveState } from "../../src/state/store.js";
import { reminderDefaults, followQuadrant } from "../../src/matrix/quadrants.js";
import { createFakeD1 } from "../helpers/fake-d1.js";

const validTask = (over = {}) => ({ id: "t1", boardId: "b1", q: 2, title: "Plan", notes: "", date: "2026-11-27",
  time: "09:00", dur: 30, done: false, created: 1764000000000, status: "", ...over });
const validState = (over = {}) => ({ boards: [{ id: "b1", name: "Personal" }], tasks: [validTask()], goals: [], ...over });

const TASK_DEFAULTS = { remindBy: [], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0, blockedReason: "" };
const withReminderDefaults = state => ({ ...state, goals: state.goals ?? [], tasks: state.tasks.map(t => ({ ...TASK_DEFAULTS, ...t })) });

test("validateState accepts a valid state", () => {
  assert.deepEqual(validateState(validState()), { ok: true, state: withReminderDefaults(validState()) });
});

test("validateState accepts empty lists", () => {
  assert.equal(validateState({ boards: [], tasks: [], goals: [] }).ok, true);
});

test("validateState drops unknown fields", () => {
  const result = validateState(validState({ view: "list", tasks: [validTask({ extra: 1 })] }));
  assert.deepEqual(result.state, withReminderDefaults(validState()));
});

test("validateState rejects non-object body", () => {
  assert.equal(validateState(null).ok, false);
  assert.equal(validateState("x").ok, false);
});

test("validateState rejects non-array boards", () => {
  assert.equal(validateState(validState({ boards: {} })).ok, false);
});

test("validateState rejects q outside 1-4", () => {
  assert.equal(validateState(validState({ tasks: [validTask({ q: 5 })] })).ok, false);
  assert.equal(validateState(validState({ tasks: [validTask({ q: 0 })] })).ok, false);
});

test("validateState rejects task on unknown board", () => {
  const result = validateState(validState({ tasks: [validTask({ boardId: "nope" })] }));
  assert.equal(result.ok, false);
  assert.match(result.error, /board/);
});

test("validateState rejects non-string title", () => {
  assert.equal(validateState(validState({ tasks: [validTask({ title: 7 })] })).ok, false);
});

test("validateState rejects duplicate ids", () => {
  assert.equal(validateState(validState({ tasks: [validTask(), validTask()] })).ok, false);
  assert.equal(validateState(validState({ boards: [{ id: "b1", name: "A" }, { id: "b1", name: "B" }] })).ok, false);
});

test("validateState rejects ids with characters that are unsafe in HTML", () => {
  assert.equal(validateState(validState({ boards: [{ id: 'b1"><img src=x>', name: "P" }], tasks: [] })).ok, false);
  assert.equal(validateState(validState({ tasks: [validTask({ id: "t 1" })] })).ok, false);
});

test("saveState replaces all rows in one batch and bumps the revision", async () => {
  const db = createFakeD1({ rev: 4 });
  const result = await saveState(db, withReminderDefaults(validState({ boards: [{ id: "b1", name: "P" }, { id: "b2", name: "W" }] })), 4);
  assert.deepEqual(result, { ok: true, rev: 5 });
  assert.equal(db.batches.length, 1);
  const [bump, ...rest] = db.batches[0];
  assert.match(bump.sql, /^UPDATE meta SET rev/);
  assert.deepEqual(bump.args, [5, 4]);
  // Children are deleted before their parents.
  assert.deepEqual(rest.slice(0, 4).map(s => s.sql), ["DELETE FROM tasks", "DELETE FROM stages", "DELETE FROM goals", "DELETE FROM boards"]);
  const inserts = rest.slice(4);
  assert.equal(inserts.length, 3);
  assert.deepEqual(inserts[1].args, ["b2", "W", 1]);
  assert.deepEqual(inserts[2].args, ["t1", "b1", 2, "Plan", "", "2026-11-27", "09:00", 30, 0, 1764000000000, 0, "", 60, "", "", "", "", 0, 0, "", ""]);
});

test("saveState refuses a stale revision and writes nothing", async () => {
  const db = createFakeD1({ rev: 4 });
  assert.deepEqual(await saveState(db, validState(), 3), { ok: false, rev: 4 });
  assert.equal(db.batches.length, 0);
});

test("loadState maps rows to app objects", async () => {
  const db = createFakeD1({
    rev: 7,
    boards: [{ id: "b1", name: "Personal", position: 0 }],
    tasks: [{ id: "t1", board_id: "b1", q: 2, title: "Plan", notes: "", date: "2026-11-27", time: "09:00", dur: 30,
      done: 1, created: 1764000000000, position: 0 }],
  });
  assert.deepEqual(await loadState(db), { rev: 7, ...withReminderDefaults(validState({ tasks: [validTask({ done: true })] })) });
});

test("validateState defaults missing reminder fields", () => {
  const result = validateState(validState());
  assert.deepEqual([result.state.tasks[0].remindBy, result.state.tasks[0].remindBefore], [[], 60]);
});

test("validateState keeps valid reminder fields", () => {
  const result = validateState(validState({ tasks: [validTask({ remindBy: ["phone", "email"], remindBefore: 15 })] }));
  assert.deepEqual([result.state.tasks[0].remindBy, result.state.tasks[0].remindBefore], [["phone", "email"], 15]);
});

test("validateState rejects bad remindBy and remindBefore", () => {
  assert.equal(validateState(validState({ tasks: [validTask({ remindBy: ["sms"] })] })).ok, false);
  assert.equal(validateState(validState({ tasks: [validTask({ remindBy: "phone" })] })).ok, false);
  assert.equal(validateState(validState({ tasks: [validTask({ remindBy: ["phone", "phone"] })] })).ok, false);
  assert.equal(validateState(validState({ tasks: [validTask({ remindBefore: 30 })] })).ok, false);
});

test("saveState writes remind columns", async () => {
  const db = createFakeD1({ rev: 0 });
  const { state } = validateState(validState({ tasks: [validTask({ remindBy: ["phone", "email"], remindBefore: 1440 })] }));
  await saveState(db, state, 0);
  const insertTask = db.batches[0].at(-1);
  assert.match(insertTask.sql, /remind_by, remind_before, remind_at/);
  assert.deepEqual(insertTask.args.slice(11, 14), ["phone,email", 1440, ""]);
});

test("loadState maps remind columns", async () => {
  const db = createFakeD1({
    boards: [{ id: "b1", name: "Personal", position: 0 }],
    tasks: [{ id: "t1", board_id: "b1", q: 2, title: "Plan", notes: "", date: "", time: "", dur: 30, done: 0, created: 1,
      position: 0, remind_by: "email", remind_before: 15 }, { id: "t2", board_id: "b1", q: 2, title: "Old", notes: "",
      date: "", time: "", dur: 30, done: 0, created: 1, position: 1, remind_by: "", remind_before: 60 }],
  });
  const { tasks } = await loadState(db);
  assert.deepEqual([tasks[0].remindBy, tasks[0].remindBefore, tasks[1].remindBy], [["email"], 15, []]);
});

test("validateState keeps a valid remindAt and defaults it to empty", () => {
  const result = validateState(validState({ tasks: [validTask({ remindAt: "2026-11-27T08:30" }), validTask({ id: "t2" })] }));
  assert.deepEqual(result.state.tasks.map(t => t.remindAt), ["2026-11-27T08:30", ""]);
});

test("validateState rejects a malformed remindAt", () => {
  for (const remindAt of ["2026-11-27 08:30", "2026-11-27T25:00", "tomorrow", 5]) {
    assert.equal(validateState(validState({ tasks: [validTask({ remindAt })] })).ok, false, String(remindAt));
  }
});

test("loadState maps the remind_at column", async () => {
  const db = createFakeD1({
    boards: [{ id: "b1", name: "Personal", position: 0 }],
    tasks: [{ id: "t1", board_id: "b1", q: 2, title: "Plan", notes: "", date: "", time: "", dur: 30, done: 0, created: 1,
      position: 0, remind_by: "phone", remind_before: 60, remind_at: "2026-11-27T08:30" }],
  });
  assert.equal((await loadState(db)).tasks[0].remindAt, "2026-11-27T08:30");
});

test("reminderDefaults follow the quadrant's priority", () => {
  assert.deepEqual(reminderDefaults(1), { remindBy: ["phone", "email"], remindBefore: 60, remindAt: "" });
  assert.deepEqual(reminderDefaults(2), { remindBy: ["email"], remindBefore: 1440, remindAt: "" });
  assert.deepEqual(reminderDefaults(3), { remindBy: ["email"], remindBefore: 0, remindAt: "" });
  assert.deepEqual(reminderDefaults(4), { remindBy: [], remindBefore: 60, remindAt: "" });
});

test("followQuadrant moves untouched reminders to the new quadrant's defaults", () => {
  const moved = followQuadrant(validTask({ q: 1, ...reminderDefaults(1) }), 2);
  assert.deepEqual([moved.q, moved.remindBy, moved.remindBefore], [2, ["email"], 1440]);
});

test("followQuadrant keeps reminders the owner changed", () => {
  const custom = validTask({ q: 1, remindBy: ["email"], remindBefore: 15, remindAt: "" });
  assert.deepEqual(followQuadrant(custom, 3), { ...custom, q: 3 });
  const exact = validTask({ q: 1, ...reminderDefaults(1), remindAt: "2026-11-27T08:30" });
  assert.deepEqual(followQuadrant(exact, 4), { ...exact, q: 4 });
});

const goal = (over = {}) => ({ id: "g1", boardId: "b1", title: "Learn Spanish", why: "Trip", targetDate: "2027-03-31", done: false,
  created: 1, stages: [{ id: "s1", title: "Basics" }, { id: "s2", title: "Conversation" }], ...over });

test("a save without goals is refused so an out-of-date app can't wipe them", () => {
  const { goals, ...noGoals } = validState();
  const result = validateState(noGoals);
  assert.equal(result.ok, false);
  assert.match(result.error, /reload/i);
});

test("validateState keeps goals with their stages and links tasks to them", () => {
  const result = validateState(validState({ goals: [goal()], tasks: [validTask({ goalId: "g1", stageId: "s2", repeat: "daily", streak: 3, doneCount: 9 })] }));
  assert.equal(result.ok, true);
  assert.deepEqual(result.state.goals, [goal()]);
  const [task] = result.state.tasks;
  assert.deepEqual([task.goalId, task.stageId, task.repeat, task.streak, task.doneCount], ["g1", "s2", "daily", 3, 9]);
});

test("validateState refuses broken goal links", () => {
  const bad = [
    validState({ goals: [goal({ boardId: "nope" })] }),
    validState({ goals: [goal()], tasks: [validTask({ goalId: "missing" })] }),
    validState({ goals: [goal()], tasks: [validTask({ goalId: "g1", stageId: "other" })] }),
    validState({ goals: [goal()], tasks: [validTask({ stageId: "s1" })] }),
    validState({ boards: [{ id: "b1", name: "P" }, { id: "b2", name: "W" }], goals: [goal()], tasks: [validTask({ boardId: "b2", goalId: "g1" })] }),
    validState({ goals: [goal(), goal({ id: "g2", stages: [{ id: "s1", title: "Dup" }] })] }),
    validState({ goals: [goal({ targetDate: "soon" })] }),
    validState({ tasks: [validTask({ repeat: "hourly" })] }),
    validState({ tasks: [validTask({ repeat: "daily", date: "" })] }),
    validState({ tasks: [validTask({ streak: -1 })] }),
  ];
  for (const state of bad) assert.equal(validateState(state).ok, false, JSON.stringify(state).slice(0, 160));
});

test("loadState nests stages in their goals in order", async () => {
  const db = createFakeD1({
    boards: [{ id: "b1", name: "Personal", position: 0 }],
    tasks: [{ id: "t1", board_id: "b1", q: 2, title: "Plan", notes: "", date: "2026-12-01", time: "", dur: 30, done: 0, created: 1,
      position: 0, remind_by: "", remind_before: 60, remind_at: "", goal_id: "g1", stage_id: "s1", repeat: "weekly", streak: 2, done_count: 5 }],
    goals: [{ id: "g1", board_id: "b1", title: "Learn Spanish", why: "Trip", target_date: "2027-03-31", done: 0, created: 1, position: 0 }],
    stages: [{ id: "s2", goal_id: "g1", title: "Conversation", position: 1 }, { id: "s1", goal_id: "g1", title: "Basics", position: 0 }],
  });
  const state = await loadState(db);
  assert.deepEqual(state.goals, [goal()]);
  const [task] = state.tasks;
  assert.deepEqual([task.goalId, task.stageId, task.repeat, task.streak, task.doneCount], ["g1", "s1", "weekly", 2, 5]);
});

test("saveState replaces goals and stages in the same batch", async () => {
  const db = createFakeD1({ rev: 0 });
  const { state } = validateState(validState({ goals: [goal()], tasks: [validTask({ goalId: "g1", stageId: "s1" })] }));
  await saveState(db, state, 0);
  const sql = db.batches[0].map(s => s.sql);
  assert.ok(sql.includes("DELETE FROM goals") && sql.includes("DELETE FROM stages"));
  const goalInsert = db.batches[0].find(s => /INSERT INTO goals/.test(s.sql));
  assert.deepEqual(goalInsert.args, ["g1", "b1", "Learn Spanish", "Trip", "2027-03-31", 0, 1, 0]);
  const stageArgs = db.batches[0].filter(s => /INSERT INTO stages/.test(s.sql)).map(s => s.args);
  assert.deepEqual(stageArgs, [["s1", "g1", "Basics", 0], ["s2", "g1", "Conversation", 1]]);
  const taskInsert = db.batches[0].find(s => /INSERT INTO tasks/.test(s.sql));
  assert.deepEqual(taskInsert.args.slice(-7, -2), ["g1", "s1", "", 0, 0]);
});

test("a task without status is refused so an out-of-date app can't wipe progress", () => {
  const { status, ...old } = validTask();
  const result = validateState(validState({ tasks: [old] }));
  assert.equal(result.ok, false);
  assert.match(result.error, /out of date/);
});

test("validateState refuses a status that disagrees with done, and keeps a valid one", () => {
  assert.equal(validateState(validState({ tasks: [validTask({ status: "doing", done: true })] })).ok, false);
  const blocked = validTask({ status: "blocked", blockedReason: "Waiting on key" });
  assert.deepEqual(validateState(validState({ tasks: [blocked] })).state.tasks[0],
    { ...TASK_DEFAULTS, ...blocked });
});

test("saveState and loadState keep status and blocked reason", async () => {
  const db = createFakeD1({ rev: 0 });
  const { state } = validateState(validState({ tasks: [validTask({ status: "blocked", blockedReason: "Why" })] }));
  await saveState(db, state, 0);
  const insertTask = db.batches[0].at(-1);
  assert.match(insertTask.sql, /status, blocked_reason/);
  assert.deepEqual(insertTask.args.slice(-2), ["blocked", "Why"]);
  const loaded = await loadState(createFakeD1({ boards: [{ id: "b1", name: "P", position: 0 }],
    tasks: [{ id: "t1", board_id: "b1", q: 2, title: "A", notes: "", date: "", time: "", dur: 30, done: 0, created: 1, position: 0 }] }));
  assert.deepEqual([loaded.tasks[0].status, loaded.tasks[0].blockedReason], ["", ""]);
});
