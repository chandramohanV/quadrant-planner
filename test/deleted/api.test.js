import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../../src/worker.js";
import { createFakeD1 } from "../helpers/fake-d1.js";
import { NOW } from "./fixtures.js";

const SECRET = "s3cret";
const boardRow = { id: "b1", name: "Personal", position: 0 };
const task = { id: "t1", boardId: "b1", q: 2, title: "Plan", notes: "", date: "", time: "", dur: 30, done: false, created: 1,
  remindBy: [], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0 };
const taskEntry = { id: "d1", kind: "task", item_id: "t1", title: "Plan", deleted_at: NOW,
  payload: JSON.stringify({ task, position: 0, boardName: "Personal" }) };
const stageEntry = { id: "d2", kind: "stage", item_id: "s1", title: "Basics", deleted_at: NOW + 1,
  payload: JSON.stringify({ goalId: "g1", goalTitle: "Learn Spanish", stage: { id: "s1", title: "Basics" }, position: 0, taskIds: [] }) };

const envWith = db => ({ DB: db, APP_PASSWORD: SECRET, ASSETS: { fetch: async () => new Response("asset") } });
const call = (db, path, { method = "GET", auth = SECRET } = {}) => worker.fetch(new Request(`https://x${path}`, {
  method, headers: auth ? { Authorization: `Bearer ${auth}` } : {},
}), envWith(db));
const plannerDb = () => createFakeD1({ rev: 3, boards: [boardRow], tasks: [], deleted_items: [taskEntry, stageEntry] });

test("lists deleted items newest first with a detail line", async () => {
  const res = await call(plannerDb(), "/api/deleted");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { items: [
    { id: "d2", kind: "stage", title: "Basics", deletedAt: NOW + 1, detail: "in “Learn Spanish” · 0 tasks" },
    { id: "d1", kind: "task", title: "Plan", deletedAt: NOW, detail: "in “Personal”" },
  ] });
});

test("restoring a task saves it and returns the new state", async () => {
  const db = plannerDb();
  const res = await call(db, "/api/deleted/d1/restore", { method: "POST" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.rev, 4);
  assert.deepEqual(body.tasks, [{ ...task, status: "", blockedReason: "", doneAt: 0 }]); // the stored task predates progress
  assert.equal(body.note, "");
  assert.equal(db.batches.length, 1);
  assert.ok(db.batches[0].some(s => /^DELETE FROM deleted_items/.test(s.sql) && s.args[0] === "d1"), "the entry is dropped");
});

test("restoring an id that is no longer there is a 404", async () => {
  const db = plannerDb();
  db.tables.deleted_items = [stageEntry];
  const res = await call(db, "/api/deleted/d1/restore", { method: "POST" });
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: "Not in Recently deleted any more" });
  assert.equal(db.batches.length, 0);
});

test("a refused restore is a 409 with the reason", async () => {
  const res = await call(plannerDb(), "/api/deleted/d2/restore", { method: "POST" });
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: "Restore the goal “Learn Spanish” first" });
});

test("other methods and paths are refused", async () => {
  assert.equal((await call(plannerDb(), "/api/deleted", { method: "POST" })).status, 405);
  assert.equal((await call(plannerDb(), "/api/deleted/d1/restore")).status, 405);
  assert.equal((await call(plannerDb(), "/api/deleted/d1")).status, 404);
});

test("deleted items need sign-in", async () => {
  assert.equal((await call(plannerDb(), "/api/deleted", { auth: null })).status, 401);
});
