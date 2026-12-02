import { test } from "node:test";
import assert from "node:assert/strict";
import { handlePushApi } from "../../src/reminders/push-api.js";

const SUB = { endpoint: "https://push.example/abc", keys: { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6", auth: "BTBZMqHH6r4Tts7J" } };

function memoryStore(initial = []) {
  const subs = new Map(initial.map(s => [s.endpoint, s]));
  return {
    subs,
    subscriptions: async () => [...subs.values()],
    saveSubscription: async sub => { subs.set(sub.endpoint, sub); },
    deleteSubscription: async endpoint => { subs.delete(endpoint); },
  };
}

const VAPID = { publicKey: "BPUB", privateJwk: {}, subject: "https://q" };
const deps = (over = {}) => ({ store: memoryStore(), vapid: VAPID, emailConfigured: false, push: async () => ({ ok: true, gone: false }), ...over });
const request = (method, body) => new Request("https://x/api/push", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const call = async (path, req, d = deps()) => {
  const res = await handlePushApi(req, path, d);
  return { status: res.status, body: await res.json() };
};

test("key reports the public key and whether email is configured", async () => {
  assert.deepEqual(await call("/api/push/key", request("GET")), { status: 200, body: { publicKey: "BPUB", emailConfigured: false } });
  const noPush = await call("/api/push/key", request("GET"), deps({ vapid: null, emailConfigured: true }));
  assert.deepEqual(noPush.body, { publicKey: "", emailConfigured: true });
});

test("subscribe stores the subscription", async () => {
  const d = deps();
  const { status } = await call("/api/push/subscribe", request("POST", SUB), d);
  assert.equal(status, 201);
  assert.deepEqual(d.store.subs.get(SUB.endpoint), SUB);
});

test("subscribe validates the body", async () => {
  const bad = [
    {},
    { ...SUB, endpoint: "http://insecure.example" },
    { ...SUB, endpoint: "not a url" },
    { ...SUB, keys: { p256dh: "x" } },
    { ...SUB, keys: { p256dh: "has space", auth: "a" } },
  ];
  for (const body of bad) {
    const d = deps();
    const { status } = await call("/api/push/subscribe", request("POST", body), d);
    assert.equal(status, 400, JSON.stringify(body));
    assert.equal(d.store.subs.size, 0);
  }
});

test("subscribe rejects malformed JSON", async () => {
  const res = await handlePushApi(new Request("https://x", { method: "POST", body: "{" }), "/api/push/subscribe", deps());
  assert.equal(res.status, 400);
});

test("unsubscribe deletes", async () => {
  const d = deps({ store: memoryStore([SUB]) });
  const { status } = await call("/api/push/subscribe", request("DELETE", { endpoint: SUB.endpoint }), d);
  assert.equal(status, 200);
  assert.equal(d.store.subs.size, 0);
});

test("test push sends to all devices and reports the count", async () => {
  const sent = [];
  const d = deps({ store: memoryStore([SUB, { ...SUB, endpoint: "https://push.example/def" }]),
    push: async (sub, payload) => { sent.push([sub.endpoint, payload]); return { ok: true, gone: false }; } });
  const { status, body } = await call("/api/push/test", request("POST"), d);
  assert.equal(status, 200);
  assert.deepEqual(body, { delivered: 2, removed: 0, devices: 2 });
  assert.deepEqual(sent[0][1], { title: "Quadrant notifications are on", body: "Reminders will show up like this.", url: "/" });
});

test("test push without VAPID keys says what to set up", async () => {
  const { status, body } = await call("/api/push/test", request("POST"), deps({ vapid: null }));
  assert.equal(status, 503);
  assert.match(body.error, /VAPID_PRIVATE_KEY/);
});

test("unknown push path and wrong method", async () => {
  assert.equal((await call("/api/push/nope", request("GET"))).status, 404);
  assert.equal((await call("/api/push/key", request("POST"))).status, 405);
});
