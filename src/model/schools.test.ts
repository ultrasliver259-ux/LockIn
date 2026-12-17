import assert from "node:assert/strict";
import { test } from "node:test";
import { importExport, normalizedJson, type Course } from "@lockin/core";
import {
  checkParsed,
  coursesForConfirmedSave,
  sampleExport,
} from "./schools.ts";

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

test("empty and unconfirmed partial imports do not reach the desktop save", async () => {
  const existing = sampleExport[0] as Course;
  const second = {
    ...existing.assignments[0],
    id: "other",
    title: "Other task",
  };
  const saved: Course = {
    ...existing,
    assignments: [existing.assignments[0], second],
  };
  const empty = checkParsed([{ ...saved, assignments: [] }], "json", [saved]);
  assert.deepEqual(empty, { ok: false, code: "EMPTY_IMPORT" });
  assert.deepEqual(checkParsed([], "json", [saved]), {
    ok: false,
    code: "EMPTY_IMPORT",
  });

  const partial = checkParsed(
    [{ ...saved, assignments: [saved.assignments[0]] }],
    "json",
    [saved],
  );
  assert.equal(partial.ok, true);
  if (!partial.ok) return;
  assert.deepEqual(
    partial.removed.map((item) => item.id),
    ["other"],
  );
  assert.deepEqual(coursesForConfirmedSave(partial, false), {
    ok: false,
    code: "CONFIRM_REMOVAL",
  });
  const confirmed = coursesForConfirmedSave(partial, true);
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;

  let writes = 0;
  const count = await importExport(
    new File([JSON.stringify(confirmed.courses)], "partial.json", {
      type: "application/json",
    }),
    normalizedJson,
    new AbortController().signal,
    async (courses) => {
      writes += 1;
      assert.deepEqual(
        courses.map((course) => course.assignments.map((item) => item.id)),
        [["task"]],
      );
      assert.equal(courses.length, confirmed.courses.length);
    },
  );
  assert.equal(count, 1);
  assert.equal(writes, 1);
});
