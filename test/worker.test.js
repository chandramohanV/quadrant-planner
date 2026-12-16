import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { defaultPersonas } from "../src/personas/validate.js";
import { createFakeD1 } from "./helpers/fake-d1.js";

const SECRET = "s3cret";
const envWith = (db = createFakeD1()) => ({
  DB: db,
  APP_PASSWORD: SECRET,
  ASSETS: { fetch: async () => new Response("asset") },
});
const api = (path, { method = "GET", body, auth = SECRET, ifMatch = "0" } = {}) => new Request(`https://x${path}`, {
  method,
  body,
  headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(ifMatch === null ? {} : { "If-Match": ifMatch }) },
});
const validBody = JSON.stringify({ boards: [{ id: "b1", name: "P", persona: "personal" }], tasks: [], goals: [], personas: defaultPersonas() });

test("non-api paths are served from assets", async () => {
  const res = await worker.fetch(new Request("https://x/"), envWith());
  assert.equal(await res.text(), "asset");
});

test("api without password returns 401", async () => {
  const res = await worker.fetch(api("/api/state", { auth: null }), envWith());
  assert.equal(res.status, 401);
});

test("unknown api path returns 404", async () => {
  const res = await worker.fetch(api("/api/nope"), envWith());
  assert.equal(res.status, 404);
});

test("GET /api/state returns stored state", async () => {
  const db = createFakeD1({ rev: 3, boards: [{ id: "b1", name: "P", position: 0 }], tasks: [] });
  const res = await worker.fetch(api("/api/state"), envWith(db));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { rev: 3, boards: [{ id: "b1", name: "P", persona: "personal" }], tasks: [], goals: [], personas: defaultPersonas() });
});

test("PUT /api/state saves and returns the new revision", async () => {
  const db = createFakeD1();
  const res = await worker.fetch(api("/api/state", { method: "PUT", body: validBody }), envWith(db));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { rev: 1 });
  assert.equal(db.batches.length, 1);
});

test("PUT based on an old revision returns 409 and saves nothing", async () => {
  const db = createFakeD1({ rev: 2 });
  const res = await worker.fetch(api("/api/state", { method: "PUT", body: validBody, ifMatch: "1" }), envWith(db));
  assert.equal(res.status, 409);
  assert.equal(db.batches.length, 0);
});

test("PUT without a revision returns 428", async () => {
  const db = createFakeD1();
  const res = await worker.fetch(api("/api/state", { method: "PUT", body: validBody, ifMatch: null }), envWith(db));
  assert.equal(res.status, 428);
  const blank = await worker.fetch(api("/api/state", { method: "PUT", body: validBody, ifMatch: "" }), envWith(db));
  assert.equal(blank.status, 428);
  assert.equal(db.batches.length, 0);
});

test("PUT with invalid body returns 400 and saves nothing", async () => {
  const db = createFakeD1();
  const res = await worker.fetch(api("/api/state", { method: "PUT", body: '{"boards":1}' }), envWith(db));
  assert.equal(res.status, 400);
  assert.equal(db.batches.length, 0);
});

test("PUT with malformed JSON returns 400", async () => {
  const res = await worker.fetch(api("/api/state", { method: "PUT", body: "{" }), envWith());
  assert.equal(res.status, 400);
});

test("PUT over 1 MB returns 413 and saves nothing", async () => {
  const db = createFakeD1();
  const body = "x".repeat(1024 * 1024 + 1);
  const res = await worker.fetch(api("/api/state", { method: "PUT", body }), envWith(db));
  assert.equal(res.status, 413);
  assert.equal(db.batches.length, 0);
});

const mcpInit = auth => new Request("https://x/mcp", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
});

test("mcp without password returns 401", async () => {
  assert.equal((await worker.fetch(mcpInit(null), envWith())).status, 401);
  assert.equal((await worker.fetch(mcpInit("wrong"), envWith())).status, 401);
});

test("mcp routes to the handler", async () => {
  const res = await worker.fetch(mcpInit(SECRET), envWith());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).result.serverInfo.name, "quadrant");
});

test("OAuth discovery paths return 404 instead of the app page", async () => {
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/mcp"]) {
    const res = await worker.fetch(new Request(`https://x${path}`), envWith());
    assert.equal(res.status, 404, path);
  }
});

test("other methods on /api/state return 405", async () => {
  const res = await worker.fetch(api("/api/state", { method: "DELETE" }), envWith());
  assert.equal(res.status, 405);
});

test("push routes need the password", async () => {
  const res = await worker.fetch(api("/api/push/key", { auth: null }), envWith());
  assert.equal(res.status, 401);
});

test("push key route reports what is configured", async () => {
  const env = { ...envWith(), VAPID_PUBLIC_KEY: "BPUB", VAPID_PRIVATE_KEY: '{"kty":"EC"}', RESEND_API_KEY: "re_1", REMINDER_EMAIL: "me@x.com" };
  const res = await worker.fetch(api("/api/push/key"), env);
  assert.deepEqual(await res.json(), { publicKey: "BPUB", emailConfigured: true });
});

test("worker exports scheduled, which runs reminders and prunes old bookkeeping", async () => {
  const db = createFakeD1();
  const waits = [];
  await worker.scheduled({ scheduledTime: Date.parse("2026-11-28T15:00:00Z") }, envWith(db), { waitUntil: p => waits.push(p) });
  assert.equal(waits.length, 1);
  await waits[0];
  assert.match(db.runs.at(-1).sql, /DELETE FROM reminders_sent/);
});

const accountRow = { id: 1, email: "o@x.com", password_hash: "H", password_salt: "S", password_iterations: 100000, failed_logins: 0, locked_until: 0, created: 1 };

test("the shared password stops working once the account exists", async () => {
  const db = createFakeD1({ account: [accountRow], sessions: [] });
  const res = await worker.fetch(api("/api/state"), envWith(db));
  assert.equal(res.status, 401);
});

test("a session token opens the API after setup", async () => {
  const { sha256Hex } = await import("../src/account/passwords.js");
  const db = createFakeD1({ account: [accountRow], rev: 2, sessions: [{ token_hash: await sha256Hex("tok"), id: "i", kind: "app", label: "L", created: 1, expires: null }] });
  const res = await worker.fetch(api("/api/state", { auth: "tok" }), envWith(db));
  assert.equal(res.status, 200);
});

test("account status is public; account details need sign-in", async () => {
  const db = createFakeD1({ sessions: [] });
  const status = await worker.fetch(api("/api/account/status", { auth: null }), envWith(db));
  assert.deepEqual(await status.json(), { setupNeeded: true });
  assert.equal((await worker.fetch(api("/api/account", { auth: null }), envWith(db))).status, 401);
});

test("backup routes need sign-in and report a missing bucket", async () => {
  assert.equal((await worker.fetch(api("/api/backups", { auth: null }), envWith())).status, 401);
  const res = await worker.fetch(api("/api/backups"), envWith());
  assert.deepEqual(await res.json(), { configured: false, backups: [] });
});

test("the daily cron writes a backup instead of sending reminders", async () => {
  const puts = [];
  const bucket = { put: async key => { puts.push(key); }, list: async () => ({ objects: [], truncated: false }), delete: async () => {} };
  const env = { ...envWith(createFakeD1({ boards: [{ id: "b1", name: "P", position: 0 }] })), BACKUPS: bucket, TIME_ZONE: "Europe/Amsterdam" };
  const waits = [];
  await worker.scheduled({ cron: "0 3 * * *", scheduledTime: Date.parse("2026-12-01T02:00:00Z") }, env, { waitUntil: p => waits.push(p) });
  await waits[0];
  assert.deepEqual(puts, ["backups/2026-12-01.json"]);
});

test("the daily cron purges Recently deleted entries older than 30 days, even without a backup bucket", async () => {
  const db = createFakeD1();
  const waits = [];
  const scheduledTime = Date.parse("2026-12-01T02:00:00Z");
  await worker.scheduled({ cron: "0 3 * * *", scheduledTime }, envWith(db), { waitUntil: p => waits.push(p) });
  await waits[0];
  assert.deepEqual(db.runs, [{ sql: "DELETE FROM deleted_items WHERE deleted_at < ?", args: [scheduledTime - 30 * 24 * 3600 * 1000] }]);
});
