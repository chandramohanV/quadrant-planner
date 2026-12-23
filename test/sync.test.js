import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// public/sync.js is a classic browser script, so load it the way the page does: as a script defining a global.
const source = readFileSync(new URL("../public/sync.js", import.meta.url), "utf8");
const loadSync = () => vm.runInNewContext(`${source}\nQuadrantSync`, {
  setTimeout, clearTimeout, JSON, Date, Math, Number, Array, Object, Set, Error, Promise,
});

// Values created inside the vm context have that context's prototypes; compare them as plain JSON.
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
const board = { id: "b1", name: "Personal", persona: "personal" };
const fullTask = { id: "t1", boardId: "b1", q: 2, title: "Plan", notes: "", date: "", time: "", dur: 30, done: false,
  created: 5 };
const data = (title = "Plan") => ({ boards: [board], tasks: [{ ...fullTask, title }] });

function memoryStorage() {
  const items = new Map();
  return {
    getItem: key => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key),
  };
}

function fakeFetch(responder = call => ({ status: 200, body: { rev: call } })) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, ...init });
    const { status, body } = responder(calls.length);
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  };
  return { fetchFn, calls };
}

function setup(responder) {
  const QuadrantSync = loadSync();
  const network = fakeFetch(responder);
  const statuses = [];
  let unauthorized = 0;
  let conflicts = 0;
  const storage = memoryStorage();
  storage.setItem("quadrant-password", "pw");
  const sync = QuadrantSync.createSync({
    fetchFn: network.fetchFn,
    storage,
    onStatus: status => statuses.push(status),
    onUnauthorized: () => { unauthorized++; },
    onConflict: () => { conflicts++; },
  });
  return { QuadrantSync, sync, network, statuses, storage, unauthorizedCount: () => unauthorized,
    conflictCount: () => conflicts };
}

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

test("normalizeData fills missing task fields and rounds minutes", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board], tasks: [{ id: "t1", boardId: "b1", title: "Old", dur: 7.6 }] });
  assert.deepEqual(plain({ ...result.tasks[0], created: 0 }), { id: "t1", boardId: "b1", q: 1, title: "Old", notes: "", date: "",
    time: "", dur: 8, done: false, created: 0, remindBy: [], remindBefore: 60, remindAt: "", goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0, status: "", blockedReason: "", doneAt: 0 });
  assert.equal(Number.isInteger(result.tasks[0].created), true);
});

test("normalizeData drops tasks whose matrix is missing and repeated ids", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board, board], tasks: [fullTask, fullTask, { ...fullTask, id: "t2", boardId: "x" }] });
  assert.equal(result.boards.length, 1);
  assert.deepEqual(result.tasks.map(t => t.id), ["t1"]);
});

test("normalizeData returns null for something that is not a backup", () => {
  const { QuadrantSync } = setup();
  assert.equal(QuadrantSync.normalizeData({ tasks: [] }), null);
  assert.equal(QuadrantSync.normalizeData(null), null);
});

test("fetchState sends the password and returns the data", async () => {
  const { sync, network } = setup(() => ({ status: 200, body: data() }));
  assert.deepEqual(await sync.fetchState(), data());
  assert.equal(network.calls[0].url, "/api/state");
  assert.equal(network.calls[0].headers.Authorization, "Bearer pw");
});

test("fetchState throws Unauthorized on 401", async () => {
  const { QuadrantSync, sync } = setup(() => ({ status: 401 }));
  await assert.rejects(sync.fetchState(), QuadrantSync.Unauthorized);
});

test("schedulePush sends one PUT with the latest data after the delay", async () => {
  const { sync, network, statuses } = setup();
  sync.setBaseline({ boards: [], tasks: [] });
  sync.schedulePush(data("First"));
  sync.schedulePush(data("Second"));
  assert.equal(network.calls.length, 0);
  assert.equal(sync.isDirty(), true);
  mock.timers.tick(600);
  await flush();
  assert.equal(network.calls.length, 1);
  assert.equal(network.calls[0].method, "PUT");
  assert.deepEqual(JSON.parse(network.calls[0].body), data("Second"));
  assert.deepEqual(statuses, ["saving", "saved"]);
  assert.equal(sync.isDirty(), false);
});

test("schedulePush does nothing when data matches what the server has", async () => {
  const { sync, network, statuses } = setup();
  sync.setBaseline(data());
  sync.schedulePush(data());
  mock.timers.tick(600);
  await flush();
  assert.equal(network.calls.length, 0);
  assert.deepEqual(statuses, []);
});

test("a failed push reports an error and retries", async () => {
  const { sync, network, statuses } = setup(call => ({ status: call === 1 ? 503 : 200, body: { rev: 1 } }));
  sync.setBaseline({ boards: [], tasks: [] });
  sync.schedulePush(data());
  mock.timers.tick(600);
  await flush();
  assert.deepEqual(statuses, ["saving", "error"]);
  assert.equal(sync.isDirty(), true);
  mock.timers.tick(5000);
  await flush();
  assert.equal(network.calls.length, 2);
  assert.equal(statuses.at(-1), "saved");
});

test("a push that cannot reach the server retries", async () => {
  const QuadrantSync = loadSync();
  const statuses = [];
  let attempts = 0;
  const offlineSync = QuadrantSync.createSync({
    fetchFn: async () => { attempts++; if (attempts === 1) throw new Error("offline"); return { status: 200, ok: true, json: async () => ({ rev: 1 }) }; },
    storage: memoryStorage(),
    onStatus: status => statuses.push(status),
    onUnauthorized: () => {},
    onConflict: () => {},
  });
  offlineSync.schedulePush(data());
  mock.timers.tick(600);
  await flush();
  assert.equal(statuses.at(-1), "error");
  mock.timers.tick(5000);
  await flush();
  assert.equal(attempts, 2);
  assert.equal(statuses.at(-1), "saved");
});

test("a rejected push (400) is not retried", async () => {
  const { sync, network, statuses } = setup(() => ({ status: 400 }));
  sync.setBaseline({ boards: [], tasks: [] });
  sync.schedulePush(data());
  mock.timers.tick(600);
  await flush();
  mock.timers.tick(60000);
  await flush();
  assert.equal(network.calls.length, 1);
  assert.equal(statuses.at(-1), "rejected");
});

test("401 on push calls onUnauthorized and stops", async () => {
  const { sync, network, unauthorizedCount } = setup(() => ({ status: 401 }));
  sync.setBaseline({ boards: [], tasks: [] });
  sync.schedulePush(data());
  mock.timers.tick(600);
  await flush();
  mock.timers.tick(60000);
  await flush();
  assert.equal(unauthorizedCount(), 1);
  assert.equal(network.calls.length, 1);
});

test("edits made while a push is in flight are pushed afterwards", async () => {
  let release;
  const QuadrantSync = loadSync();
  const bodies = [];
  const sync = QuadrantSync.createSync({
    fetchFn: (url, init) => { bodies.push(JSON.parse(init.body)); return new Promise(r => { release = r; }); },
    storage: memoryStorage(),
    onStatus: () => {},
    onUnauthorized: () => {},
    onConflict: () => {},
  });
  sync.setBaseline({ boards: [], tasks: [] });
  sync.schedulePush(data("First"));
  mock.timers.tick(600);
  sync.schedulePush(data("Second"));
  release({ status: 200, ok: true, json: async () => ({ rev: 1 }) });
  await flush();
  assert.equal(sync.isDirty(), true);
  mock.timers.tick(600);
  await flush();
  assert.deepEqual(bodies.map(b => b.tasks[0].title), ["First", "Second"]);
});

test("normalizeData drops items whose ids are unsafe in HTML", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board, { id: '"><img src=x>', name: "Bad" }],
    tasks: [fullTask, { ...fullTask, id: "bad id" }] });
  assert.deepEqual(result.boards.map(b => b.id), ["b1"]);
  assert.deepEqual(result.tasks.map(t => t.id), ["t1"]);
});

test("saves send the loaded revision, then the revision the server returned", async () => {
  const { sync, network } = setup(call => ({ status: 200, body: { rev: 10 + call } }));
  sync.setBaseline({ rev: 7, boards: [], tasks: [] });
  sync.schedulePush(data("First"));
  mock.timers.tick(600);
  await flush();
  sync.schedulePush(data("Second"));
  mock.timers.tick(600);
  await flush();
  assert.deepEqual(network.calls.map(c => c.headers["If-Match"]), ["7", "11"]);
});

test("setBaseline compares only boards and tasks, not the revision", async () => {
  const { sync, network } = setup();
  sync.setBaseline({ rev: 3, ...data() });
  sync.schedulePush(data());
  mock.timers.tick(600);
  await flush();
  assert.equal(network.calls.length, 0);
});

test("409 on push calls onConflict and stops", async () => {
  const { sync, network, conflictCount } = setup(() => ({ status: 409, body: { rev: 9 } }));
  sync.setBaseline({ rev: 1, boards: [], tasks: [] });
  sync.schedulePush(data());
  mock.timers.tick(600);
  await flush();
  mock.timers.tick(60000);
  await flush();
  assert.equal(conflictCount(), 1);
  assert.equal(network.calls.length, 1);
  assert.equal(sync.isDirty(), false);
});

test("token falls back to the old saved password until a sign-in token is stored", () => {
  const { sync, storage } = setup();
  assert.equal(sync.token(), "pw");
  sync.setToken("tok");
  assert.deepEqual([sync.token(), storage.getItem("quadrant-token"), storage.getItem("quadrant-password")], ["tok", "tok", null]);
  sync.clearToken();
  assert.equal(sync.token(), "");
});

test("requests send the sign-in token", async () => {
  const { sync, network, storage } = setup(() => ({ status: 200, body: { ok: true } }));
  storage.setItem("quadrant-token", "tok");
  await sync.requestJson("/api/account");
  assert.equal(network.calls[0].headers.Authorization, "Bearer tok");
});

test("normalizeData keeps valid reminder fields and defaults the rest", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board], tasks: [
    { ...fullTask, remindBy: ["email", "phone"], remindBefore: 1440 },
    { ...fullTask, id: "t2", remindBy: ["sms", "phone"], remindBefore: 30 },
    { ...fullTask, id: "t3" },
  ] });
  assert.deepEqual(plain(result.tasks.map(t => [t.remindBy, t.remindBefore])), [[["phone", "email"], 1440], [["phone"], 60], [[], 60]]);
});

test("normalizeData keeps a valid remindAt and blanks a malformed one", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board], tasks: [
    { ...fullTask, remindAt: "2026-11-28T08:30" },
    { ...fullTask, id: "t2", remindAt: "soon" },
  ] });
  assert.deepEqual(plain(result.tasks.map(t => t.remindAt)), ["2026-11-28T08:30", ""]);
});

test("client reminder defaults and followQuadrant match the server", async () => {
  const { QuadrantSync } = setup();
  const server = await import("../src/matrix/quadrants.js");
  for (const q of [1, 2, 3, 4]) assert.deepEqual(plain(QuadrantSync.reminderDefaults(q)), server.reminderDefaults(q));
  const untouched = { ...fullTask, q: 1, ...server.reminderDefaults(1) };
  const custom = { ...fullTask, q: 1, remindBy: ["phone"], remindBefore: 15, remindAt: "" };
  for (const t of [untouched, custom]) {
    for (const q of [2, 3, 4]) assert.deepEqual(plain(QuadrantSync.followQuadrant(t, q)), server.followQuadrant(t, q));
  }
});

test("requestJson sends the password and a JSON body", async () => {
  const { sync, network } = setup(() => ({ status: 201, body: { ok: true } }));
  assert.deepEqual(plain(await sync.requestJson("/api/push/subscribe", { method: "POST", body: { endpoint: "e" } })), { ok: true });
  const [call] = network.calls;
  assert.deepEqual([call.url, call.method, call.headers.Authorization, call.headers["Content-Type"], call.body],
    ["/api/push/subscribe", "POST", "Bearer pw", "application/json", '{"endpoint":"e"}']);
});

test("requestJson throws the server's message, or Unauthorized on 401", async () => {
  const failing = setup(() => ({ status: 503, body: { error: "Phone notifications aren't set up" } }));
  await assert.rejects(failing.sync.requestJson("/api/push/test", { method: "POST" }), /aren't set up/);
  const locked = setup(() => ({ status: 401, body: {} }));
  await assert.rejects(locked.sync.requestJson("/api/push/key"), err => err instanceof locked.QuadrantSync.Unauthorized);
});

test("normalizeData keeps goals and drops goal links that don't hold", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({
    boards: [board, { id: "b2", name: "Work" }],
    goals: [{ id: "g1", boardId: "b1", title: "Learn", why: "Trip", targetDate: "2027-01-31", done: false, created: 1,
      stages: [{ id: "s1", title: "Basics" }, { id: "s1", title: "Duplicate" }] }, { id: "g2", boardId: "gone", title: "Orphan", stages: [] }],
    tasks: [
      { ...fullTask, goalId: "g1", stageId: "s1", repeat: "daily", date: "2026-12-01", streak: 2, doneCount: 7 },
      { ...fullTask, id: "t2", goalId: "g1", stageId: "nope" },
      { ...fullTask, id: "t3", boardId: "b2", goalId: "g1", stageId: "s1" },
      { ...fullTask, id: "t4", repeat: "daily", date: "" },
    ],
  });
  assert.deepEqual(plain(result.goals.map(g => [g.id, g.stages.map(s => s.id)])), [["g1", ["s1"]]]);
  assert.deepEqual(plain(result.tasks.map(t => [t.goalId, t.stageId, t.repeat, t.streak, t.doneCount])),
    [["g1", "s1", "daily", 2, 7], ["g1", "", "", 0, 0], ["", "", "", 0, 0], ["", "", "", 0, 0]]);
});

test("client recordSession matches the server", async () => {
  const { QuadrantSync } = setup();
  const server = await import("../src/goals/repeat.js");
  const cases = [
    ["daily", "2026-12-01", "2026-12-01", ""], ["daily", "2026-11-20", "2026-12-01", "2026-11-20T07:00"],
    ["weekdays", "2026-12-04", "2026-12-04", ""], ["weekdays", "2026-12-05", "2026-12-09", ""],
    ["weekly", "2026-11-03", "2026-12-01", "2026-11-03T18:30"], ["weekly", "2026-12-08", "2026-12-01", ""],
  ];
  for (const [repeat, date, today, remindAt] of cases) {
    const task = { id: "t", repeat, date, remindAt, streak: 3, doneCount: 9, done: false };
    assert.deepEqual(plain(QuadrantSync.recordSession(task, today)), server.recordSession(task, today), `${repeat} ${date} ${today}`);
  }
  assert.deepEqual(plain(QuadrantSync.REPEATS), server.REPEATS);
});

test("client setStatus and setDone match the server", async () => {
  const { QuadrantSync } = setup();
  const server = await import("../src/matrix/status.js");
  const NOW = 5000;
  const untracked = { id: "t", done: false, status: "", blockedReason: "", repeat: "", doneAt: 0 };
  const tasks = [untracked, { ...untracked, status: "blocked", blockedReason: "Why" }, { ...untracked, status: "done", done: true, doneAt: 1000 },
    { ...untracked, done: true, doneAt: 1000 }];
  const cases = [["doing", ""], ["done", ""], ["blocked", "  Waiting on key  "], ["blocked", "x".repeat(250)], ["", ""], ["todo", "ignored"]];
  for (const task of tasks) {
    for (const [status, reason] of cases) {
      assert.deepEqual(plain(QuadrantSync.setStatus(task, status, reason, NOW)), server.setStatus(task, status, reason, NOW), `${task.status}->${status}`);
    }
    for (const done of [true, false]) {
      assert.deepEqual(plain(QuadrantSync.setDone(task, done, NOW)), server.setDone(task, done, NOW), `${task.status} done ${done}`);
    }
  }
  const repeating = { ...untracked, repeat: "daily" };
  assert.throws(() => QuadrantSync.setStatus(repeating, "todo"), /repeating/);
  assert.throws(() => QuadrantSync.setStatus(untracked, "x"), /Unknown status/);
  assert.deepEqual(plain(QuadrantSync.STATUSES), server.STATUSES);
  assert.deepEqual(plain(QuadrantSync.STATUS_LABELS), server.STATUS_LABELS);
});

test("normalizeData fills doneAt and clears it on a task that is not done", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board], tasks: [
    { ...fullTask, id: "old" },
    { ...fullTask, id: "done", done: true, doneAt: 1234 },
    { ...fullTask, id: "stale", done: false, doneAt: 1234 },
    { ...fullTask, id: "bad", done: true, doneAt: -5 },
  ] });
  assert.deepEqual(plain(result.tasks.map(t => [t.id, t.doneAt])), [["old", 0], ["done", 1234], ["stale", 0], ["bad", 0]]);
});

test("setDone without a clock stamps the current time so the app keeps working", () => {
  const { QuadrantSync } = setup();
  const before = Date.now();
  const done = QuadrantSync.setDone({ done: false, status: "", doneAt: 0 }, true);
  assert.ok(done.doneAt >= before && done.doneAt <= Date.now());
});

test("normalizeData fills progress and keeps only what the rules allow", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board], tasks: [
    { ...fullTask, id: "old" },
    { ...fullTask, id: "blocked", status: "blocked", blockedReason: "Waiting" },
    { ...fullTask, id: "mismatch", status: "doing", done: true },
    { ...fullTask, id: "bogus", status: "x", blockedReason: "Why" },
    { ...fullTask, id: "repeats", status: "todo", repeat: "daily", date: "2026-12-01" },
    { ...fullTask, id: "reason", status: "todo", blockedReason: "Stray" },
  ] });
  assert.deepEqual(plain(result.tasks.map(t => [t.id, t.status, t.done, t.blockedReason])), [
    ["old", "", false, ""], ["blocked", "blocked", false, "Waiting"], ["mismatch", "doing", false, ""],
    ["bogus", "", false, ""], ["repeats", "", false, ""], ["reason", "todo", false, ""],
  ]);
});

test("normalizeData gives every board a persona and the state both personas", async () => {
  const { QuadrantSync } = setup();
  const server = await import("../src/personas/validate.js");
  const result = QuadrantSync.normalizeData({ boards: [{ id: "b1", name: "Old" }, { ...board, id: "b2", persona: "work" }, { ...board, id: "b3", persona: "home" }], tasks: [] });
  assert.deepEqual(plain(result.boards.map(b => b.persona)), ["personal", "work", "personal"]);
  assert.deepEqual(plain(result.personas), server.defaultPersonas());
});

test("normalizeData keeps valid personas and repairs the rest", () => {
  const { QuadrantSync } = setup();
  const work = { id: "work", remindFrom: "08:30", remindTo: "18:30", remindDays: [1, 2, 3, 4, 5], defaultBoardId: "b2" };
  const kept = QuadrantSync.normalizeData({ boards: [board, { ...board, id: "b2", persona: "work" }], tasks: [],
    personas: [{ id: "personal", extra: 1 }, work, { id: "home" }] });
  assert.deepEqual(plain(kept.personas), plain([work, QuadrantSync.defaultPersonas()[1]]));
  const broken = [{ ...work, remindFrom: "19:00" }, { ...work, remindDays: [1, 1] }, { ...work, remindDays: [] }, { ...work, defaultBoardId: "b1" }, { ...work, remindTo: "" }];
  for (const persona of broken) {
    const result = QuadrantSync.normalizeData({ boards: [board, { ...board, id: "b2", persona: "work" }], tasks: [], personas: [persona] });
    assert.deepEqual(plain(result.personas[0]), plain(QuadrantSync.defaultPersonas()[0]), JSON.stringify(persona));
  }
});

test("the browser persona defaults and ids agree with the server's", async () => {
  const { QuadrantSync } = setup();
  const server = await import("../src/personas/validate.js");
  assert.deepEqual(plain(QuadrantSync.PERSONA_IDS), server.PERSONA_IDS);
  assert.deepEqual(plain(QuadrantSync.defaultPersonas()), server.defaultPersonas());
});

test("moveWithinQuadrant reorders a task among the open tasks of its quadrant", () => {
  const QuadrantSync = loadSync();
  const t = (id, q = 1, extra = {}) => ({ id, boardId: "b1", q, done: false, ...extra });
  const order = (tasks, id, direction) => QuadrantSync.moveWithinQuadrant(tasks, id, direction).map(x => x.id).join();
  const tasks = [t("a"), t("x", 2), t("b"), t("o", 1, { boardId: "b2" }), t("d", 1, { done: true }), t("c")];

  assert.equal(order(tasks, "c", "up"), "a,x,c,b,o,d");
  assert.equal(order(tasks, "a", "down"), "x,b,a,o,d,c");
  assert.equal(order(tasks, "c", "top"), "c,a,x,b,o,d");
  assert.equal(order(tasks, "b", "down"), "a,x,o,d,c,b", "skips other boards, quadrants and done tasks");
});

test("moveWithinQuadrant leaves the list alone when there is nowhere to move", () => {
  const QuadrantSync = loadSync();
  const tasks = [{ id: "a", boardId: "b1", q: 1, done: false }, { id: "b", boardId: "b1", q: 1, done: false },
    { id: "d", boardId: "b1", q: 1, done: true }];
  const same = (id, direction) => QuadrantSync.moveWithinQuadrant(tasks, id, direction);

  for (const [id, direction] of [["a", "top"], ["a", "up"], ["b", "down"], ["d", "up"], ["d", "down"], ["nope", "top"]]) {
    assert.deepEqual(same(id, direction), tasks);
  }
  assert.notEqual(same("a", "up"), tasks, "returns a new array");
});

test("possibleMoves lists the directions a task can go within its quadrant", () => {
  const QuadrantSync = loadSync();
  const t = (id, extra = {}) => ({ id, boardId: "b1", q: 1, done: false, ...extra });
  const [first, middle, last] = [t("a"), t("b"), t("c")];
  const done = t("d", { done: true });
  const tasks = [first, middle, done, t("x", { q: 2 }), last];
  const moves = (list, task) => plain(QuadrantSync.possibleMoves(list, task));

  assert.deepEqual(moves([first, done], first), [], "only open task of its quadrant");
  assert.deepEqual(moves(tasks, first), ["down"]);
  assert.deepEqual(moves(tasks, middle), ["top", "up", "down"]);
  assert.deepEqual(moves(tasks, last), ["top", "up"]);
  assert.deepEqual(moves(tasks, done), []);
});

const doneTask = (id, extra = {}) => ({ ...fullTask, id, done: true, goalId: "", stageId: "", ...extra });

test("splitDone takes out only the done tasks of that matrix", () => {
  const tasks = [fullTask, doneTask("d1"), doneTask("d2", { boardId: "b2" })];
  const { kept, cleared } = loadSync().splitDone(tasks, "b1");
  assert.deepEqual(plain(kept.map(t => t.id)), ["t1", "d2"]);
  assert.deepEqual(plain(cleared.map(t => t.id)), ["d1"]);
});

test("restoreTasks adds cleared tasks back to the current list without duplicates", () => {
  const current = { boards: [board], goals: [], tasks: [fullTask, doneTask("d1")] };
  const restored = loadSync().restoreTasks(current, [doneTask("d1"), doneTask("d2")]);
  assert.deepEqual(plain(restored.map(t => t.id)), ["t1", "d1", "d2"]);
});

test("restoreTasks skips tasks whose matrix is gone", () => {
  const current = { boards: [board], goals: [], tasks: [] };
  assert.deepEqual(plain(loadSync().restoreTasks(current, [doneTask("d1", { boardId: "gone" })])), []);
});

test("restoreTasks drops links to a goal or stage deleted in the meantime", () => {
  const goal = { id: "g1", boardId: "b1", stages: [] };
  const current = { boards: [board], goals: [goal], tasks: [] };
  const restored = loadSync().restoreTasks(current, [
    doneTask("d1", { goalId: "g1", stageId: "s-gone" }), doneTask("d2", { goalId: "g-gone", stageId: "s1" })]);
  assert.deepEqual(plain(restored.map(t => [t.goalId, t.stageId])), [["g1", ""], ["", ""]]);
});

test("sameData compares content, whatever order the keys are in", () => {
  const shown = { boards: [{ id: "b", name: "Home" }], tasks: [{ id: "t", q: 1, remindBy: ["phone"] }] };
  const same = { tasks: [{ remindBy: ["phone"], q: 1, id: "t" }], boards: [{ name: "Home", id: "b" }] };
  assert.equal(loadSync().sameData(shown, same), true);
  assert.equal(loadSync().sameData(shown, { ...same, tasks: [{ id: "t", q: 2, remindBy: ["phone"] }] }), false);
  assert.equal(loadSync().sameData(shown, { ...same, tasks: [] }), false);
});
