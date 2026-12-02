import { test } from "node:test";
import assert from "node:assert/strict";
import { createAccountStore } from "../../src/account/store.js";
import { sha256Hex } from "../../src/account/passwords.js";
import { createFakeD1 } from "../helpers/fake-d1.js";

const row = { id: 1, email: "o@x.com", password_hash: "H", password_salt: "S", password_iterations: 100000, failed_logins: 2, locked_until: 0, created: 1 };

test("getAccount maps the row, or returns null before setup", async () => {
  assert.equal(await createAccountStore(createFakeD1()).getAccount(), null);
  assert.deepEqual(await createAccountStore(createFakeD1({ account: [row] })).getAccount(),
    { email: "o@x.com", hash: "H", salt: "S", iterations: 100000, failedLogins: 2, lockedUntil: 0 });
});

test("createAccount inserts the single owner row without overwriting one", async () => {
  const db = createFakeD1();
  assert.equal(await createAccountStore(db).createAccount({ email: "o@x.com", hash: "H", salt: "S", iterations: 100000 }, 5), true);
  assert.match(db.runs[0].sql, /INSERT OR IGNORE INTO account/);
  assert.deepEqual(db.runs[0].args, [1, "o@x.com", "H", "S", 100000, 5]);
});

test("createSession stores only the token's hash and finds it again", async () => {
  const db = createFakeD1({ sessions: [] });
  const store = createAccountStore(db);
  const { token, id } = await store.createSession({ kind: "token", label: "AI", expires: null }, 7);
  const [tokenHash, storedId, kind, label, created, expires] = db.runs[0].args;
  assert.equal(tokenHash, await sha256Hex(token));
  assert.notEqual(tokenHash, token);
  assert.deepEqual([storedId, kind, label, created, expires], [id, "token", "AI", 7, null]);
  db.tables.sessions.push({ token_hash: tokenHash, id, kind, label, created, expires });
  assert.deepEqual(await store.findSession(tokenHash), { id, kind, label, created, expires, tokenHash });
  assert.equal(await store.findSession("other"), null);
});

test("deleteToken only removes AI-assistant tokens", async () => {
  const db = createFakeD1();
  await createAccountStore(db).deleteToken("abc");
  assert.match(db.runs[0].sql, /kind = 'token' AND id = \?/);
});

test("deleteOtherAppSessions keeps the current device and all tokens", async () => {
  const db = createFakeD1();
  await createAccountStore(db).deleteOtherAppSessions("keep");
  assert.deepEqual([db.runs[0].sql, db.runs[0].args], ["DELETE FROM sessions WHERE kind = 'app' AND token_hash != ?", ["keep"]]);
});
