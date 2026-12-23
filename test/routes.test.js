import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// public/routes.js is a classic browser script that reads the persona ids from sync.js, so load both as the page does.
const read = name => readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8");
const { Routes, personaIds } = vm.runInNewContext(`${read("sync.js")}\n${read("routes.js")}\n({Routes, personaIds: QuadrantSync.PERSONA_IDS})`);

// Objects created inside the vm context have that context's prototype; copy them out before comparing.
const parse = path => {
  const route = Routes.parsePath(path);
  return route && { ...route };
};

test("every persona's view survives a trip through its path", () => {
  for (const persona of personaIds) {
    for (const view of ["matrix", "goals", "list"]) {
      assert.deepEqual(parse(Routes.pathFor(persona, view)), { persona, view, quad: null });
    }
  }
});

test("Today has one path and keeps the last persona", () => {
  for (const persona of personaIds) assert.equal(Routes.pathFor(persona, "today"), "/today");
  assert.deepEqual(parse("/today"), { persona: null, view: "today", quad: null });
});

test("paths that are not app pages are refused", () => {
  for (const path of ["/", "/nope", "/work/goals/x", "/today/x", "/work/today"]) assert.equal(parse(path), null, path);
});

test("one quadrant of the matrix has its own path", () => {
  for (const persona of personaIds) {
    for (const quad of [1, 2, 3, 4]) {
      assert.equal(Routes.pathFor(persona, "matrix", quad), `/${persona}/q${quad}`);
      assert.deepEqual(parse(`/${persona}/q${quad}`), { persona, view: "matrix", quad });
    }
  }
});

test("only quadrants 1 to 4 of a matrix have a path", () => {
  for (const path of ["/work/q0", "/work/q5", "/work/q12", "/work/q1/x", "/work/goals/q1", "/nobody/q1"]) assert.equal(parse(path), null, path);
});
