import { test } from "node:test";
import assert from "node:assert/strict";
import { handleMcp } from "../../src/mcp/server.js";
import { defaultPersonas } from "../../src/personas/validate.js";

const baseState = () => ({
  rev: 4,
  boards: [{ id: "b1", name: "Personal", persona: "personal" }],
  tasks: [{ id: "t1", boardId: "b1", q: 2, title: "Plan", notes: "", date: "", time: "", dur: 30, done: false, created: 1, status: "", doneAt: 0 }],
  goals: [],
  personas: defaultPersonas(),
});

// In-memory store with the same contract as D1's loadState/saveState; `beforeSave` can simulate another writer.
function memoryStore(initial = baseState(), { beforeSave } = {}) {
  let data = structuredClone(initial);
  const saves = [];
  let attempt = 0;
  return {
    saves,
    current: () => data,
    async load() { return structuredClone(data); },
    async save(state, rev) {
      attempt++;
      if (beforeSave) data = beforeSave(data, attempt) ?? data;
      saves.push({ rev, state });
      if (rev !== data.rev) return { ok: false, rev: data.rev };
      data = { rev: data.rev + 1, ...structuredClone(state) };
      return { ok: true, rev: data.rev };
    },
  };
}

let idCounter = 0;
const depsWith = store => ({ store, timeZone: "Europe/Amsterdam", now: () => new Date("2026-11-27T10:00:00Z"), newId: () => `id${++idCounter}` });
const post = body => new Request("https://x/mcp", { method: "POST", headers: { "Content-Type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body) });
const rpc = (method, params, id = 1) => post({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
const callTool = (name, args = {}) => rpc("tools/call", { name, arguments: args });
async function send(request, store = memoryStore()) {
  const res = await handleMcp(request, depsWith(store));
  return { res, body: res.status === 200 ? await res.json() : null };
}
const toolPayload = body => JSON.parse(body.result.content[0].text);

test("initialize echoes a supported protocol version", async () => {
  const { res, body } = await send(rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } }));
  assert.equal(res.headers.get("Content-Type"), "application/json");
  assert.equal(body.id, 1);
  assert.equal(body.result.protocolVersion, "2025-03-26");
  assert.deepEqual(body.result.serverInfo, { name: "quadrant", version: "1.0.0" });
  assert.ok(body.result.capabilities.tools);
});

test("initialize answers the newest version for an unknown one", async () => {
  const { body } = await send(rpc("initialize", { protocolVersion: "1999-01-01" }));
  assert.equal(body.result.protocolVersion, "2025-06-18");
});

test("ping returns an empty result", async () => {
  const { body } = await send(rpc("ping"));
  assert.deepEqual(body.result, {});
});

test("notification returns 202", async () => {
  const { res } = await send(post({ jsonrpc: "2.0", method: "notifications/initialized" }));
  assert.equal(res.status, 202);
});

test("GET returns 405", async () => {
  const res = await handleMcp(new Request("https://x/mcp"), depsWith(memoryStore()));
  assert.equal(res.status, 405);
});

test("malformed JSON returns -32700", async () => {
  const { body } = await send(post("{"));
  assert.equal(body.error.code, -32700);
  assert.equal(body.id, null);
});

test("unknown method returns -32601", async () => {
  const { body } = await send(rpc("resources/list"));
  assert.equal(body.error.code, -32601);
});

test("tools/list returns 13 tools without internal flags", async () => {
  const { body } = await send(rpc("tools/list"));
  assert.equal(body.result.tools.length, 13);
  for (const tool of body.result.tools) assert.deepEqual(Object.keys(tool).sort(), ["description", "inputSchema", "name"]);
});

test("tools/call list_tasks returns text content", async () => {
  const { body } = await send(callTool("list_tasks"));
  assert.equal(body.result.isError, false);
  const payload = toolPayload(body);
  assert.equal(payload.today, "2026-11-27");
  assert.equal(payload.tasks[0].title, "Plan");
});

test("tools/call read does not save", async () => {
  const store = memoryStore();
  await send(callTool("list_matrices"), store);
  assert.equal(store.saves.length, 0);
});

test("tools/call write saves with the loaded revision", async () => {
  const store = memoryStore();
  const { body } = await send(callTool("add_task", { title: "Send invoice", due_date: "2026-11-28", due_time: "17:00" }), store);
  assert.equal(body.result.isError, false);
  assert.equal(store.saves[0].rev, 4);
  assert.equal(store.current().rev, 5);
  assert.equal(store.current().tasks.at(-1).title, "Send invoice");
});

test("write retries on conflict and keeps the other edit", async () => {
  const appEdit = { id: "app1", boardId: "b1", q: 1, title: "Added in app", notes: "", date: "", time: "", dur: 30, done: false, created: 2, status: "", doneAt: 0 };
  const store = memoryStore(baseState(), {
    beforeSave: (data, attempt) => (attempt === 1 ? { ...data, rev: data.rev + 1, tasks: [...data.tasks, appEdit] } : data),
  });
  const { body } = await send(callTool("add_task", { title: "From AI" }), store);
  assert.equal(body.result.isError, false);
  assert.deepEqual(store.current().tasks.map(t => t.title), ["Plan", "Added in app", "From AI"]);
});

test("write gives up after 3 conflicts", async () => {
  const store = memoryStore(baseState(), { beforeSave: data => ({ ...data, rev: data.rev + 1 }) });
  const { body } = await send(callTool("add_task", { title: "x" }), store);
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /try again/);
  assert.equal(store.saves.length, 3);
});

test("tool error returns isError true and saves nothing", async () => {
  const store = memoryStore();
  const { body } = await send(callTool("delete_task", { id: "nope" }), store);
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /nope/);
  assert.equal(store.saves.length, 0);
});

test("unknown tool returns isError true", async () => {
  const { body } = await send(callTool("format_disk"));
  assert.equal(body.result.isError, true);
});

test("tools/call without a name is an invalid params error", async () => {
  const { body } = await send(rpc("tools/call", {}));
  assert.equal(body.error.code, -32602);
});

test("restore_deleted reads Recently deleted from the store and saves the restored task", async () => {
  const task = { ...baseState().tasks[0], id: "t9", title: "Old invoice", remindBy: [], remindBefore: 60, remindAt: "",
    goalId: "", stageId: "", repeat: "", streak: 0, doneCount: 0 };
  const store = { ...memoryStore(), listDeleted: async () => [{ id: "d1", kind: "task", itemId: "t9", title: "Old invoice", deletedAt: 1,
    payload: { task, position: 0, boardName: "Personal" } }] };
  const { body } = await send(callTool("restore_deleted", { id: "d1" }), store);
  assert.equal(body.result.isError, false);
  assert.deepEqual(toolPayload(body), { restored: "Old invoice", kind: "task", note: "" });
  assert.equal(store.current().tasks[0].id, "t9");
});
