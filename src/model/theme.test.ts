import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { accents, classPalette, contrast, inkFor, surfaces } from "./theme.ts";

test("text and accent pairs clear WCAG AA", () => {
  for (const mode of ["light", "dark"] as const) {
    const tokens = surfaces[mode];
    assert.ok(contrast(tokens.ink, tokens.surface) >= 4.5);
    assert.ok(contrast(tokens.ink, tokens.bg) >= 4.5);
    assert.ok(contrast(tokens.muted, tokens.surface) >= 4.5);
    assert.ok(contrast(tokens.muted, tokens.bg) >= 4.5);
  }
  for (const hex of [
    ...Object.values(accents),
    ...classPalette.map((item) => item.hex),
  ]) {
    assert.ok(contrast(hex, inkFor(hex)) >= 4.5, hex);
  }
});

test("stylesheet uses the same surface tokens", () => {
  const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
  for (const mode of ["light", "dark"] as const) {
    for (const value of Object.values(surfaces[mode])) {
      assert.ok(css.includes(value), value);
    }
  }
});
