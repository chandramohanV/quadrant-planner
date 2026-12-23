import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// public/task-form.js is a classic browser script, so load it the way the page does: as a script defining a global.
const source = readFileSync(new URL("../public/task-form.js", import.meta.url), "utf8");
const TaskForm = vm.runInNewContext(`${source}\nTaskForm`);

test("the More options line names only the matrix when nothing else is set", () => {
  assert.equal(TaskForm.moreSummary({ matrixName: "Product" }), "Product");
});

test("the More options line lists everything that is set, in order", () => {
  const all = { matrixName: "Product", goalTitle: "Ship v2", repeatLabel: "Every day", hasReminder: true, statusLabel: "In progress", hasNotes: true };
  assert.equal(TaskForm.moreSummary(all), "Product · Ship v2 · Every day · Reminder · In progress · Notes");
});

test("unset parts are skipped", () => {
  const some = { matrixName: "Product", goalTitle: "", repeatLabel: undefined, hasReminder: false, statusLabel: "", hasNotes: true };
  assert.equal(TaskForm.moreSummary(some), "Product · Notes");
  assert.equal(TaskForm.moreSummary({}), "");
});

test("minutes below 1 are a problem, an empty box is not", () => {
  for (const text of ["0", "-5", "0.2"]) assert.equal(TaskForm.minutesProblem(text), "Minutes must be 1 or more");
  for (const text of ["", "1", "7", "30"]) assert.equal(TaskForm.minutesProblem(text), "");
});
