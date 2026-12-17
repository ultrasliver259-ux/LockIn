import assert from "node:assert/strict";
import { test } from "node:test";
import { importExport, normalizedJson, type Course } from "@lockin/core";
import {
  beginImportRead,
  checkParsed,
  coursesForConfirmedSave,
  publishImportRead,
  sampleExport,
  writableCourses,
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

test("a second file drops the previous payload until its own preview is ready", () => {
  const [first] = sampleExport as Course[];
  const second: Course = {
    ...first,
    id: "json:next",
    title: "Next course",
  };
  const ready = publishImportRead(beginImportRead(0), 1, [first]);
  assert.deepEqual(
    writableCourses(ready)?.map((course) => course.id),
    ["json:sample"],
  );
  const started = beginImportRead(ready.generation);
  assert.equal(writableCourses(started), null);
  const stale = publishImportRead(started, ready.generation, [first]);
  assert.equal(writableCourses(stale), null);
  const next = publishImportRead(started, started.generation, [second]);
  assert.deepEqual(
    writableCourses(next)?.map((course) => course.id),
    ["json:next"],
  );
});
