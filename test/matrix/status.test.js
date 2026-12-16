import { test } from "node:test";
import assert from "node:assert/strict";
import { setStatus, setDone, statusProblem, withStatusDefaults, STATUSES, MAX_BLOCKED_REASON } from "../../src/matrix/status.js";
import { task } from "../helpers/tool-state.js";

const untracked = task({ status: "", blockedReason: "" });
const tracked = (status, over = {}) => task({ status, done: status === "done", blockedReason: "", ...over });
const pick = ({ status, done, blockedReason }) => ({ status, done, blockedReason });

test("setStatus starts tracking and keeps done in step", () => {
  assert.deepEqual(pick(setStatus(untracked, "doing")), { status: "doing", done: false, blockedReason: "" });
  assert.deepEqual(pick(setStatus(untracked, "done")), { status: "done", done: true, blockedReason: "" });
});

test("setStatus returns a new task and leaves the old one alone", () => {
  const result = setStatus(untracked, "todo");
  assert.notEqual(result, untracked);
  assert.equal(untracked.status, "");
});

test("setStatus keeps a trimmed reason only for blocked", () => {
  assert.equal(setStatus(untracked, "blocked", "  Waiting on key  ").blockedReason, "Waiting on key");
  assert.equal(setStatus(untracked, "doing", "Waiting on key").blockedReason, "");
});

test("setStatus cuts a long reason to the limit", () => {
  assert.equal(setStatus(untracked, "blocked", "x".repeat(250)).blockedReason.length, MAX_BLOCKED_REASON);
});

test("setStatus to not tracked leaves done as it was", () => {
  assert.deepEqual(pick(setStatus(tracked("done"), "")), { status: "", done: true, blockedReason: "" });
});

test("setStatus refuses unknown statuses and repeating tasks", () => {
  assert.throws(() => setStatus(untracked, "x"), /Unknown status/);
  const repeating = task({ repeat: "daily", date: "2026-12-01", status: "" });
  assert.throws(() => setStatus(repeating, "todo"), /repeating/);
  assert.equal(setStatus(repeating, "").status, "");
});

test("setDone moves a tracked task between done and to do", () => {
  assert.deepEqual(pick(setDone(tracked("blocked", { blockedReason: "Why" }), true)), { status: "done", done: true, blockedReason: "" });
  assert.deepEqual(pick(setDone(tracked("done"), false)), { status: "todo", done: false, blockedReason: "" });
});

test("setDone on an untracked task only flips done", () => {
  assert.deepEqual(pick(setDone(untracked, true)), { status: "", done: true, blockedReason: "" });
});

test("statusProblem accepts untracked and consistent tracked tasks", () => {
  assert.equal(statusProblem(untracked), null);
  assert.equal(statusProblem(task({ status: "", done: true, blockedReason: "" })), null);
  for (const status of STATUSES) assert.equal(statusProblem(tracked(status)), null, status);
  assert.equal(statusProblem(tracked("blocked", { blockedReason: "Waiting" })), null);
});

test("statusProblem names each broken rule", () => {
  const broken = [
    tracked("later"), tracked("doing", { done: true }), tracked("done", { done: false }),
    task({ status: "todo", repeat: "daily", date: "2026-12-01", blockedReason: "" }),
    tracked("doing", { blockedReason: "Why" }), tracked("blocked", { blockedReason: "x".repeat(MAX_BLOCKED_REASON + 1) }),
  ];
  for (const t of broken) assert.match(statusProblem(t), /^task "t1" /);
});

test("statusProblem allows a blocked reason of exactly the limit and refuses one more", () => {
  assert.equal(statusProblem(tracked("blocked", { blockedReason: "x".repeat(MAX_BLOCKED_REASON) })), null);
  assert.match(statusProblem(tracked("blocked", { blockedReason: "x".repeat(MAX_BLOCKED_REASON + 1) })), /over 200/);
});

test("withStatusDefaults fills a task saved before progress existed", () => {
  const { status, blockedReason, ...old } = untracked;
  assert.deepEqual(withStatusDefaults(old), untracked);
  assert.deepEqual(withStatusDefaults(tracked("doing")), tracked("doing"));
});

test("setDone stamps the time it was completed and clears it on reopening", () => {
  assert.equal(setDone(untracked, true, 1000).doneAt, 1000);
  assert.equal(setDone(tracked("todo"), true, 1000).doneAt, 1000);
  assert.equal(setDone(task({ done: true, doneAt: 1000 }), false, 2000).doneAt, 0);
  assert.equal(setDone(tracked("done", { doneAt: 1000 }), false, 2000).doneAt, 0);
});

test("setDone on a task that is already done keeps its time", () => {
  assert.equal(setDone(task({ done: true, doneAt: 1000 }), true, 3000).doneAt, 1000);
});

test("setStatus to done stamps the time, leaving done clears it", () => {
  assert.equal(setStatus(untracked, "done", "", 5000).doneAt, 5000);
  assert.equal(setStatus(tracked("done", { doneAt: 5000 }), "doing", "", 6000).doneAt, 0);
  assert.equal(setStatus(tracked("done", { doneAt: 5000 }), "done", "", 6000).doneAt, 5000);
  assert.equal(setStatus(tracked("done", { doneAt: 5000 }), "", "", 6000).doneAt, 5000);
});

test("statusProblem refuses a doneAt that is negative, fractional or on a task that is not done", () => {
  assert.match(statusProblem(task({ doneAt: -1 })), /doneAt/);
  assert.match(statusProblem(task({ done: true, doneAt: 1.5 })), /doneAt/);
  assert.match(statusProblem(task({ done: false, doneAt: 5 })), /doneAt/);
  assert.equal(statusProblem(task({ done: true, doneAt: 5 })), null);
  assert.equal(statusProblem(task({ done: true, doneAt: 0 })), null);
});

test("withStatusDefaults gives older tasks doneAt 0", () => {
  assert.equal(withStatusDefaults({ id: "t" }).doneAt, 0);
});
