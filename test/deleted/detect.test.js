import { test } from "node:test";
import assert from "node:assert/strict";
import { findDeletions, returnedItemIds, describeEntry } from "../../src/deleted/detect.js";
import { NOW, planner, without } from "./fixtures.js";

test("nothing removed records nothing", () => {
  assert.deepEqual(findDeletions(planner(), planner(), NOW), []);
});

test("a task moved to another matrix is not a deletion", () => {
  const after = planner();
  after.tasks[0].boardId = "b2";
  assert.deepEqual(findDeletions(planner(), after, NOW), []);
});

test("a removed task becomes one task entry with its position and matrix name", () => {
  const before = planner();
  const after = { ...before, tasks: without(before.tasks, "t4") };
  assert.deepEqual(findDeletions(before, after, NOW), [{
    kind: "task", itemId: "t4", title: "Pay invoice", deletedAt: NOW,
    payload: { task: before.tasks[3], position: 3, boardName: "Work" },
  }]);
});

test("a removed matrix takes its tasks and goals into one entry", () => {
  const before = planner();
  const after = { boards: [before.boards[1]], goals: [], tasks: [before.tasks[3]] };
  const entries = findDeletions(before, after, NOW);
  assert.equal(entries.length, 1);
  const [entry] = entries;
  assert.deepEqual([entry.kind, entry.itemId, entry.title], ["matrix", "b1", "Personal"]);
  assert.deepEqual(entry.payload.board, before.boards[0]);
  assert.equal(entry.payload.position, 0);
  assert.deepEqual(entry.payload.tasks.map(t => t.id), ["t1", "t2", "t3"]);
  assert.deepEqual(entry.payload.goals.map(g => g.id), ["g1"]);
});

test("a removed goal remembers the tasks it unlinked", () => {
  const before = planner();
  const after = { ...before, goals: [], tasks: before.tasks.map(t => ({ ...t, goalId: "", stageId: "" })) };
  const [entry] = findDeletions(before, after, NOW);
  assert.deepEqual([entry.kind, entry.itemId, entry.title], ["goal", "g1", "Learn Spanish"]);
  assert.deepEqual(entry.payload.goal, before.goals[0]);
  assert.deepEqual(entry.payload.tasks, []);
  assert.deepEqual(entry.payload.links, [{ taskId: "t2", stageId: "s1" }, { taskId: "t3", stageId: "s2" }]);
});

test("a task removed with its goal goes inside the goal entry", () => {
  const before = planner();
  const after = { ...before, goals: [], tasks: [before.tasks[0], { ...before.tasks[2], goalId: "", stageId: "" }, before.tasks[3]] };
  const entries = findDeletions(before, after, NOW);
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].payload.tasks.map(t => t.id), ["t2"]);
  assert.deepEqual(entries[0].payload.links, [{ taskId: "t3", stageId: "s2" }]);
});

test("a removed stage remembers its goal and tasks", () => {
  const before = planner();
  const after = structuredClone(before);
  after.goals[0].stages = [before.goals[0].stages[1]];
  after.tasks[1].stageId = "";
  assert.deepEqual(findDeletions(before, after, NOW), [{
    kind: "stage", itemId: "s1", title: "Basics", deletedAt: NOW,
    payload: { goalId: "g1", goalTitle: "Learn Spanish", stage: { id: "s1", title: "Basics" }, position: 0, taskIds: ["t2"] },
  }]);
});

test("returnedItemIds lists matrix, goal, stage and task ids", () => {
  assert.deepEqual([...returnedItemIds(planner())].sort(), ["b1", "b2", "g1", "s1", "s2", "t1", "t2", "t3", "t4"]);
});

test("describeEntry summarises each kind", () => {
  const before = planner();
  const matrix = findDeletions(before, { boards: [before.boards[1]], goals: [], tasks: [before.tasks[3]] }, NOW)[0];
  assert.equal(describeEntry(matrix), "3 tasks, 1 goal");
  const goal = findDeletions(before, { ...before, goals: [], tasks: before.tasks.map(t => ({ ...t, goalId: "", stageId: "" })) }, NOW)[0];
  assert.equal(describeEntry(goal), "2 stages, 2 tasks");
  const stageAfter = structuredClone(before);
  stageAfter.goals[0].stages = [before.goals[0].stages[1]];
  stageAfter.tasks[1].stageId = "";
  assert.equal(describeEntry(findDeletions(before, stageAfter, NOW)[0]), "in “Learn Spanish” · 1 task");
  const taskEntry = findDeletions(before, { ...before, tasks: without(before.tasks, "t4") }, NOW)[0];
  assert.equal(describeEntry(taskEntry), "in “Work”");
});
