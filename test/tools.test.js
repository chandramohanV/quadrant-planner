import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, runTool, todayIn } from "../src/tools.js";

const TODAY = "2026-11-27";
const task = (over = {}) => ({ id: "t1", boardId: "b1", q: 2, title: "Plan roadmap", notes: "", date: "", time: "",
  dur: 30, done: false, created: 1, remindBy: [], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0,
  doneCount: 0, ...over });
const sampleState = () => ({
  boards: [{ id: "b1", name: "Personal" }, { id: "b2", name: "Work" }],
  tasks: [
    task(),
    task({ id: "t2", boardId: "b2", q: 1, title: "Pay invoice", date: "2026-11-25", notes: "vendor ACME" }),
    task({ id: "t3", boardId: "b2", q: 1, title: "Call bank", date: TODAY, time: "09:00" }),
    task({ id: "t4", boardId: "b1", q: 4, title: "Old thing", done: true }),
    task({ id: "t5", boardId: "b1", q: 3, title: "Book trip", date: "2026-12-03" }),
  ],
  goals: [],
});
let counter = 0;
const call = (name, args = {}, state = sampleState()) =>
  runTool(name, args, { state, today: TODAY, newId: () => `new${++counter}`, now: 1000, timeZone: "Europe/Amsterdam" });
const ids = result => result.result.tasks.map(t => t.id);

test("TOOLS lists the 11 tools with input schemas", () => {
  assert.deepEqual(TOOLS.map(t => t.name).sort(), ["add_goal", "add_matrix", "add_stage", "add_task", "complete_task", "delete_task",
    "list_goals", "list_matrices", "list_tasks", "rename_matrix", "update_task"]);
  for (const tool of TOOLS) assert.equal(tool.inputSchema.type, "object");
});

test("todayIn uses the time zone", () => {
  assert.equal(todayIn("Europe/Amsterdam", new Date("2026-11-27T23:30:00Z")), "2026-11-28");
  assert.equal(todayIn("UTC", new Date("2026-11-27T23:30:00Z")), "2026-11-27");
});

test("list_matrices counts open and done", () => {
  const { result } = call("list_matrices");
  assert.deepEqual(result.matrices, [
    { id: "b1", name: "Personal", open_tasks: 2, done_tasks: 1 },
    { id: "b2", name: "Work", open_tasks: 2, done_tasks: 0 },
  ]);
});

test("list_tasks defaults to open tasks and reports today", () => {
  const result = call("list_tasks");
  assert.equal(result.result.today, TODAY);
  assert.deepEqual(ids(result).sort(), ["t1", "t2", "t3", "t5"]);
});

test("list_tasks output uses friendly names", () => {
  const t3 = call("list_tasks", { search: "bank" }).result.tasks[0];
  const { calendar_link: link, ...rest } = t3;
  assert.match(link, /^https:\/\/calendar\.google\.com\//);
  assert.deepEqual(rest, { id: "t3", title: "Call bank", matrix: "Work", quadrant: 1, quadrant_name: "Do first",
    due_date: TODAY, due_time: "09:00", duration_minutes: 30, notes: "", done: false, remind_by: [], remind_before: 60, remind_at: "", goal: "", stage: "", repeat: "" });
});

test("list_tasks filters by matrix name, quadrant and status", () => {
  assert.deepEqual(ids(call("list_tasks", { matrix: "work" })).sort(), ["t2", "t3"]);
  assert.deepEqual(ids(call("list_tasks", { quadrant: 1 })).sort(), ["t2", "t3"]);
  assert.deepEqual(ids(call("list_tasks", { status: "done" })), ["t4"]);
  assert.equal(ids(call("list_tasks", { status: "all" })).length, 5);
});

test("list_tasks filters by due window", () => {
  assert.deepEqual(ids(call("list_tasks", { due: "overdue" })), ["t2"]);
  assert.deepEqual(ids(call("list_tasks", { due: "today" })), ["t3"]);
  assert.deepEqual(ids(call("list_tasks", { due: "week" })).sort(), ["t3", "t5"]);
});

test("list_tasks searches title and notes case-insensitively", () => {
  assert.deepEqual(ids(call("list_tasks", { search: "acme" })), ["t2"]);
  assert.deepEqual(ids(call("list_tasks", { search: "BOOK" })), ["t5"]);
});

test("add_task uses defaults", () => {
  const { ok, state, result } = call("add_task", { title: "Write report" });
  assert.equal(ok, true);
  const added = state.tasks.at(-1);
  assert.deepEqual(added, { id: added.id, boardId: "b1", q: 1, title: "Write report", notes: "", date: "", time: "",
    dur: 30, done: false, created: 1000, remindBy: ["phone", "email"], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0 });
  assert.equal(result.id, added.id);
  assert.equal(result.matrix, "Personal");
});

test("add_task stores a deadline and options", () => {
  const { state } = call("add_task", { title: "Send invoice", matrix: "Work", quadrant: 2, due_date: "2026-11-28",
    due_time: "17:00", duration_minutes: 45, notes: "PDF" });
  assert.deepEqual(state.tasks.at(-1), { id: state.tasks.at(-1).id, boardId: "b2", q: 2, title: "Send invoice",
    notes: "PDF", date: "2026-11-28", time: "17:00", dur: 45, done: false, created: 1000, remindBy: ["email"], remindBefore: 1440, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0 });
});

test("add_task ids are safe base-36", () => {
  const result = runTool("add_task", { title: "x" }, { state: sampleState(), today: TODAY, newId: () => "abc123xyz", now: 1 });
  assert.equal(result.result.id, "abc123xyz");
});

test("add_task rejects bad due_date", () => {
  assert.equal(call("add_task", { title: "x", due_date: "2026-13-40" }).ok, false);
  assert.equal(call("add_task", { title: "x", due_date: "2026-02-30" }).ok, false);
  assert.equal(call("add_task", { title: "x", due_date: "tomorrow" }).ok, false);
});

test("add_task rejects bad due_time and time without date", () => {
  assert.equal(call("add_task", { title: "x", due_date: TODAY, due_time: "25:00" }).ok, false);
  const noDate = call("add_task", { title: "x", due_time: "10:00" });
  assert.equal(noDate.ok, false);
  assert.match(noDate.error, /due_date/);
});

test("add_task rejects empty title and bad quadrant", () => {
  assert.equal(call("add_task", { title: "  " }).ok, false);
  assert.match(call("add_task", { title: "x", quadrant: 5 }).error, /1.*4/);
});

test("update_task changes only given fields", () => {
  const { state, result } = call("update_task", { id: "t3", title: "Call the bank", quadrant: 2 });
  const t3 = state.tasks.find(t => t.id === "t3");
  assert.equal(t3.title, "Call the bank");
  assert.equal(t3.q, 2);
  assert.equal(t3.date, TODAY);
  assert.equal(t3.time, "09:00");
  assert.equal(result.quadrant_name, "Schedule");
});

test("update_task clears a deadline with empty strings and moves matrix", () => {
  const { state } = call("update_task", { id: "t3", due_date: "", due_time: "", matrix: "Personal" });
  const t3 = state.tasks.find(t => t.id === "t3");
  assert.deepEqual([t3.date, t3.time, t3.boardId], ["", "", "b1"]);
});

test("update_task rejects clearing the date while keeping a time", () => {
  assert.equal(call("update_task", { id: "t3", due_date: "" }).ok, false);
});

test("update_task with unknown id is an error", () => {
  const result = call("update_task", { id: "nope", title: "x" });
  assert.equal(result.ok, false);
  assert.match(result.error, /nope/);
});

test("complete_task marks done and can reopen", () => {
  assert.equal(call("complete_task", { id: "t1" }).state.tasks.find(t => t.id === "t1").done, true);
  assert.equal(call("complete_task", { id: "t4", done: false }).state.tasks.find(t => t.id === "t4").done, false);
});

test("delete_task removes the task", () => {
  const { state, result } = call("delete_task", { id: "t2" });
  assert.equal(state.tasks.some(t => t.id === "t2"), false);
  assert.deepEqual(result, { deleted: "t2", title: "Pay invoice" });
});

test("add_matrix and rename_matrix", () => {
  const added = call("add_matrix", { name: "Home" });
  assert.equal(added.state.boards.at(-1).name, "Home");
  const renamed = call("rename_matrix", { matrix: "work", name: "Job" });
  assert.equal(renamed.state.boards.find(b => b.id === "b2").name, "Job");
  assert.equal(call("add_matrix", { name: " " }).ok, false);
});

test("matrix can be named by id", () => {
  assert.deepEqual(ids(call("list_tasks", { matrix: "b2" })).sort(), ["t2", "t3"]);
});

test("resolveMatrix ambiguous", () => {
  const state = sampleState();
  state.boards.push({ id: "b3", name: "work" });
  const result = call("add_task", { title: "x", matrix: "Work" }, state);
  assert.equal(result.ok, false);
  assert.match(result.error, /b2/);
  assert.match(result.error, /b3/);
});

test("resolveMatrix unknown", () => {
  const result = call("list_tasks", { matrix: "Garden" });
  assert.equal(result.ok, false);
  assert.match(result.error, /Personal/);
  assert.match(result.error, /Work/);
});

test("read tools return no state", () => {
  assert.equal(call("list_tasks").state, undefined);
  assert.equal(call("list_matrices").state, undefined);
});

test("unknown tool returns an error", () => {
  assert.equal(call("drop_everything").ok, false);
});

test("unknown arguments are rejected with the allowed names", () => {
  const result = call("add_task", { title: "x", deadline: "2026-11-28" });
  assert.equal(result.ok, false);
  assert.match(result.error, /deadline/);
  assert.match(result.error, /due_date/);
  assert.equal(call("update_task", { id: "t1", done: true }).ok, false);
});

test("null arguments count as not given", () => {
  const added = call("add_task", { title: "x", quadrant: null, notes: null, matrix: null, due_date: null });
  assert.equal(added.ok, true);
  assert.deepEqual([added.state.tasks.at(-1).q, added.state.tasks.at(-1).notes, added.state.tasks.at(-1).date], [1, "", ""]);
  const updated = call("update_task", { id: "t2", notes: null, title: null });
  assert.deepEqual([updated.state.tasks.find(t => t.id === "t2").notes, updated.state.tasks.find(t => t.id === "t2").title],
    ["vendor ACME", "Pay invoice"]);
});

test("add_task stores remind_by and remind_before", () => {
  const { state, result } = call("add_task", { title: "Send invoice", due_date: "2026-11-28", due_time: "17:00",
    remind_by: ["phone", "email"], remind_before: 1440 });
  assert.deepEqual([state.tasks.at(-1).remindBy, state.tasks.at(-1).remindBefore], [["phone", "email"], 1440]);
  assert.deepEqual([result.remind_by, result.remind_before], [["phone", "email"], 1440]);
});

test("add_task defaults reminders to the quadrant", () => {
  const reminders = quadrant => {
    const added = call("add_task", { title: "x", quadrant }).state.tasks.at(-1);
    return [added.remindBy, added.remindBefore];
  };
  assert.deepEqual(reminders(3), [["email"], 0]);
  assert.deepEqual(reminders(4), [[], 60]);
});

test("add_task overrides one quadrant default and keeps the other", () => {
  const added = call("add_task", { title: "x", quadrant: 1, remind_before: 1440 }).state.tasks.at(-1);
  assert.deepEqual([added.remindBy, added.remindBefore], [["phone", "email"], 1440]);
});

test("add_task and update_task set and clear an exact reminder time", () => {
  const { state, result } = call("add_task", { title: "x", remind_at: "2026-11-28T08:30" });
  assert.deepEqual([state.tasks.at(-1).remindAt, result.remind_at], ["2026-11-28T08:30", "2026-11-28T08:30"]);
  const id = state.tasks.at(-1).id;
  const cleared = call("update_task", { id, remind_at: "" }, state);
  assert.equal(cleared.state.tasks.at(-1).remindAt, "");
});

test("add_task rejects a malformed remind_at", () => {
  assert.match(call("add_task", { title: "x", remind_at: "2026-02-30T08:00" }).error, /remind_at/);
  assert.match(call("add_task", { title: "x", remind_at: "tomorrow 9am" }).error, /YYYY-MM-DDTHH:MM/);
});

test("update_task moving quadrant brings untouched reminders along", () => {
  const added = call("add_task", { title: "x", quadrant: 1 }).state;
  const id = added.tasks.at(-1).id;
  const moved = call("update_task", { id, quadrant: 2 }, added).state.tasks.at(-1);
  assert.deepEqual([moved.q, moved.remindBy, moved.remindBefore], [2, ["email"], 1440]);
  const explicit = call("update_task", { id, quadrant: 2, remind_by: ["phone"] }, added).state.tasks.at(-1);
  assert.deepEqual([explicit.remindBy, explicit.remindBefore], [["phone"], 1440]);
});

test("update_task changes reminders", () => {
  const { state } = call("update_task", { id: "t3", remind_by: ["email"], remind_before: 15 });
  const t3 = state.tasks.find(t => t.id === "t3");
  assert.deepEqual([t3.remindBy, t3.remindBefore], [["email"], 15]);
});

test("add_task rejects remind_by sms and remind_before 30", () => {
  assert.match(call("add_task", { title: "x", remind_by: ["sms"] }).error, /phone.*email/);
  assert.equal(call("add_task", { title: "x", remind_by: "phone" }).ok, false);
  assert.match(call("add_task", { title: "x", remind_before: 30 }).error, /0, 15, 60.*1440/);
});

test("task view includes calendar_link for timed and all-day tasks", () => {
  const timed = call("list_tasks", { search: "bank" }).result.tasks[0].calendar_link;
  const url = new URL(timed);
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("text"), "Call bank");
  assert.equal(url.searchParams.get("dates"), "20261127T090000/20261127T093000");
  assert.equal(url.searchParams.get("ctz"), "Europe/Amsterdam");
  assert.equal(url.searchParams.get("details"), "Eisenhower: Q1 · Do first (Urgent & important)\nBoard: Work");
  const allDay = new URL(call("list_tasks", { search: "trip" }).result.tasks[0].calendar_link);
  assert.equal(allDay.searchParams.get("dates"), "20261203/20261204");
  assert.equal(allDay.searchParams.get("ctz"), null);
  assert.equal(call("list_tasks", { search: "roadmap" }).result.tasks[0].calendar_link, "");
});

/* ---------- goals ---------- */

const spanish = { id: "g1", boardId: "b1", title: "Learn Spanish", why: "Trip", targetDate: "2027-03-31", done: false, created: 1,
  stages: [{ id: "s1", title: "Basics" }, { id: "s2", title: "Conversation" }] };
const goalState = () => ({ ...sampleState(), goals: [structuredClone(spanish)], tasks: [
  ...sampleState().tasks,
  task({ id: "g-t1", title: "100 words", goalId: "g1", stageId: "s1", done: true }),
  task({ id: "g-t2", title: "Book tutor", goalId: "g1", stageId: "s2" }),
  task({ id: "g-t3", title: "Practise 20 min", goalId: "g1", stageId: "s2", repeat: "daily", date: TODAY, streak: 4, doneCount: 12 }),
] });

test("add_goal in an existing matrix, with stages in order", () => {
  const { state, result } = call("add_goal", { title: "Run a 10K", matrix: "Personal", why: "Health", target_date: "2027-05-01",
    stages: ["Base", "Build", "Race"] });
  const goal = state.goals.at(-1);
  assert.deepEqual([goal.boardId, goal.title, goal.why, goal.targetDate, goal.stages.map(s => s.title)],
    ["b1", "Run a 10K", "Health", "2027-05-01", ["Base", "Build", "Race"]]);
  assert.equal(result.matrix, "Personal");
});

test("add_goal with new_matrix creates a matrix named after the goal", () => {
  const { state, result } = call("add_goal", { title: "Ship side project", new_matrix: true });
  const board = state.boards.at(-1);
  assert.equal(board.name, "Ship side project");
  assert.equal(state.goals.at(-1).boardId, board.id);
  assert.equal(result.matrix, "Ship side project");
});

test("add_goal needs a matrix or new_matrix, and a real target date", () => {
  assert.match(call("add_goal", { title: "X" }).error, /matrix.*new_matrix/);
  assert.match(call("add_goal", { title: "X", new_matrix: true, target_date: "someday" }).error, /target_date/);
});

test("add_stage appends to a goal found by title", () => {
  const { state } = call("add_stage", { goal: "learn spanish", title: "Trip-ready" }, goalState());
  assert.deepEqual(state.goals[0].stages.map(s => s.title), ["Basics", "Conversation", "Trip-ready"]);
});

test("add_task into a goal and stage uses the goal's matrix and defaults to Schedule", () => {
  const { state, result } = call("add_task", { title: "Watch a show", goal: "Learn Spanish", stage: "Conversation" }, goalState());
  const added = state.tasks.at(-1);
  assert.deepEqual([added.boardId, added.goalId, added.stageId, added.q], ["b1", "g1", "s2", 2]);
  assert.deepEqual([result.goal, result.stage], ["Learn Spanish", "Conversation"]);
});

test("add_task refuses a goal from another matrix and an unknown stage", () => {
  assert.match(call("add_task", { title: "x", goal: "g1", matrix: "Work" }, goalState()).error, /Personal/);
  assert.match(call("add_task", { title: "x", goal: "g1", stage: "Nope" }, goalState()).error, /Basics, Conversation/);
});

test("a repeating task without a date starts today", () => {
  const added = call("add_task", { title: "Stretch", repeat: "daily" }).state.tasks.at(-1);
  assert.deepEqual([added.repeat, added.date], ["daily", TODAY]);
  assert.match(call("add_task", { title: "x", repeat: "hourly" }).error, /daily, weekdays, weekly/);
});

test("complete_task on a repeating task records a session instead of finishing it", () => {
  const { state, result } = call("complete_task", { id: "g-t3" }, goalState());
  const practice = state.tasks.find(t => t.id === "g-t3");
  assert.deepEqual([practice.done, practice.date, practice.streak, practice.doneCount], [false, "2026-11-28", 5, 13]);
  assert.deepEqual([result.streak, result.sessions, result.next_date], [5, 13, "2026-11-28"]);
});

test("update_task links and unlinks a goal; moving matrix drops a goal from the old one", () => {
  const linked = call("update_task", { id: "t1", goal: "Learn Spanish", stage: "Basics" }, goalState()).state;
  assert.deepEqual([linked.tasks[0].goalId, linked.tasks[0].stageId], ["g1", "s1"]);
  const unlinked = call("update_task", { id: "g-t2", goal: "" }, goalState()).state.tasks.find(t => t.id === "g-t2");
  assert.deepEqual([unlinked.goalId, unlinked.stageId], ["", ""]);
  const moved = call("update_task", { id: "g-t2", matrix: "Work" }, goalState()).state.tasks.find(t => t.id === "g-t2");
  assert.deepEqual([moved.boardId, moved.goalId, moved.stageId], ["b2", "", ""]);
});

test("list_goals reports progress of one-off tasks, stages and practice", () => {
  const { result } = call("list_goals", {}, goalState());
  const [goal] = result.goals;
  assert.deepEqual({ ...goal, stages: undefined, practice: undefined }, { id: "g1", title: "Learn Spanish", matrix: "Personal", why: "Trip",
    target_date: "2027-03-31", done: false, progress: { done: 1, total: 2 }, stages: undefined, practice: undefined });
  assert.deepEqual(goal.stages, [{ id: "s1", title: "Basics", open: 0, done: 1 }, { id: "s2", title: "Conversation", open: 2, done: 0 }]);
  assert.deepEqual(goal.practice, [{ id: "g-t3", title: "Practise 20 min", repeat: "daily", next_date: TODAY, streak: 4, sessions: 12 }]);
});

test("list_tasks filters by goal", () => {
  assert.deepEqual(ids(call("list_tasks", { goal: "Learn Spanish", status: "all" }, goalState())).sort(), ["g-t1", "g-t2", "g-t3"]);
});
