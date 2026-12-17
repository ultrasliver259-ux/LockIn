import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parseCsv } from "./csv.ts";
import { readHtml } from "./html.ts";
import { jupiterEd } from "./adapters.ts";
import { inspectExport } from "./inspect.ts";
import { knownHeader } from "./tabular.ts";

// Status values double as the summary's own vocabulary ("graded=4").
const STATUS_WORDS = new Set(["graded", "missing", "pending", "submitted"]);
// A Jupiter page's title is just "Jupiter", part of the platform name the
// summary prints.
const PLATFORM_WORDS = new Set(["jupiter"]);

const dir = new URL("./fixtures/", import.meta.url);

/** Every piece of text a fixture holds that a summary must never repeat:
 * strings that are not known header names or JSON keys, and not numbers. */
function sensitiveText(name: string, text: string): string[] {
  const out: string[] = [];
  if (name.endsWith(".json")) {
    const walk = (v: unknown) => {
      if (typeof v === "string") out.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(JSON.parse(text));
  } else if (name.endsWith(".html")) {
    const doc = readHtml(text);
    out.push(doc.title, ...doc.hosts);
    for (const b of doc.blocks)
      if (b.type === "heading") out.push(b.text);
      else out.push(b.caption, ...b.rows.flat());
  } else out.push(...parseCsv(text).flat());
  return out
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 3 &&
        !/^[\d.,%/\s-]+$/.test(s) &&
        !knownHeader(s) &&
        !STATUS_WORDS.has(s.toLowerCase()) &&
        !PLATFORM_WORDS.has(s.toLowerCase()),
    );
}

test("inspect summaries never repeat fixture text", async () => {
  const files = readdirSync(dir);
  assert.ok(files.length >= 5);
  for (const f of files) {
    const text = readFileSync(new URL(f, dir), "utf8");
    // CSV has no platform marker, so the student names one (--platform).
    const summary = await inspectExport(
      text,
      f.endsWith(".csv") ? jupiterEd : undefined,
    );
    assert.match(summary, /result: ok/, f);
    for (const s of sensitiveText(f, text))
      assert.ok(!summary.includes(s), `${f} leaks ${JSON.stringify(s)}`);
  }
});

test("unknown header cells are shown only as placeholders", async () => {
  const summary = await inspectExport(
    "Synthetic Student A,Assignment,Score\nQuiz,8,10\n",
  );
  assert.ok(!summary.includes("Synthetic"));
  assert.match(summary, /<other> \| assignment \| score/);
  assert.match(summary, /Parse: skipped/);
});

test("column kinds and page counts describe layout without content", async () => {
  const summary = await inspectExport(
    "<!doctype html><tl-grade-row><table><tr><td>Synthetic heading row</td></tr>" +
      "<tr><td>Synthetic Essay</td><td>12/04/2026</td><td>18/20</td><td>A-</td></tr></table>" +
      '<iframe src="page_files/home.html"></iframe>',
  );
  assert.match(summary, /col 2: date=1/);
  assert.match(summary, /col 3: fraction=1/);
  assert.match(summary, /col 4: letter=1/);
  assert.match(summary, /frames: 1 \(with a source: 1; local files: 1\)/);
  assert.match(summary, /custom elements: tl-grade-row=1/);
  assert.ok(!/Synthetic|Essay|home\.html|page_files/.test(summary));
});
