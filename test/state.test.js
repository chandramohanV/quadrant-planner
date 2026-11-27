import { test } from "node:test";
import assert from "node:assert/strict";
import { validateState, loadState, saveState } from "../src/state.js";
import { createFakeD1 } from "./fake-d1.js";

const validTask = (over = {}) => ({ id: "t1", boardId: "b1", q: 2, title: "Plan", notes: "", date: "2026-11-27",
  time: "09:00", dur: 30, done: false, created: 1764000000000, ...over });
const validState = (over = {}) => ({ boards: [{ id: "b1", name: "Personal" }], tasks: [validTask()], ...over });

test("validateState accepts a valid state", () => {
  assert.deepEqual(validateState(validState()), { ok: true, state: validState() });
});

test("validateState accepts empty lists", () => {
  assert.equal(validateState({ boards: [], tasks: [] }).ok, true);
});

test("validateState drops unknown fields", () => {
  const result = validateState(validState({ view: "list", tasks: [validTask({ extra: 1 })] }));
  assert.deepEqual(result.state, validState());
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
  const result = await saveState(db, validState({ boards: [{ id: "b1", name: "P" }, { id: "b2", name: "W" }] }), 4);
  assert.deepEqual(result, { ok: true, rev: 5 });
  assert.equal(db.batches.length, 1);
  const [bump, first, second, ...inserts] = db.batches[0];
  assert.match(bump.sql, /^UPDATE meta SET rev/);
  assert.deepEqual(bump.args, [5, 4]);
  assert.match(first.sql, /^DELETE FROM tasks/);
  assert.match(second.sql, /^DELETE FROM boards/);
  assert.equal(inserts.length, 3);
  assert.deepEqual(inserts[1].args, ["b2", "W", 1]);
  assert.deepEqual(inserts[2].args, ["t1", "b1", 2, "Plan", "", "2026-11-27", "09:00", 30, 0, 1764000000000, 0]);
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
  assert.deepEqual(await loadState(db), { rev: 7, ...validState({ tasks: [validTask({ done: true })] }) });
});
