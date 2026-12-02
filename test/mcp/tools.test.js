import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS } from "../../src/mcp/tools.js";
import { call } from "../helpers/tool-state.js";

test("TOOLS lists the 13 tools with input schemas", () => {
  assert.deepEqual(TOOLS.map(t => t.name).sort(), ["add_goal", "add_matrix", "add_stage", "add_task", "complete_task", "delete_task",
    "list_deleted", "list_goals", "list_matrices", "list_tasks", "rename_matrix", "restore_deleted", "update_task"]);
  for (const tool of TOOLS) assert.equal(tool.inputSchema.type, "object");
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
