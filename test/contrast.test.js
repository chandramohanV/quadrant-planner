// The page's colour tokens keep text readable, in light and in both copies of the dark theme.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const BLOCKS = {
  light: /\n:root\{([^}]*)\}/,
  deviceDark: /:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/,
  chosenDark: /\n:root\[data-theme="dark"\]\{([^}]*)\}/,
};
const TEXT_CONTRAST = 4.5;
const BADGE_CONTRAST = 3;  // bold numbers on a badge
const QUADRANTS = [1, 2, 3, 4];

const tokensOf = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [name, hex]));
const themes = Object.fromEntries(Object.entries(BLOCKS).map(([name, pattern]) => [name, tokensOf(page.match(pattern)[1])]));

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function assertContrast(tokens, text, background, minimum) {
  assert.ok(tokens[text] && tokens[background], `--${text} and --${background} are both set`);
  const [dim, bright] = [luminance(tokens[text]), luminance(tokens[background])].sort((a, b) => a - b);
  const ratio = (bright + 0.05) / (dim + 0.05);
  assert.ok(ratio >= minimum, `--${text} on --${background} is ${ratio.toFixed(2)}, needs ${minimum}`);
}

test("both dark blocks are identical", () => {
  assert.deepEqual(themes.deviceDark, themes.chosenDark);
});

for (const name of ["light", "chosenDark"]) {
  const tokens = themes[name];
  test(`${name}: late dates are readable on a card and on Do first`, () => {
    assertContrast(tokens, "late", "panel", TEXT_CONTRAST);
    assertContrast(tokens, "late", "q1s", TEXT_CONTRAST);
  });
  test(`${name}: ink is readable on every quadrant tint`, () => {
    for (const q of QUADRANTS) assertContrast(tokens, "ink", `q${q}s`, TEXT_CONTRAST);
  });
  test(`${name}: ink is readable on a tag`, () => {
    assertContrast(tokens, "ink", "bg", TEXT_CONTRAST);
  });
  test(`${name}: badge numbers stand out on every quadrant colour`, () => {
    for (const q of QUADRANTS) assertContrast(tokens, `on-q${q}`, `q${q}`, BADGE_CONTRAST);
  });
}
