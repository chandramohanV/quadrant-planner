import { test } from "node:test";
import assert from "node:assert/strict";
import { todayIn } from "../../src/shared/dates.js";

test("todayIn uses the time zone", () => {
  assert.equal(todayIn("Europe/Amsterdam", new Date("2026-11-27T23:30:00Z")), "2026-11-28");
  assert.equal(todayIn("UTC", new Date("2026-11-27T23:30:00Z")), "2026-11-27");
});
