import assert from "node:assert/strict";
import { test } from "node:test";
import { importExport, normalizedJson, type Course } from "@lockin/core";
import { checkParsed, sampleExport } from "./schools.ts";

test("preview agrees with the file import controller", async () => {
  const file = new File([JSON.stringify(sampleExport)], "courses.json", {
    type: "application/json",
  });
  const preview = checkParsed(JSON.parse(await file.text()), "json", []);
  assert.equal(preview.ok, true);
  let saved: readonly Course[] = [];
  const count = await importExport(
    file,
    normalizedJson,
    new AbortController().signal,
    async (courses) => {
      saved = courses;
    },
  );
  assert.equal(count, 1);
  assert.equal(saved[0]?.id, "json:sample");
});

test("duplicate ids and bad sources are visible before save", () => {
  const existing = sampleExport as Course[];
  const duplicate = checkParsed(sampleExport, "json", existing);
  assert.equal(duplicate.ok, true);
  if (duplicate.ok) assert.deepEqual(duplicate.duplicates, ["json:sample"]);
  const wrong = checkParsed([{ ...sampleExport[0], id: "math" }], "json", []);
  assert.deepEqual(wrong, { ok: false, code: "INVALID_SOURCE" });
  assert.equal(checkParsed({ title: "nope" }, "json", []).ok, false);
});
