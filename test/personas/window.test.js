import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOpenMoment } from "../../src/personas/window.js";

const TZ = "Europe/Amsterdam";
const at = iso => Date.parse(iso);
const work = { id: "work", remindFrom: "08:30", remindTo: "18:30", remindDays: [1, 2, 3, 4, 5], defaultBoardId: "" };
const open = iso => nextOpenMoment(work, at(iso), TZ);

test("inside the window the moment is unchanged", () => {
  assert.equal(open("2026-11-25T09:00:00Z"), at("2026-11-25T09:00:00Z"));
});

test("before opening waits for the same day", () => {
  assert.equal(open("2026-11-25T06:00:00Z"), at("2026-11-25T07:30:00Z"));
});

test("after closing waits for the next allowed day", () => {
  assert.equal(open("2026-11-25T21:00:00Z"), at("2026-11-26T07:30:00Z"));
});

test("Friday evening and Saturday wait for Monday", () => {
  assert.equal(open("2026-11-27T18:00:00Z"), at("2026-11-30T07:30:00Z"));
  assert.equal(open("2026-11-28T11:00:00Z"), at("2026-11-30T07:30:00Z"));
});

test("opening follows DST instead of adding 24 hours", () => {
  assert.equal(open("2026-03-27T18:00:00Z"), at("2026-03-30T06:30:00Z"));
});

test("a persona without a window never delays", () => {
  const none = { ...work, remindFrom: "", remindTo: "" };
  assert.equal(nextOpenMoment(none, at("2026-11-28T11:00:00Z"), TZ), at("2026-11-28T11:00:00Z"));
});
