import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../public/${path}`, import.meta.url), "utf8");
const page = read("index.html");
const scripts = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(match => match[1]);

// Classic scripts share one global scope: a name declared twice stops the later script from running at all.
test("the page's scripts never declare the same top-level name twice", () => {
  const seen = new Map();
  for (const script of scripts) {
    for (const [, name] of read(script).matchAll(/^(?:const|let|class|function\*?|async function)\s+([A-Za-z_$][\w$]*)/gm)) {
      assert.ok(!seen.has(name), `${name} is declared in both ${seen.get(name)} and ${script}`);
      seen.set(name, script);
    }
  }
});

// The page resolves its scripts against <base href="/">, which a base-uri of 'none' would block on nested URLs.
test("the content security policy allows the page's base URL", () => {
  assert.match(page, /<base href="\/">/);
  assert.match(read("_headers"), /base-uri 'self'/);
});
