import { test } from "node:test";
import assert from "node:assert/strict";
import { handleAccountApi } from "../../src/account/api.js";
import { authenticate } from "../../src/account/auth.js";
import { createMemoryAccountStore } from "../helpers/memory-account-store.js";

const SETUP_KEY = "old-shared-password";
const NOW = 1_800_000_000_000;
const OWNER = { email: "Owner@Example.com", password: "a long password" };

const post = (body, token) => new Request("https://x/api/account", {
  method: "POST", body: JSON.stringify(body), headers: token ? { Authorization: `Bearer ${token}` } : {},
});
const get = token => new Request("https://x/api/account", { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const del = token => new Request("https://x/api/account", { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });

function setupEnv(now = NOW) {
  const store = createMemoryAccountStore();
  const clock = { now };
  // Mirrors the worker: protected routes get the session found for the request's token.
  const call = async (path, request) => {
    const session = await authenticate(request, store, clock.now);
    const res = await handleAccountApi(request, path, { store, setupKey: SETUP_KEY, now: () => clock.now, session });
    return { status: res.status, body: await res.json() };
  };
  return { store, clock, call };
}

async function setUpOwner(env) {
  const { body } = await env.call("/api/account/setup", post({ setupKey: SETUP_KEY, ...OWNER }));
  return body.token;
}

test("status says setup is needed until the account exists", async () => {
  const env = setupEnv();
  assert.deepEqual((await env.call("/api/account/status", get())).body, { setupNeeded: true });
  await setUpOwner(env);
  assert.deepEqual((await env.call("/api/account/status", get())).body, { setupNeeded: false });
});

test("setup needs the setup key", async () => {
  const env = setupEnv();
  const { status, body } = await env.call("/api/account/setup", post({ setupKey: "guess", ...OWNER }));
  assert.equal(status, 403);
  assert.match(body.error, /setup key/i);
  assert.equal(env.store.account(), null);
});

test("setup without a setup key on the server says which secret to set", async () => {
  const store = createMemoryAccountStore();
  const res = await handleAccountApi(post({ setupKey: "", ...OWNER }), "/api/account/setup", { store, setupKey: undefined, now: () => NOW });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /APP_PASSWORD/);
});

test("setup checks the email and password length", async () => {
  const env = setupEnv();
  assert.equal((await env.call("/api/account/setup", post({ setupKey: SETUP_KEY, email: "nope", password: OWNER.password }))).status, 400);
  const short = await env.call("/api/account/setup", post({ setupKey: SETUP_KEY, email: OWNER.email, password: "short" }));
  assert.equal(short.status, 400);
  assert.match(short.body.error, /10 characters/);
});

test("setup creates the account with a hashed password and signs this device in", async () => {
  const env = setupEnv();
  const token = await setUpOwner(env);
  const account = env.store.account();
  assert.equal(account.email, "owner@example.com");
  assert.notEqual(account.hash, OWNER.password);
  assert.equal((await env.call("/api/account", get(token))).body.email, "owner@example.com");
});

test("setup is closed once the account exists", async () => {
  const env = setupEnv();
  await setUpOwner(env);
  const again = await env.call("/api/account/setup", post({ setupKey: SETUP_KEY, email: "x@y.com", password: "another long one" }));
  assert.equal(again.status, 409);
  assert.equal(env.store.account().email, "owner@example.com");
});

test("login with the right email (any case) and password returns a working token", async () => {
  const env = setupEnv();
  await setUpOwner(env);
  const { status, body } = await env.call("/api/account/login", post({ email: "OWNER@example.com", password: OWNER.password }));
  assert.equal(status, 200);
  assert.equal((await env.call("/api/account", get(body.token))).status, 200);
});

test("login before setup says to set up first", async () => {
  const env = setupEnv();
  assert.equal((await env.call("/api/account/login", post(OWNER))).status, 409);
});

test("wrong password is refused without saying which part was wrong", async () => {
  const env = setupEnv();
  await setUpOwner(env);
  const wrong = await env.call("/api/account/login", post({ email: OWNER.email, password: "not it at all" }));
  const unknown = await env.call("/api/account/login", post({ email: "else@example.com", password: OWNER.password }));
  assert.deepEqual([wrong.status, unknown.status], [401, 401]);
  assert.equal(wrong.body.error, unknown.body.error);
});

test("five wrong passwords lock sign-in for 15 minutes", async () => {
  const env = setupEnv();
  await setUpOwner(env);
  for (let i = 0; i < 5; i++) await env.call("/api/account/login", post({ email: OWNER.email, password: "wrong password" }));
  const locked = await env.call("/api/account/login", post(OWNER));
  assert.equal(locked.status, 429);
  assert.match(locked.body.error, /15 minutes/);
  env.clock.now += 15 * 60 * 1000 + 1;
  assert.equal((await env.call("/api/account/login", post(OWNER))).status, 200);
});

test("a successful login resets the failure count", async () => {
  const env = setupEnv();
  await setUpOwner(env);
  for (let i = 0; i < 4; i++) await env.call("/api/account/login", post({ email: OWNER.email, password: "wrong password" }));
  await env.call("/api/account/login", post(OWNER));
  assert.equal(env.store.account().failedLogins, 0);
});

test("protected routes refuse missing, unknown and expired tokens", async () => {
  const env = setupEnv();
  const token = await setUpOwner(env);
  assert.equal((await env.call("/api/account", get())).status, 401);
  assert.equal((await env.call("/api/account", get("made-up"))).status, 401);
  env.clock.now += 366 * 24 * 3600 * 1000;
  assert.equal((await env.call("/api/account", get(token))).status, 401);
});

test("logout ends this device's session", async () => {
  const env = setupEnv();
  const token = await setUpOwner(env);
  assert.equal((await env.call("/api/account/logout", post({}, token))).status, 200);
  assert.equal((await env.call("/api/account", get(token))).status, 401);
});

test("access tokens are created once, listed without the secret, never expire and can be revoked", async () => {
  const env = setupEnv();
  const token = await setUpOwner(env);
  const created = await env.call("/api/account/tokens", post({ label: "Claude Code" }, token));
  assert.equal(created.status, 201);
  const listed = (await env.call("/api/account", get(token))).body.tokens;
  assert.deepEqual(listed, [{ id: created.body.id, label: "Claude Code", created: NOW }]);
  env.clock.now += 5 * 365 * 24 * 3600 * 1000;
  assert.equal((await env.call("/api/account", get(created.body.token))).status, 200);
  const sessionToken = (await env.call("/api/account/login", post(OWNER))).body.token;
  assert.equal((await env.call(`/api/account/tokens/${created.body.id}`, del(sessionToken))).status, 200);
  assert.equal((await env.call("/api/account", get(created.body.token))).status, 401);
});

test("access tokens need a label", async () => {
  const env = setupEnv();
  const token = await setUpOwner(env);
  assert.equal((await env.call("/api/account/tokens", post({ label: "  " }, token))).status, 400);
});

test("revoking an unknown token is a 404", async () => {
  const env = setupEnv();
  const token = await setUpOwner(env);
  assert.equal((await env.call("/api/account/tokens/nope", del(token))).status, 404);
});

test("change password needs the current one, then signs out other devices but keeps tokens", async () => {
  const env = setupEnv();
  const here = await setUpOwner(env);
  const elsewhere = (await env.call("/api/account/login", post(OWNER))).body.token;
  const ai = (await env.call("/api/account/tokens", post({ label: "AI" }, here))).body.token;
  assert.equal((await env.call("/api/account/password", post({ current: "wrong one!!", next: "a new long password" }, here))).status, 403);
  assert.equal((await env.call("/api/account/password", post({ current: OWNER.password, next: "a new long password" }, here))).status, 200);
  assert.equal((await env.call("/api/account", get(here))).status, 200);
  assert.equal((await env.call("/api/account", get(elsewhere))).status, 401);
  assert.equal((await env.call("/api/account", get(ai))).status, 200);
  assert.equal((await env.call("/api/account/login", post({ email: OWNER.email, password: "a new long password" }))).status, 200);
});

test("unknown account path and wrong method", async () => {
  const env = setupEnv();
  const token = await setUpOwner(env);
  assert.equal((await env.call("/api/account/nope", get(token))).status, 404);
  assert.equal((await env.call("/api/account/login", get())).status, 405);
});

test("passwords over 1024 characters are refused before any hashing", async () => {
  const env = setupEnv();
  const huge = "x".repeat(1025);
  const setup = await env.call("/api/account/setup", post({ setupKey: SETUP_KEY, email: OWNER.email, password: huge }));
  assert.equal(setup.status, 400);
  assert.match(setup.body.error, /1024/);
  await setUpOwner(env);
  assert.equal((await env.call("/api/account/login", post({ email: OWNER.email, password: huge }))).status, 401);
});

test("a wrong email still checks a password, so it takes as long as a wrong password", async () => {
  const env = setupEnv();
  await setUpOwner(env);
  const time = async email => {
    const start = performance.now();
    await env.call("/api/account/login", post({ email, password: "not the password" }));
    return performance.now() - start;
  };
  await time("warm-up@example.com");
  const [wrongEmail, wrongPassword] = [await time("else@example.com"), await time(OWNER.email)];
  assert.ok(wrongEmail > wrongPassword / 3, `wrong email ${wrongEmail.toFixed(1)} ms vs wrong password ${wrongPassword.toFixed(1)} ms`);
});
