import { test } from "node:test";
import assert from "node:assert/strict";
import { isAuthorized } from "../src/auth.js";

const requestWith = header => new Request("https://x/api/state", header ? { headers: { Authorization: header } } : {});

test("accepts correct bearer", async () => {
  assert.equal(await isAuthorized(requestWith("Bearer s3cret"), "s3cret"), true);
});

test("rejects wrong password", async () => {
  assert.equal(await isAuthorized(requestWith("Bearer nope"), "s3cret"), false);
});

test("rejects missing header", async () => {
  assert.equal(await isAuthorized(requestWith(null), "s3cret"), false);
});

test("rejects non-bearer scheme", async () => {
  assert.equal(await isAuthorized(requestWith("Basic s3cret"), "s3cret"), false);
});

test("rejects when secret empty", async () => {
  assert.equal(await isAuthorized(requestWith("Bearer "), ""), false);
  assert.equal(await isAuthorized(requestWith("Bearer x"), undefined), false);
});
