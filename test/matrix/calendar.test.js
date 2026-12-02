import { test } from "node:test";
import assert from "node:assert/strict";
import { googleCalendarLink } from "../../src/matrix/calendar.js";
import { QUADRANT_NAMES } from "../../src/matrix/quadrants.js";

const task = { title: "Call bank", notes: "", q: 1, date: "2026-12-03", time: "", dur: 0 };
const paramsOf = link => new URL(link).searchParams;

test("an undated task has no calendar link", () => {
  assert.equal(googleCalendarLink({ ...task, date: "" }, "Work", "Europe/Amsterdam"), "");
});

test("a task without a time becomes an all-day event without a time zone", () => {
  const params = paramsOf(googleCalendarLink(task, "Work", "Europe/Amsterdam"));
  assert.equal(params.get("dates"), "20261203/20261204");
  assert.equal(params.get("ctz"), null);
  assert.equal(params.get("details"), "Eisenhower: Q1 · Do first (Urgent & important)\nBoard: Work");
});

test("a timed task lasts its duration, or 30 minutes by default, in the owner's zone", () => {
  const timed = paramsOf(googleCalendarLink({ ...task, time: "23:45", dur: 30 }, "", "Europe/Amsterdam"));
  assert.equal(timed.get("dates"), "20261203T234500/20261204T001500");
  assert.equal(timed.get("ctz"), "Europe/Amsterdam");
  assert.equal(paramsOf(googleCalendarLink({ ...task, time: "09:00" }, "", "UTC")).get("dates"), "20261203T090000/20261203T093000");
});

test("notes come before the quadrant line", () => {
  const params = paramsOf(googleCalendarLink({ ...task, notes: "Bring ID", q: 2 }, "", "UTC"));
  assert.equal(params.get("details"), `Bring ID\n\nEisenhower: Q2 · ${QUADRANT_NAMES[2]} (Important, not urgent)`);
});
