import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeMath } from "./math.ts";

test("inline backslash math becomes double-dollar text math", () => {
  assert.equal(
    normalizeMath("Slope is \\(m = \\frac{y_2-y_1}{x_2-x_1}\\) here."),
    "Slope is $$m = \\frac{y_2-y_1}{x_2-x_1}$$ here.",
  );
});

test("display math on its own line becomes a math block", () => {
  assert.equal(
    normalizeMath("Use:\n\\[\n  y = mx + b\n\\]\nDone."),
    "Use:\n$$\n  y = mx + b\n$$\nDone.",
  );
  assert.equal(normalizeMath("\\[ x^2 \\]"), "$$\nx^2\n$$");
  assert.equal(normalizeMath("> \\[x\\]"), "> $$\n> x\n> $$");
});

test("display math inside a sentence stays inline", () => {
  assert.equal(normalizeMath("so \\[x\\] holds"), "so $$x$$ holds");
});

test("code spans and fences are left alone", () => {
  const fenced = "```\n\\(not math\\)\n```";
  assert.equal(normalizeMath(fenced), fenced);
  assert.equal(normalizeMath("`\\(a\\)` and \\(b\\)"), "`\\(a\\)` and $$b$$");
  const tilde = "~~~\n\\[x\\]\n~~~";
  assert.equal(normalizeMath(tilde), tilde);
});

test("indented code stays literal", () => {
  assert.equal(
    normalizeMath('Example:\n\n    print("\\(x\\)")\n\nThen \\(y\\).'),
    'Example:\n\n    print("\\(x\\)")\n\nThen $$y$$.',
  );
  const quoted = ">     \\(z\\) in quoted code";
  assert.equal(normalizeMath(quoted), quoted);
});

test("display math keeps its container prefixes", () => {
  assert.equal(
    normalizeMath("> \\[\n> y = mx + b\n> \\]"),
    "> $$\n> y = mx + b\n> $$",
  );
  assert.equal(
    normalizeMath("- Step:\n\n  \\[\n  a^2\n  \\]"),
    "- Step:\n\n  $$\n  a^2\n  $$",
  );
});

test("unclosed delimiters and prices stay as text", () => {
  assert.equal(normalizeMath("Partial \\(x + "), "Partial \\(x + ");
  assert.equal(normalizeMath("It costs $5 and $10."), "It costs $5 and $10.");
});
