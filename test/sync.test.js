import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// public/sync.js is a classic browser script, so load it the way the page does: as a script defining a global.
const source = readFileSync(new URL("../public/sync.js", import.meta.url), "utf8");
const loadSync = () => vm.runInNewContext(`${source}\nQuadrantSync`, {
  setTimeout, clearTimeout, JSON, Date, Math, Number, Array, Object, Set, Error, Promise,
});

const flush = () => new Promise(resolve => setImmediate(resolve));
const board = { id: "b1", name: "Personal" };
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

function fakeFetch(responder = () => ({ status: 204 })) {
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
  const storage = memoryStorage();
  storage.setItem("quadrant-password", "pw");
  const sync = QuadrantSync.createSync({
    fetchFn: network.fetchFn,
    storage,
    onStatus: status => statuses.push(status),
    onUnauthorized: () => { unauthorized++; },
  });
  return { QuadrantSync, sync, network, statuses, storage, unauthorizedCount: () => unauthorized };
}

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

test("normalizeData fills missing task fields and rounds minutes", () => {
  const { QuadrantSync } = setup();
  const result = QuadrantSync.normalizeData({ boards: [board], tasks: [{ id: "t1", boardId: "b1", title: "Old", dur: 7.6 }] });
  assert.deepEqual({ ...result.tasks[0], created: 0 }, { id: "t1", boardId: "b1", q: 1, title: "Old", notes: "", date: "",
    time: "", dur: 8, done: false, created: 0 });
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
  const { sync, network, statuses } = setup(call => ({ status: call === 1 ? 503 : 204 }));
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
    fetchFn: async () => { attempts++; if (attempts === 1) throw new Error("offline"); return { status: 204, ok: true }; },
    storage: memoryStorage(),
    onStatus: status => statuses.push(status),
    onUnauthorized: () => {},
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
  });
  sync.setBaseline({ boards: [], tasks: [] });
  sync.schedulePush(data("First"));
  mock.timers.tick(600);
  sync.schedulePush(data("Second"));
  release({ status: 204, ok: true });
  await flush();
  assert.equal(sync.isDirty(), true);
  mock.timers.tick(600);
  await flush();
  assert.deepEqual(bodies.map(b => b.tasks[0].title), ["First", "Second"]);
});

test("password helpers read and write device storage", () => {
  const { sync, storage } = setup();
  assert.equal(sync.password(), "pw");
  sync.setPassword("new");
  assert.equal(storage.getItem("quadrant-password"), "new");
  sync.clearPassword();
  assert.equal(sync.password(), "");
});
