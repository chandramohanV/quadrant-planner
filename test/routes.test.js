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
      assert.deepEqual(parse(Routes.pathFor(persona, view)), { persona, view });
    }
  }
});

test("Today has one path and keeps the last persona", () => {
  for (const persona of personaIds) assert.equal(Routes.pathFor(persona, "today"), "/today");
  assert.deepEqual(parse("/today"), { persona: null, view: "today" });
});

test("paths that are not app pages are refused", () => {
  for (const path of ["/", "/nope", "/work/goals/x", "/today/x", "/work/today"]) assert.equal(parse(path), null, path);
});
