import { test } from "node:test";
import assert from "node:assert/strict";
import { runTool } from "../../src/mcp/tools.js";
import { sampleState, task, TODAY } from "../helpers/tool-state.js";

const DELETED_AT = Date.parse("2026-11-26T08:00:00Z");
const invoice = task({ id: "t9", boardId: "b2", title: "Old invoice" });
const taskEntry = { id: "d1", kind: "task", itemId: "t9", title: "Old invoice", deletedAt: DELETED_AT,
  payload: { task: invoice, position: 0, boardName: "Work" } };
const stageEntry = { id: "d2", kind: "stage", itemId: "s9", title: "Basics", deletedAt: DELETED_AT,
  payload: { goalId: "g9", goalTitle: "Learn Spanish", stage: { id: "s9", title: "Basics" }, position: 0, taskIds: [] } };
const call = (name, args = {}, deleted = [taskEntry, stageEntry]) =>
  runTool(name, args, { state: sampleState(), deleted, today: TODAY, newId: () => "n1", now: 1000, timeZone: "Europe/Amsterdam" });

test("list_deleted lists entries with an ISO date and detail", () => {
  const outcome = call("list_deleted");
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.result.items[0], { id: "d1", kind: "task", title: "Old invoice", deletedAt: "2026-11-26T08:00:00.000Z", detail: "in “Work”" });
  assert.equal(outcome.state, undefined);
});

test("restore_deleted puts the item back", () => {
  const outcome = call("restore_deleted", { id: "d1" });
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.state.tasks[0], invoice);
  assert.deepEqual(outcome.result, { restored: "Old invoice", kind: "task", note: "" });
});

test("restore_deleted with an unknown id says how to find ids", () => {
  assert.deepEqual(call("restore_deleted", { id: "nope" }), { ok: false, error: 'No deleted item with id "nope". Use list_deleted to find ids.' });
});

test("restore_deleted passes on a refusal", () => {
  assert.deepEqual(call("restore_deleted", { id: "d2" }), { ok: false, error: "Restore the goal “Learn Spanish” first" });
});
