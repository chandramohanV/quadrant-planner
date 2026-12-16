import { test } from "node:test";
import assert from "node:assert/strict";
import { runTool } from "../../src/mcp/tools.js";
import { personasProblem } from "../../src/personas/validate.js";
import { TODAY, NOW, task, sampleState, call, ids } from "../helpers/tool-state.js";

test("list_matrices counts open and done", () => {
  const { result } = call("list_matrices");
  assert.deepEqual(result.matrices, [
    { id: "b1", name: "Personal", persona: "personal", open_tasks: 2, done_tasks: 1 },
    { id: "b2", name: "Work", persona: "work", open_tasks: 2, done_tasks: 0 },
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
    due_date: TODAY, due_time: "09:00", duration_minutes: 30, notes: "", done: false, remind_by: [], remind_before: 60, remind_at: "", goal: "", stage: "", repeat: "", progress: "not_tracked", blocked_reason: "", done_at: "" });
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
    dur: 30, done: false, created: 1000, remindBy: ["phone", "email"], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0, status: "", blockedReason: "", doneAt: 0 });
  assert.equal(result.id, added.id);
  assert.equal(result.matrix, "Personal");
});

test("add_task stores a deadline and options", () => {
  const { state } = call("add_task", { title: "Send invoice", matrix: "Work", quadrant: 2, due_date: "2026-11-28",
    due_time: "17:00", duration_minutes: 45, notes: "PDF" });
  assert.deepEqual(state.tasks.at(-1), { id: state.tasks.at(-1).id, boardId: "b2", q: 2, title: "Send invoice",
    notes: "PDF", date: "2026-11-28", time: "17:00", dur: 45, done: false, created: 1000, remindBy: ["email"], remindBefore: 1440, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0, status: "", blockedReason: "", doneAt: 0 });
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
  assert.equal(added.state.boards.at(-1).persona, "personal");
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

/* ---------- progress ---------- */

const withTasks = (...tasks) => ({ ...sampleState(), tasks });
const stored = (result, id = "t1") => result.state.tasks.find(t => t.id === id);

test("add_task with progress stores the matching status", () => {
  const added = call("add_task", { title: "Ship", progress: "in_progress" });
  assert.equal(stored(added, added.result.id).status, "doing");
  assert.equal(added.result.progress, "in_progress");
  assert.equal(call("add_task", { title: "Ship", progress: "sideways" }).ok, false);
});

test("update_task sets progress and blocked_reason", () => {
  const { result } = call("update_task", { id: "t1", progress: "blocked", blocked_reason: "API key" });
  assert.equal(result.progress, "blocked");
  assert.equal(result.blocked_reason, "API key");
});

test("update_task with only blocked_reason edits a blocked task's reason", () => {
  const state = withTasks(task({ status: "blocked", blockedReason: "old" }));
  const updated = call("update_task", { id: "t1", blocked_reason: "x" }, state);
  assert.equal(updated.result.progress, "blocked");
  assert.equal(updated.result.blocked_reason, "x");
  assert.equal(call("update_task", { id: "t1", blocked_reason: "x" }).ok, false);
});

test("update_task refuses progress on a repeating task", () => {
  const state = withTasks(task({ repeat: "daily", date: TODAY }));
  assert.equal(call("update_task", { id: "t1", progress: "todo" }, state).ok, false);
});

test("update_task making a tracked task repeat clears its progress", () => {
  const state = withTasks(task({ status: "doing" }));
  const { ok, result } = call("update_task", { id: "t1", repeat: "daily" }, state);
  assert.equal(ok, true);
  assert.equal(result.progress, "not_tracked");
});

test("complete_task moves a tracked task between done and to do", () => {
  const state = withTasks(task({ status: "doing" }));
  const completed = call("complete_task", { id: "t1" }, state);
  assert.equal(completed.result.progress, "done");
  assert.equal(call("complete_task", { id: "t1", done: false }, completed.state).result.progress, "todo");
});

test("list_tasks filters by progress", () => {
  const state = withTasks(task({ id: "a" }), task({ id: "b", status: "blocked", blockedReason: "x" }), task({ id: "c", status: "todo" }));
  assert.deepEqual(ids(call("list_tasks", { progress: "blocked" }, state)), ["b"]);
  assert.deepEqual(ids(call("list_tasks", { progress: "tracked" }, state)).sort(), ["b", "c"]);
  assert.equal(call("list_tasks", { progress: "done" }, state).ok, false);
});

const PERSONA_ERROR = /persona must be "work" or "personal"/;

test("list_matrices, list_tasks filter by persona", () => {
  assert.deepEqual(call("list_matrices", { persona: "work" }).result.matrices.map(m => m.id), ["b2"]);
  assert.deepEqual(ids(call("list_tasks", { persona: "work" })).sort(), ["t2", "t3"]);
  assert.deepEqual(ids(call("list_tasks", { persona: "personal" })), ["t1", "t5"]);
});

test("persona filters reject unknown personas", () => {
  assert.match(call("list_matrices", { persona: "play" }).error, PERSONA_ERROR);
  assert.match(call("list_tasks", { persona: "play" }).error, PERSONA_ERROR);
});

test("add_matrix takes a persona, defaulting to personal", () => {
  assert.equal(call("add_matrix", { name: "Ops", persona: "work" }).state.boards.at(-1).persona, "work");
  assert.match(call("add_matrix", { name: "Ops", persona: "play" }).error, PERSONA_ERROR);
});

test("rename_matrix moves a matrix to another persona", () => {
  const { state, result } = call("rename_matrix", { matrix: "Work", persona: "personal" });
  assert.equal(result.persona, "personal");
  assert.equal(state.boards.find(b => b.id === "b2").name, "Work");
  assert.match(call("rename_matrix", { matrix: "Work", persona: "play" }).error, PERSONA_ERROR);
});

test("moving a matrix clears the default matrix it was for its persona", () => {
  const start = sampleState();
  start.personas = start.personas.map(p => (p.id === "work" ? { ...p, defaultBoardId: "b2" } : p));
  const { state } = call("rename_matrix", { matrix: "Work", persona: "personal" }, start);
  assert.equal(state.personas.find(p => p.id === "work").defaultBoardId, "");
  assert.equal(personasProblem(state.personas, state.boards), null);
});

test("renaming a matrix keeps the default matrix", () => {
  const start = sampleState();
  start.personas = start.personas.map(p => (p.id === "work" ? { ...p, defaultBoardId: "b2" } : p));
  const { state } = call("rename_matrix", { matrix: "Work", name: "Job" }, start);
  assert.equal(state.personas.find(p => p.id === "work").defaultBoardId, "b2");
});

/* ---------- done_at ---------- */

test("complete_task records when the task was done and reopening clears it", () => {
  const done = call("complete_task", { id: "t1" });
  assert.equal(done.result.done_at, new Date(NOW).toISOString());
  assert.equal(done.state.tasks.find(t => t.id === "t1").doneAt, NOW);
  const reopened = call("complete_task", { id: "t1", done: false }, done.state);
  assert.equal(reopened.result.done_at, "");
  assert.equal(reopened.state.tasks.find(t => t.id === "t1").doneAt, 0);
});

test("update_task with progress done records the time", () => {
  const { result } = call("update_task", { id: "t1", progress: "done" });
  assert.equal(result.done_at, new Date(NOW).toISOString());
});

test("recording a session on a repeating task leaves doneAt 0", () => {
  const state = sampleState();
  state.tasks[0] = { ...state.tasks[0], repeat: "daily", date: TODAY };
  assert.equal(call("complete_task", { id: "t1" }, state).state.tasks[0].doneAt, 0);
});
