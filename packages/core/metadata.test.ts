import { test } from "node:test";
import assert from "node:assert/strict";
import {
  demo,
  grade,
  prioritize,
  importPayload,
  validateSource,
  type ImportSnapshot,
} from "./index.ts";
const courses = [
  {
    ...demo[0],
    id: "sample_a:1",
    assignments: [{ ...demo[0].assignments[1], status: "submitted" as const }],
  },
];
const report: ImportSnapshot = {
  source: "sample_a",
  format: "html",
  parsedAt: 1,
  exportedAt: null,
  courses,
  attendance: [
    {
      courseId: courses[0].id,
      date: 1,
      excused: null,
      status: "present",
      label: "Present",
    },
  ],
};
test("submitted work is ungraded and not actionable", () => {
  assert.equal(grade(courses[0]), null);
  assert.deepEqual(prioritize(courses), []);
  assert.equal(importPayload(report).provenance.importedAt, 1);
});
test("reject malformed metadata, unrelated sources and empty replacements", () => {
  for (const p of [
    { source: "sampleXa" },
    { parsedAt: 0.1 },
    { format: "bad value" },
    { courses: [] },
    { courses: [{ ...courses[0], assignments: [] }] },
  ])
    assert.throws(() => importPayload({ ...report, ...p }));
  for (const p of [
    { courseId: "other:1" },
    { date: 1.2 },
    { label: "\n" },
    { label: "x".repeat(81) },
    { unknown: 1 },
  ])
    assert.throws(() =>
      importPayload({
        ...report,
        attendance: [{ ...report.attendance[0], ...p }],
      }),
    );
  assert.throws(() => validateSource("sample_a", [...courses, ...courses]));
});
