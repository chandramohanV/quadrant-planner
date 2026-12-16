import { test } from "node:test";
import assert from "node:assert/strict";
import { findDeletions } from "../../src/deleted/detect.js";
import { restoreEntry } from "../../src/deleted/restore.js";
import { validateState } from "../../src/state/validate.js";
import { NOW, planner, without } from "./fixtures.js";

// Deletes with `change`, then returns the single entry it produced and the state after it.
function deleteWith(change, before = planner()) {
  const after = change(structuredClone(before));
  const entries = findDeletions(before, after, NOW);
  assert.equal(entries.length, 1, "expected exactly one entry");
  return { entry: entries[0], after };
}
const restored = (state, entry) => {
  const result = restoreEntry(state, entry);
  assert.equal(result.ok, true, result.error);
  assert.equal(validateState(result.state).ok, true, validateState(result.state).error);
  return result;
};
const unlinkGoal = s => ({ ...s, goals: [], tasks: s.tasks.map(t => ({ ...t, goalId: "", stageId: "" })) });
const removeMatrix = (s, id) => ({ ...s, boards: without(s.boards, id), goals: s.goals.filter(g => g.boardId !== id), tasks: s.tasks.filter(t => t.boardId !== id) });

test("a task comes back at its old position", () => {
  const { entry, after } = deleteWith(s => ({ ...s, tasks: without(s.tasks, "t2") }));
  const { state, note } = restored(after, entry);
  assert.deepEqual(state.tasks.map(t => t.id), ["t1", "t2", "t3", "t4"]);
  assert.deepEqual(state.tasks[1], planner().tasks[1]);
  assert.equal(note, "");
});

test("a task whose matrix is gone goes to the first matrix with a note", () => {
  const { entry, after } = deleteWith(s => ({ ...s, tasks: without(s.tasks, "t4") }));
  const { state, note } = restored(removeMatrix(after, "b2"), entry);
  assert.equal(state.tasks.find(t => t.id === "t4").boardId, "b1");
  assert.equal(note, "Put in “Personal” because its matrix was deleted");
});

test("a task whose goal is gone comes back without a goal", () => {
  const { entry, after } = deleteWith(s => ({ ...s, tasks: without(s.tasks, "t2") }));
  const { state } = restored(unlinkGoal(after), entry);
  const t2 = state.tasks.find(t => t.id === "t2");
  assert.deepEqual([t2.goalId, t2.stageId], ["", ""]);
});

test("a task whose stage is gone comes back without a stage", () => {
  const { entry, after } = deleteWith(s => ({ ...s, tasks: without(s.tasks, "t2") }));
  after.goals[0].stages = after.goals[0].stages.filter(st => st.id !== "s1");
  const t2 = restored(after, entry).state.tasks.find(t => t.id === "t2");
  assert.deepEqual([t2.goalId, t2.stageId], ["g1", ""]);
});

test("restoring a task with no matrices left is refused", () => {
  const { entry } = deleteWith(s => ({ ...s, tasks: without(s.tasks, "t4") }));
  assert.deepEqual(restoreEntry({ boards: [], goals: [], tasks: [] }, entry), { ok: false, error: "Add a matrix first" });
});

test("a matrix comes back with its tasks and goals", () => {
  const { entry, after } = deleteWith(s => removeMatrix(s, "b1"));
  const { state } = restored(after, entry);
  assert.deepEqual(state.boards.map(b => b.id), ["b1", "b2"]);
  assert.deepEqual(state.goals.map(g => g.id), ["g1"]);
  assert.deepEqual(state.tasks.map(t => t.id).sort(), ["t1", "t2", "t3", "t4"]);
});

test("restoring a matrix skips items that already exist", () => {
  const { entry, after } = deleteWith(s => removeMatrix(s, "b1"));
  const once = restored(after, entry).state;
  const twice = restored(once, entry).state;
  assert.equal(twice.boards.length, 2);
  assert.equal(twice.tasks.length, 4);
  assert.equal(twice.goals.length, 1);
});

test("a goal comes back and re-links tasks that are still free", () => {
  const { entry, after } = deleteWith(unlinkGoal);
  after.tasks.find(t => t.id === "t3").boardId = "b2";
  const { state } = restored(after, entry);
  assert.deepEqual(state.goals.map(g => g.id), ["g1"]);
  const byId = id => state.tasks.find(t => t.id === id);
  assert.deepEqual([byId("t2").goalId, byId("t2").stageId], ["g1", "s1"]);
  assert.equal(byId("t3").goalId, "", "a task moved to another matrix stays unlinked");
});

test("a goal brings back the tasks deleted with it", () => {
  const { entry, after } = deleteWith(s => ({ ...unlinkGoal(s), tasks: without(unlinkGoal(s).tasks, "t2") }));
  const t2 = restored(after, entry).state.tasks.find(t => t.id === "t2");
  assert.deepEqual([t2.goalId, t2.stageId], ["g1", "s1"]);
});

test("a goal whose matrix is gone goes to the first matrix with its tasks", () => {
  const { entry, after } = deleteWith(s => ({ ...unlinkGoal(s), tasks: unlinkGoal(s).tasks.filter(t => t.id !== "t2") }));
  const moved = removeMatrix(after, "b1");
  const { state, note } = restored(moved, entry);
  assert.equal(state.goals[0].boardId, "b2");
  assert.equal(state.tasks.find(t => t.id === "t2").boardId, "b2");
  assert.equal(note, "Put in “Work” because its matrix was deleted");
});

test("a stage whose goal is gone is refused", () => {
  const { entry, after } = deleteWith(s => { s.goals[0].stages.shift(); s.tasks[1].stageId = ""; return s; });
  assert.deepEqual(restoreEntry(unlinkGoal(after), entry), { ok: false, error: "Restore the goal “Learn Spanish” first" });
});

test("a stage comes back at its position with its tasks", () => {
  const { entry, after } = deleteWith(s => { s.goals[0].stages.shift(); s.tasks[1].stageId = ""; return s; });
  const { state } = restored(after, entry);
  assert.deepEqual(state.goals[0].stages.map(st => st.id), ["s1", "s2"]);
  assert.equal(state.tasks.find(t => t.id === "t2").stageId, "s1");
});

test("a task deleted before progress existed comes back not tracked and passes validation", () => {
  const { entry, after } = deleteWith(s => ({ ...s, tasks: without(s.tasks, "t2") }));
  delete entry.payload.task.status;
  delete entry.payload.task.blockedReason;
  delete entry.payload.task.doneAt;
  const { state } = restored(after, entry);
  assert.deepEqual(state.tasks[1], planner().tasks[1]);
  assert.equal(validateState(state).ok, true);
});

test("a matrix restored from an old payload gets the personal persona, a new one keeps its own", () => {
  const { entry, after } = deleteWith(s => removeMatrix(s, "b2"));
  const { persona, ...old } = entry.payload.board;
  const fromOld = restored(after, { ...entry, payload: { ...entry.payload, board: old } });
  assert.equal(fromOld.state.boards.find(b => b.id === "b2").persona, "personal");
  assert.equal(restored(after, entry).state.boards.find(b => b.id === "b2").persona, "work");
  assert.deepEqual(fromOld.state.personas, planner().personas);
});
