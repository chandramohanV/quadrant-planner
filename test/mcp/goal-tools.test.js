import { test } from "node:test";
import assert from "node:assert/strict";
import { TODAY, task, call, ids, spanish, goalState } from "../helpers/tool-state.js";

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

test("list_goals filters by persona", () => {
  const state = goalState();
  assert.equal(call("list_goals", { persona: "personal" }, state).result.goals.length, 1);
  assert.equal(call("list_goals", { persona: "work" }, state).result.goals.length, 0);
  assert.match(call("list_goals", { persona: "play" }, state).error, /persona must be "work" or "personal"/);
});

test("add_goal new_matrix creates a personal matrix", () => {
  assert.equal(call("add_goal", { title: "Run", new_matrix: true }).state.boards.at(-1).persona, "personal");
});
