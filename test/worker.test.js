import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { createFakeD1 } from "./fake-d1.js";

const SECRET = "s3cret";
const envWith = (db = createFakeD1()) => ({
  DB: db,
  APP_PASSWORD: SECRET,
  ASSETS: { fetch: async () => new Response("asset") },
});
const api = (path, { method = "GET", body, auth = SECRET } = {}) => new Request(`https://x${path}`, {
  method,
  body,
  headers: auth ? { Authorization: `Bearer ${auth}` } : {},
});
const validBody = JSON.stringify({ boards: [{ id: "b1", name: "P" }], tasks: [] });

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
  const db = createFakeD1({ boards: [{ id: "b1", name: "P", position: 0 }], tasks: [] });
  const res = await worker.fetch(api("/api/state"), envWith(db));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { boards: [{ id: "b1", name: "P" }], tasks: [] });
});

test("PUT /api/state saves and returns 204", async () => {
  const db = createFakeD1();
  const res = await worker.fetch(api("/api/state", { method: "PUT", body: validBody }), envWith(db));
  assert.equal(res.status, 204);
  assert.equal(db.batches.length, 1);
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

test("other methods on /api/state return 405", async () => {
  const res = await worker.fetch(api("/api/state", { method: "DELETE" }), envWith());
  assert.equal(res.status, 405);
});
