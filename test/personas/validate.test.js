import { test } from "node:test";
import assert from "node:assert/strict";
import { PERSONA_IDS, DEFAULT_PERSONA, defaultPersonas, personasProblem } from "../../src/personas/validate.js";
import { PERSONA_COLUMNS, personasFromRows } from "../../src/personas/rows.js";
import { itemFromRow, rowValues } from "../../src/shared/columns.js";

const boards = [{ id: "b1", name: "Home", persona: "personal" }, { id: "b2", name: "Job", persona: "work" }];
const withWork = over => defaultPersonas().map(p => (p.id === "work" ? { ...p, ...over } : p));

test("the persona ids and defaults are fixed", () => {
  assert.deepEqual(PERSONA_IDS, ["work", "personal"]);
  assert.equal(DEFAULT_PERSONA, "personal");
  assert.deepEqual(defaultPersonas(), [
    { id: "work", remindFrom: "", remindTo: "", remindDays: [0, 1, 2, 3, 4, 5, 6], defaultBoardId: "" },
    { id: "personal", remindFrom: "", remindTo: "", remindDays: [0, 1, 2, 3, 4, 5, 6], defaultBoardId: "" },
  ]);
});

test("defaultPersonas returns fresh copies", () => {
  defaultPersonas()[0].remindDays.push(9);
  assert.deepEqual(defaultPersonas()[0].remindDays, [0, 1, 2, 3, 4, 5, 6]);
});

test("personasProblem accepts the defaults and a valid window and default matrix", () => {
  assert.equal(personasProblem(defaultPersonas(), boards), null);
  assert.equal(personasProblem(withWork({ remindFrom: "08:30", remindTo: "18:30", remindDays: [1, 2, 3, 4, 5], defaultBoardId: "b2" }), boards), null);
});

test("personasProblem refuses missing, duplicate and unknown personas", () => {
  assert.match(personasProblem([defaultPersonas()[0]], boards), /persona/);
  assert.match(personasProblem([defaultPersonas()[0], defaultPersonas()[0]], boards), /persona/);
  assert.match(personasProblem([defaultPersonas()[0], { ...defaultPersonas()[1], id: "home" }], boards), /home/);
});

test("personasProblem refuses bad reminder windows", () => {
  const bad = [
    { remindFrom: "18:30", remindTo: "08:30" },
    { remindFrom: "08:30", remindTo: "08:30" },
    { remindFrom: "8:30", remindTo: "18:30" },
    { remindFrom: "08:30", remindTo: "24:00" },
    { remindFrom: "08:30", remindTo: "" },
    { remindFrom: "", remindTo: "18:30" },
  ];
  for (const window of bad) assert.match(personasProblem(withWork(window), boards), /work/, JSON.stringify(window));
});

test("personasProblem refuses bad reminder days", () => {
  const window = { remindFrom: "08:30", remindTo: "18:30" };
  for (const remindDays of [[1, 1], [7], [-1], [1.5], []]) {
    assert.match(personasProblem(withWork({ ...window, remindDays }), boards), /work/, JSON.stringify(remindDays));
  }
});

test("personasProblem allows no days when there is no window", () => {
  assert.equal(personasProblem(withWork({ remindDays: [] }), boards), null);
});

test("personasProblem refuses a default matrix that is missing or of the other persona", () => {
  assert.match(personasProblem(withWork({ defaultBoardId: "nope" }), boards), /work/);
  assert.match(personasProblem(withWork({ defaultBoardId: "b1" }), boards), /work/);
});

const row = { id: "work", remind_from: "08:30", remind_to: "18:30", remind_days: "1,2,3", default_board_id: "b2" };

test("personasFromRows reads rows in persona order and defaults a missing row", () => {
  const personal = { id: "personal", remind_from: "", remind_to: "", remind_days: "", default_board_id: "" };
  assert.deepEqual(personasFromRows([personal, row]), [
    { id: "work", remindFrom: "08:30", remindTo: "18:30", remindDays: [1, 2, 3], defaultBoardId: "b2" },
    { ...defaultPersonas()[1], remindDays: [] },
  ]);
  assert.deepEqual(personasFromRows([]), defaultPersonas());
  assert.deepEqual(personasFromRows([row])[1], defaultPersonas()[1]);
});

test("persona columns write the days as a comma list and read them back", () => {
  const persona = { id: "work", remindFrom: "08:30", remindTo: "18:30", remindDays: [1, 3], defaultBoardId: "b2" };
  assert.deepEqual(rowValues(PERSONA_COLUMNS, persona, 0), ["work", "08:30", "18:30", "1,3", "b2"]);
  assert.deepEqual(itemFromRow(PERSONA_COLUMNS, { ...row, remind_days: "1,3" }), persona);
});
