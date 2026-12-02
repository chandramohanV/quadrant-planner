import { test } from "node:test";
import assert from "node:assert/strict";
import { authenticate } from "../../src/account/auth.js";
import { createMemoryAccountStore } from "../helpers/memory-account-store.js";

const requestWith = header => new Request("https://x/api/state", header ? { headers: { Authorization: header } } : {});

async function storeWithSession(expires) {
  const store = createMemoryAccountStore();
  const { token } = await store.createSession({ kind: "app", label: "Phone", expires }, 0);
  return { store, token };
}

test("finds the session for a valid bearer token", async () => {
  const { store, token } = await storeWithSession(null);
  assert.equal((await authenticate(requestWith(`Bearer ${token}`), store, 5)).label, "Phone");
});

test("rejects unknown tokens, other schemes and a missing header", async () => {
  const { store, token } = await storeWithSession(null);
  assert.equal(await authenticate(requestWith("Bearer nope"), store, 5), null);
  assert.equal(await authenticate(requestWith(`Basic ${token}`), store, 5), null);
  assert.equal(await authenticate(requestWith("Bearer "), store, 5), null);
  assert.equal(await authenticate(requestWith(null), store, 5), null);
});

test("rejects an expired session", async () => {
  const { store, token } = await storeWithSession(100);
  assert.notEqual(await authenticate(requestWith(`Bearer ${token}`), store, 99), null);
  assert.equal(await authenticate(requestWith(`Bearer ${token}`), store, 100), null);
});
