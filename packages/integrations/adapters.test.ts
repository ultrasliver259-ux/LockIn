import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { grade, importExport, prioritize } from "../core/index.ts";
import {
  adapters,
  assignmentContext,
  ConsentRequired,
  detectAdapter,
  ExportError,
  googleClassroom,
  infiniteCampus,
  jupiterEd,
  type ImportReport,
  type SchoolAdapter,
} from "./index.ts";
import { parseCsv } from "./csv.ts";
import { parseDate, parseScore } from "./fields.ts";
import { cleanText } from "./normalize.ts";

const NOW = new Date(2026, 11, 10, 12).getTime();
const signal = new AbortController().signal;
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const run = (a: SchoolAdapter, text: string) =>
  a.analyze(text, { signal, now: NOW });
const byTitle = (r: ImportReport, course: string, title: string) =>
  r.courses
    .find((c) => c.title === course)!
    .assignments.find((a) => a.title === title)!;
const codes = (r: ImportReport) => r.warnings.map((w) => w.code);
const endOfDay = (y: number, m: number, d: number) =>
  new Date(y, m - 1, d, 23, 59).getTime();

async function rejectsWith(p: Promise<unknown>, reason: string) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ExportError);
    assert.equal(e.message, "INVALID_EXPORT");
    assert.equal(e.reason, reason);
    return true;
  });
}

test("Google Classroom Takeout: grades, missing, submitted, extra credit", async () => {
  const r = await run(googleClassroom, fixture("gclassroom-takeout.json"));
  assert.equal(r.source, "gclassroom");
  assert.equal(r.format, "takeout-json");
  assert.equal(r.parsedAt, NOW);
  const [c] = r.courses;
  assert.match(c.id, /^gclassroom:/);
  assert.deepEqual(c.weights, { "Total points": 1 });
  const t = (title: string) => c.assignments.find((a) => a.title === title)!;
  assert.deepEqual(t("Cell diagram"), {
    id: "cw-cells",
    title: "Cell diagram",
    category: "Total points",
    due: Date.parse("2026-11-05T23:59:00Z"),
    status: "graded",
    possible: 20,
    earned: 18,
  });
  assert.equal(t("Mitosis worksheet").status, "missing");
  assert.equal(t("Genetics reading questions").status, "pending");
  assert.deepEqual(
    [t("Science fair visit").status, t("Science fair visit").possible],
    ["bonus", 0],
  );
  assert.ok(!c.assignments.some((a) => a.title.includes("survey")));
  assert.ok(codes(r).includes("UNGRADED_SKIPPED"));
  // Descriptions are never imported; bidirectional overrides are removed.
  assert.ok(!JSON.stringify(r).includes("must never be imported"));
  assert.ok(!JSON.stringify(r).includes("\u202e"));
  assert.equal(grade(c), (100 * (18 + 0 + 3)) / (20 + 10));
});

test("Google Classroom API bundle: weighted categories in UTC", async () => {
  const r = await run(googleClassroom, fixture("gclassroom-api.json"));
  assert.equal(r.format, "classroom-api");
  assert.equal(r.exportedAt, Date.parse("2026-12-10T12:00:00Z"));
  const [c] = r.courses;
  assert.equal(c.id, "gclassroom:700000000001");
  assert.deepEqual(c.weights, { Essays: 60, Homework: 40 });
  assert.equal(c.assignments.length, 3);
  const essay = c.assignments.find((a) => a.id === "800000000001")!;
  assert.equal(essay.due, Date.UTC(2026, 10, 20, 5, 0));
  assert.equal(
    c.assignments.find((a) => a.id === "800000000002")!.due,
    Date.UTC(2026, 11, 1, 23, 59),
  );
  assert.equal(
    c.assignments.find((a) => a.id === "800000000002")!.status,
    "missing",
  );
  assert.equal(
    c.assignments.find((a) => a.id === "800000000003")!.status,
    "pending",
  );
  assert.ok(Math.abs(grade(c)! - ((60 * 0.88 + 40 * 0) / 100) * 100) < 1e-9);
});

test("Google Classroom: refuse exports with other students' work", async () => {
  const takeout = JSON.parse(fixture("gclassroom-takeout.json"));
  takeout.posts[0].courseWork.submissions.push({
    state: "RETURNED",
    assignedGrade: 12,
    student: { profile: { name: { fullName: "Synthetic Classmate" } } },
  });
  await rejectsWith(
    run(googleClassroom, JSON.stringify(takeout)),
    "MULTIPLE_STUDENTS",
  );
  const api = JSON.parse(fixture("gclassroom-api.json"));
  api.studentSubmissions.push({
    courseWorkId: "800000000003",
    userId: "other",
    state: "NEW",
  });
  await rejectsWith(
    run(googleClassroom, JSON.stringify(api)),
    "MULTIPLE_STUDENTS",
  );
});

test("Infinite Campus saved page: weighted headings, flags, attendance", async () => {
  const r = await run(infiniteCampus, fixture("infinitecampus-grades.html"));
  assert.equal(r.format, "html");
  assert.deepEqual(
    r.courses.map((c) => c.title),
    ["Synthetic Algebra I (Period 1)", "Synthetic Spanish II (Period 4)"],
  );
  const alg = r.courses[0];
  assert.deepEqual(alg.weights, { Homework: 30, Tests: 70 });
  const a = (t: string) => byTitle(r, alg.title, t);
  assert.equal(a("Slope worksheet").status, "missing");
  assert.equal(a("Slope worksheet").possible, 10);
  assert.equal(a("Notebook check").status, "missing");
  assert.equal(a("Graphing review").status, "pending");
  assert.equal(a("Graphing review").due, endOfDay(2026, 12, 22));
  assert.equal(a("Unit 3 test").due, endOfDay(2026, 11, 18));
  assert.equal(a("Extra Credit puzzle").status, "bonus");
  assert.equal(
    alg.assignments.filter((x) => x.title === "Slope worksheet").length,
    1,
  );
  assert.equal(a("Field trip form"), undefined);
  assert.equal(a("Warm-up log"), undefined);
  const w = codes(r);
  for (const code of [
    "DUPLICATE_MERGED",
    "EXCUSED_SKIPPED",
    "UNGRADED_SKIPPED",
    "PERCENT_SCORE",
    "NON_NUMERIC_SCORE",
    "UNKNOWN_DATE",
  ])
    assert.ok(w.includes(code as never), code);
  assert.ok(Math.abs(grade(alg)! - ((30 * 9) / 25 + (70 * 44) / 50)) < 1e-9);
  // Script and comment content never becomes data.
  assert.ok(!JSON.stringify(r).includes("postMessage"));
  assert.ok(!r.courses.some((c) => c.title.includes("Commented")));
  assert.deepEqual(
    r.attendance.map((x) => [x.status, x.excused]),
    [
      ["absent", false],
      ["tardy", null],
      ["absent", true],
    ],
  );
  assert.equal(r.attendance[0].date, endOfDay(2026, 12, 2));
});

test("Jupiter Ed saved page: category table and month/day dates", async () => {
  const r = await run(jupiterEd, fixture("jupitered-grades.html"));
  const chem = r.courses.find((c) => c.title === "Synthetic Chemistry")!;
  assert.match(chem.id, /^jupitered:/);
  assert.deepEqual(chem.weights, { Labs: 40, Quizzes: 60 });
  const a = (t: string) => byTitle(r, chem.title, t);
  assert.equal(a("Moles quiz").status, "missing");
  assert.equal(a("Gas laws quiz").status, "pending");
  assert.equal(a("Gas laws quiz").due, endOfDay(2026, 12, 19));
  assert.equal(a("Lab safety bonus").status, "bonus");
  const eng = r.courses.find((c) => c.title === "Synthetic English 10")!;
  assert.deepEqual(eng.weights, { "Total points": 1 });
  assert.equal(byTitle(r, eng.title, "Reading log").status, "missing");
  const queue = prioritize(r.courses, NOW).map((x) => x.title);
  assert.ok(queue.indexOf("Moles quiz") < queue.indexOf("Gas laws quiz"));
});

test("LockIn CSV template works for every adapter with its own source", async () => {
  const csv = fixture("lockin-template.csv");
  for (const adapter of adapters) {
    const r = await run(adapter, csv);
    assert.equal(r.format, "csv");
    const phys = r.courses.find((c) => c.title === "Synthetic Physics")!;
    assert.equal(phys.id, `${adapter.source}:phys-101`);
    assert.deepEqual(phys.weights, { Labs: 50, Tests: 50 });
    assert.deepEqual(
      phys.assignments.map((a) => [a.id, a.status]),
      [
        ["a1", "graded"],
        ["a2", "missing"],
        ["a3", "graded"],
        ["a4", "pending"],
        ["a5", "bonus"],
      ],
    );
    const art = r.courses.find((c) => c.title === "Synthetic Art")!;
    assert.equal(art.credits, 0.5);
    assert.equal(art.assignments[0].title, 'Sketchbook "week 3"');
    assert.ok(codes(r).includes("DUPLICATE_MERGED"));
  }
});

test("IDs are deterministic so re-imports replace instead of duplicating", async () => {
  const html = fixture("infinitecampus-grades.html");
  const a = await run(infiniteCampus, html);
  const b = await infiniteCampus.analyze(html, { signal, now: NOW + 86400000 });
  assert.deepEqual(
    a.courses.map((c) => [c.id, c.assignments.map((x) => x.id)]),
    b.courses.map((c) => [c.id, c.assignments.map((x) => x.id)]),
  );
  const ids = a.courses.flatMap((c) => c.assignments.map((x) => x.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("same title and due date but different scores stay separate", async () => {
  const csv =
    "course,assignment,due,score,points_possible\nM,Quiz,12/01/2026,5,10\nM,Quiz,12/01/2026,7,10\n";
  const r = await run(jupiterEd, csv);
  const ids = r.courses[0].assignments.map((a) => a.id);
  assert.equal(ids.length, 2);
  assert.equal(ids[1], `${ids[0]}~2`);
  assert.ok(codes(r).includes("ID_COLLISION"));
});

test("desktop.importFile path: each adapter satisfies importExport", async () => {
  for (const [adapter, name] of [
    [googleClassroom, "gclassroom-api.json"],
    [infiniteCampus, "infinitecampus-grades.html"],
    [jupiterEd, "jupitered-grades.html"],
  ] as const) {
    let saved: readonly unknown[] = [];
    const count = await importExport(
      new File([fixture(name)], name),
      adapter,
      signal,
      async (courses) => {
        saved = courses;
      },
    );
    assert.equal(count, saved.length);
    assert.ok(count > 0);
  }
});

test("rejections: malformed, unsupported, empty, oversized, cancelled", async () => {
  await rejectsWith(run(googleClassroom, "{not json"), "MALFORMED_JSON");
  await rejectsWith(run(googleClassroom, '{"hello":1}'), "UNSUPPORTED_FORMAT");
  await rejectsWith(run(infiniteCampus, "a,b\n1,2\n"), "MISSING_COLUMNS");
  await rejectsWith(
    run(jupiterEd, "<html><h1>Login</h1></html>"),
    "NO_COURSES",
  );
  await rejectsWith(run(infiniteCampus, '"open,quote\n'), "MALFORMED_CSV");
  await rejectsWith(
    run(jupiterEd, "course,assignment,score\n" + "x".repeat(5 * 1024 * 1024)),
    "TOO_LARGE",
  );
  await assert.rejects(
    infiniteCampus.analyze(fixture("infinitecampus-grades.html"), {
      signal: AbortSignal.abort(),
      now: NOW,
    }),
    { name: "AbortError" },
  );
});

test("format detection suggests an adapter only on clear markers", () => {
  assert.equal(
    detectAdapter(fixture("gclassroom-takeout.json")),
    googleClassroom,
  );
  assert.equal(detectAdapter(fixture("gclassroom-api.json")), googleClassroom);
  assert.equal(
    detectAdapter(fixture("infinitecampus-grades.html")),
    infiniteCampus,
  );
  assert.equal(detectAdapter(fixture("jupitered-grades.html")), jupiterEd);
  assert.equal(detectAdapter(fixture("lockin-template.csv")), null);
});

test("CSV reader: quotes, delimiters, BOM and CRLF", () => {
  assert.deepEqual(parseCsv('\uFEFFa;b\r\n"x;""y""";2\r\n\r\n'), [
    ["a", "b"],
    ['x;"y"', "2"],
  ]);
  assert.deepEqual(parseCsv("a\tb\n1\t2"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("field parsing: scores and dates", () => {
  assert.deepEqual(parseScore("18 / 20"), {
    kind: "points",
    earned: 18,
    possible: 20,
  });
  assert.deepEqual(parseScore("M/5"), { kind: "missing", possible: 5 });
  assert.deepEqual(parseScore("EX"), { kind: "excused" });
  assert.deepEqual(parseScore("95%"), { kind: "percent", value: 95 });
  assert.deepEqual(parseScore("A-"), { kind: "other" });
  assert.equal(parseDate("2/30/2026", NOW), undefined);
  assert.equal(parseDate("", NOW), null);
  assert.equal(parseDate("12/31", NOW), endOfDay(2026, 12, 31));
  assert.equal(parseDate("1/2", NOW), endOfDay(2027, 1, 2));
  assert.equal(
    parseDate("Jan 5th, 2027 at 8:00 AM", NOW),
    new Date(2027, 0, 5, 8).getTime(),
  );
});

test("text cleaning removes invisible characters and lone surrogates", () => {
  assert.equal(cleanText("a\u0000b\u200Bc\u202Ed \ud800"), "a b c d \uFFFD");
  assert.equal(Array.from(cleanText("x".repeat(500))).length, 200);
});

test("tutor context requires consent and fences untrusted titles", async () => {
  const r = await run(googleClassroom, fixture("gclassroom-takeout.json"));
  const course = r.courses[0];
  const base = { course, assignmentId: "cw-inject", activeAssessment: false };
  assert.throws(
    () => assignmentContext({ ...base, consent: false }),
    ConsentRequired,
  );
  assert.throws(
    () => assignmentContext({ ...base, consent: true, activeAssessment: null }),
    { message: "ACTIVE_ASSESSMENT" },
  );
  const text = assignmentContext({ ...base, consent: true });
  const body = text.split("\n").slice(2, -1).join("\n");
  assert.ok(!body.includes("LOCKIN_IMPORTED_DATA"));
  assert.ok(!/[<>]/.test(body));
  assert.ok(!text.includes("description"));
  assert.equal(text.split("\n").at(-1), "</LOCKIN_IMPORTED_DATA>");
});
