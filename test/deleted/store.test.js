import { test } from "node:test";
import assert from "node:assert/strict";
import { listDeleted, purgeDeleted, KEEP_DELETED_MS } from "../../src/deleted/store.js";
import { saveState } from "../../src/state/store.js";
import { defaultPersonas } from "../../src/personas/validate.js";
import { createFakeD1 } from "../helpers/fake-d1.js";
import { NOW } from "./fixtures.js";

const boardRow = { id: "b1", name: "Personal", position: 0 };
const taskRow = { id: "t1", board_id: "b1", q: 2, title: "Plan", notes: "", date: "", time: "", dur: 30, done: 0, created: 1, position: 0 };
const state = tasks => ({ boards: [{ id: "b1", name: "Personal", persona: "personal" }], goals: [], tasks, personas: defaultPersonas() });
const savedTask = { id: "t1", boardId: "b1", q: 2, title: "Plan", notes: "", date: "", time: "", dur: 30, done: false, created: 1,
  remindBy: [], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0, status: "", blockedReason: "", doneAt: 0 };
const deletedRow = (over = {}) => ({ id: "d1", kind: "task", item_id: "t1", title: "Plan", deleted_at: NOW,
  payload: JSON.stringify({ task: savedTask, position: 0, boardName: "Personal" }), ...over });
const options = { now: NOW, newId: () => "d-new" };

test("keeps deleted items for 30 days", () => {
  assert.equal(KEEP_DELETED_MS, 30 * 24 * 3600 * 1000);
});

test("saving without a task records it as deleted in the same batch", async () => {
  const db = createFakeD1({ rev: 1, boards: [boardRow], tasks: [taskRow] });
  assert.deepEqual(await saveState(db, state([]), 1, options), { ok: true, rev: 2 });
  assert.equal(db.batches.length, 1);
  const record = db.batches[0].at(-1);
  assert.match(record.sql, /^INSERT INTO deleted_items/);
  const [id, kind, itemId, title, deletedAt, payload] = record.args;
  assert.deepEqual([id, kind, itemId, title, deletedAt], ["d-new", "task", "t1", "Plan", NOW]);
  assert.deepEqual(JSON.parse(payload), { task: savedTask, position: 0, boardName: "Personal" });
});

test("saving an item that is back drops its deleted entry", async () => {
  const db = createFakeD1({ rev: 1, boards: [boardRow], tasks: [], deleted_items: [deletedRow()] });
  await saveState(db, state([savedTask]), 1, options);
  const drop = db.batches[0].find(s => /^DELETE FROM deleted_items/.test(s.sql));
  assert.deepEqual(drop.args, ["d1"]);
});

test("a stale save records nothing", async () => {
  const db = createFakeD1({ rev: 2, boards: [boardRow], tasks: [taskRow] });
  assert.deepEqual(await saveState(db, state([]), 1, options), { ok: false, rev: 2 });
  assert.equal(db.batches.length, 0);
});

test("listDeleted parses entries newest first", async () => {
  const db = createFakeD1({ deleted_items: [deletedRow(), deletedRow({ id: "d2", deleted_at: NOW + 5 })] });
  const entries = await listDeleted(db);
  assert.deepEqual(entries.map(e => e.id), ["d2", "d1"]);
  assert.deepEqual(entries[1], { id: "d1", kind: "task", itemId: "t1", title: "Plan", deletedAt: NOW,
    payload: { task: savedTask, position: 0, boardName: "Personal" } });
});

test("purgeDeleted removes entries older than the cutoff", async () => {
  const db = createFakeD1();
  await purgeDeleted(db, NOW);
  assert.deepEqual(db.runs, [{ sql: "DELETE FROM deleted_items WHERE deleted_at < ?", args: [NOW] }]);
});
