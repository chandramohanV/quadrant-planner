import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, newToken, sha256Hex, secretsEqual } from "../../src/account/passwords.js";

test("hashPassword stores salt and iterations, and verifies only the right password", async () => {
  const record = await hashPassword("correct horse battery");
  assert.equal(record.iterations, 100000);
  assert.match(record.salt, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(await verifyPassword("correct horse battery", record), true);
  assert.equal(await verifyPassword("correct horse batterY", record), false);
});

test("the same password gets a different salt and hash each time", async () => {
  const [a, b] = await Promise.all([hashPassword("same password"), hashPassword("same password")]);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
});

test("newToken is long, random and url-safe", () => {
  const [a, b] = [newToken(), newToken()];
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test("sha256Hex hashes tokens for storage", async () => {
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("secretsEqual compares without leaking length or position", async () => {
  assert.equal(await secretsEqual("s3cret", "s3cret"), true);
  assert.equal(await secretsEqual("s3cret", "s3creT"), false);
  assert.equal(await secretsEqual("", "s3cret"), false);
  assert.equal(await secretsEqual("s3cret", undefined), false);
});
