import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { grade, importExport, prioritize } from "../core/index.ts";
import { importPayload } from "../core/metadata.ts";
import type { Course } from "@lockin/core";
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
  assert.equal(t("Genetics reading questions").status, "submitted");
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
    "UNKNOWN_POSSIBLE",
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

// Regression tests for the review of abe8712.

async function zeroSaves(adapter: SchoolAdapter, text: string, reason: string) {
  let saves = 0;
  await assert.rejects(
    importExport(new File([text], "x"), adapter, signal, async () => {
      saves++;
    }),
    (e: unknown) => e instanceof ExportError && e.reason === reason,
  );
  assert.equal(saves, 0);
}

test("roster-like tables are refused and never saved", async () => {
  await zeroSaves(
    jupiterEd,
    "Name,Score,Possible\nAva S,9,10\nBen S,7,10\n",
    "MULTIPLE_STUDENTS",
  );
  await zeroSaves(
    jupiterEd,
    "Student,Assignment,Score,Possible\nAva,Quiz,9,10\n",
    "MULTIPLE_STUDENTS",
  );
  await zeroSaves(
    infiniteCampus,
    "Course,Assignment,Email,Score\nM,Quiz,a@example.org,9\n",
    "MULTIPLE_STUDENTS",
  );
  await zeroSaves(
    infiniteCampus,
    "<html><h2>Math</h2><table><tr><th>Last Name</th><th>Assignment</th><th>Score</th></tr><tr><td>S</td><td>Quiz</td><td>9/10</td></tr></table></html>",
    "MULTIPLE_STUDENTS",
  );
  // A bare "Name" title column is ambiguous, so it is not read as assignments.
  await zeroSaves(
    jupiterEd,
    "Name,Due,Possible\nQuiz,12/01/2026,10\n",
    "MISSING_COLUMNS",
  );
});

test("a later CSV table is checked: rosters and new schemas save nothing", async () => {
  const roster =
    "Course,Assignment,Score,Possible\nMath,Quiz,8,10\n\n" +
    "Student,Assignment,Score,Possible\nSynthetic A,Quiz,9,10\nSynthetic B,Quiz,6,10\n";
  const nameRoster =
    "Course,Assignment,Score,Possible\nMath,Quiz,8,10\nName,Assignment,Score\nSynthetic A,Quiz,9\n";
  const otherSchema =
    "Course,Assignment,Score,Possible\nMath,Quiz,8,10\nAssignment,Course,Possible,Score\nQuiz 2,Math,10,9\n";
  const base = "Course,Assignment,Score,Possible\nMath,Quiz,8,10\n";
  const cases: [string, string][] = [
    [roster, "MULTIPLE_STUDENTS"],
    [nameRoster, "MULTIPLE_STUDENTS"],
    [otherSchema, "AMBIGUOUS_RECORDS"],
    // A numeric label does not hide an identity header, wider or same width.
    [
      base +
        "Student,Assignment,Score,Possible,2026\nSynthetic A,Quiz,9,10,1\n",
      "MULTIPLE_STUDENTS",
    ],
    [
      base + "Student,Assignment,Score,2026\nSynthetic A,Quiz,9,10\n",
      "MULTIPLE_STUDENTS",
    ],
    // Header positions are compared, blanks included.
    [
      base + "Course,Assignment,,Score,Possible\nMath,Exam,90,10,100\n",
      "AMBIGUOUS_RECORDS",
    ],
    [base + "Course,,Score,Possible\nMath,,10,100\n", "AMBIGUOUS_RECORDS"],
    [
      base + "Course,Assignment,Score,2026\nMath,Exam,9,10\n",
      "AMBIGUOUS_RECORDS",
    ],
    // The same cases after a first table with a trailing empty field.
    [
      "Course,Assignment,Score,Possible,\nMath,Quiz,8,10,\n" +
        "Student,Assignment,Score,Possible,2026\nSynthetic A,Quiz,9,10,1\n",
      "MULTIPLE_STUDENTS",
    ],
    [
      "Course,Assignment,Score,Possible,\nMath,Quiz,8,10,\n" +
        "Course,Assignment,,Score,Possible\nMath,Exam,90,10,100\n",
      "AMBIGUOUS_RECORDS",
    ],
    // Rows wider than the header cannot be mapped.
    [base + "Math,Exam,90,10,100\n", "AMBIGUOUS_RECORDS"],
  ];
  for (const adapter of [googleClassroom, infiniteCampus, jupiterEd]) {
    let saved: readonly Course[] = [];
    await importExport(new File([base], "x"), adapter, signal, async (c) => {
      saved = c;
    });
    const before = JSON.stringify(saved);
    for (const [text, reason] of cases) {
      await zeroSaves(adapter, text, reason);
      assert.equal(JSON.stringify(saved), before);
    }
  }
  // An exact repeat of the header is dropped, and identity words in data
  // cells are not mistaken for a header.
  const r = await run(
    jupiterEd,
    "Course,Assignment,Score,Possible\nMath,Quiz,8,10\nCourse,Assignment,Score,Possible\n" +
      "Math,Student,9,10\nMath,Name,,\nMath,Student email draft,7,10,\n",
  );
  assert.deepEqual(
    r.courses.flatMap((c) => c.assignments.map((a) => a.title)),
    ["Quiz", "Student", "Student email draft"],
  );
});

test("attendance labels are stored as clean single-line text", async () => {
  const r = await run(
    infiniteCampus,
    "<!doctype html><h2>Math</h2><table><tr><th>Assignment</th><th>Score</th><th>Possible</th></tr>" +
      "<tr><td>Quiz</td><td>8</td><td>10</td></tr></table>" +
      "<table><tr><th>Date</th><th>Attendance</th></tr>" +
      `<tr><td>2026-12-01</td><td>Absent\u0007 ${"x".repeat(120)}</td></tr></table>`,
  );
  const [a] = r.attendance;
  assert.equal(a.status, "absent");
  assert.ok(!/\p{Cc}/u.test(a.label));
  assert.ok(Array.from(a.label).length <= 80);
});

test("turned-in work without a grade is submitted and left out of the grade", async () => {
  const r = await run(
    jupiterEd,
    "course,assignment,status,score,possible\nM,Quiz,,8,10\nM,Essay,Turned in,,20\n" +
      "M,Lab,Not submitted,,5\nM,Poster,Not yet turned in,,5\nM,Report,Submitted,,0\n" +
      "M,Draft,To be submitted,,10\nM,Outline,Must be turned in,,10\n" +
      "M,Journal,Submitted late,,10\nM,Map,(Turned in),,10\n",
  );
  const c = r.courses[0];
  assert.deepEqual(
    c.assignments.map((a) => [a.title, a.status]),
    [
      ["Quiz", "graded"],
      ["Essay", "submitted"],
      ["Lab", "pending"],
      ["Poster", "pending"],
      ["Draft", "pending"],
      ["Outline", "pending"],
      ["Journal", "submitted"],
      ["Map", "submitted"],
    ],
  );
  assert.equal(grade(c), 80);
  assert.deepEqual(
    prioritize([c], Date.now())
      .map((p) => p.title)
      .sort(),
    ["Draft", "Lab", "Outline", "Poster"],
  );
});

test("large inferred extra credit is flagged for review", async () => {
  const r = await run(
    jupiterEd,
    "course,assignment,score,possible\nM,Quiz,8,10\nM,EC project,90,\n",
  );
  assert.deepEqual(
    r.warnings.filter((w) => w.code === "LARGE_BONUS").map((w) => w.item),
    ["EC project"],
  );
});

test("a contact table without scores is skipped, not imported", async () => {
  const html =
    "<html><h2>Math</h2><table><tr><th>Teacher</th><th>Email</th></tr><tr><td>T</td><td>t@example.org</td></tr></table>" +
    "<table><tr><th>Assignment</th><th>Score</th></tr><tr><td>Quiz</td><td>9/10</td></tr></table></html>";
  const r = await run(infiniteCampus, html);
  assert.ok(!JSON.stringify(r).includes("example.org"));
  assert.equal(r.courses[0].assignments.length, 1);
});

test("Classroom: one owner across posts and bundles, strict API join keys", async () => {
  const post = (id: string, userId: string) => ({
    courseWork: {
      id,
      title: id,
      maxPoints: 10,
      submissions: [{ userId, assignedGrade: 5 }],
    },
  });
  await zeroSaves(
    googleClassroom,
    JSON.stringify({ name: "C", posts: [post("a", "u1"), post("b", "u2")] }),
    "MULTIPLE_STUDENTS",
  );
  await zeroSaves(
    googleClassroom,
    JSON.stringify({
      name: "C",
      posts: [
        {
          courseWork: {
            id: "a",
            title: "a",
            maxPoints: 10,
            submissions: [{}, {}],
          },
        },
      ],
    }),
    "MULTIPLE_STUDENTS",
  );
  const api = JSON.parse(fixture("gclassroom-api.json"));
  const other = structuredClone(api);
  other.course.id = "700000000002";
  for (const s of other.studentSubmissions) s.userId = "someone-else";
  await zeroSaves(
    googleClassroom,
    JSON.stringify([api, other]),
    "MULTIPLE_STUDENTS",
  );
  const noKey = structuredClone(api);
  delete noKey.studentSubmissions[0].courseWorkId;
  await zeroSaves(googleClassroom, JSON.stringify(noKey), "AMBIGUOUS_RECORDS");
  const dupWork = structuredClone(api);
  dupWork.courseWork.push({ ...dupWork.courseWork[0] });
  await zeroSaves(
    googleClassroom,
    JSON.stringify(dupWork),
    "AMBIGUOUS_RECORDS",
  );
  const noArrays = structuredClone(api);
  delete noArrays.courseWork;
  await zeroSaves(
    googleClassroom,
    JSON.stringify(noArrays),
    "UNSUPPORTED_FORMAT",
  );
});

test("unknown denominators never become extra credit", async () => {
  const r = await run(
    jupiterEd,
    "course,assignment,score,possible\nM,Quiz,8,10\nM,Exam,90,\nM,Bonus round,2,0\n",
  );
  const c = r.courses[0];
  assert.deepEqual(
    c.assignments.map((a) => [a.title, a.status, a.possible]),
    [
      ["Quiz", "graded", 10],
      ["Bonus round", "bonus", 0],
    ],
  );
  assert.equal(grade(c), 100);
  assert.deepEqual(
    r.warnings.filter((w) => w.code === "UNKNOWN_POSSIBLE").map((w) => w.item),
    ["Exam"],
  );
  const api = JSON.parse(fixture("gclassroom-api.json"));
  delete api.courseWork[0].maxPoints;
  const g = await run(googleClassroom, JSON.stringify(api));
  assert.ok(!g.courses[0].assignments.some((a) => a.status === "bonus"));
  assert.ok(codes(g).includes("UNKNOWN_POSSIBLE"));
});

test("an incomplete re-import cannot erase a saved course", async () => {
  const good = "course,assignment,score,possible\nM,Quiz,8,10\n";
  let saved: readonly unknown[] = [];
  await importExport(new File([good], "x"), jupiterEd, signal, async (c) => {
    saved = c;
  });
  assert.equal(saved.length, 1);
  await zeroSaves(
    jupiterEd,
    "course,assignment,score,possible\nM,,,\n",
    "NO_COURSES",
  );
  await zeroSaves(
    jupiterEd,
    "course,assignment,score,possible\nM,Exam,90,\n",
    "NO_COURSES",
  );
  const r = await run(jupiterEd, good + "N,,,\n");
  assert.deepEqual(
    r.courses.map((c) => c.title),
    ["M"],
  );
});

test("conflicting rows with one native ID are not double counted", async () => {
  const r = await run(
    infiniteCampus,
    "course,assignment,assignment_id,score,possible\nM,Quiz,q1,8,10\nM,Quiz (regrade),q1,9,10\nM,Quiz,,5,10\nM,Quiz,,6,10\n",
  );
  const ids = r.courses[0].assignments.map((a) => a.id);
  assert.equal(ids.filter((id) => id === "q1").length, 1);
  assert.equal(ids.length, 3);
  assert.ok(codes(r).includes("NATIVE_ID_CONFLICT"));
  assert.ok(codes(r).includes("ID_COLLISION"));
});

test("dates keep entered times and reject impossible components", async () => {
  assert.equal(
    parseDate("12/31 8:15 AM", NOW),
    new Date(2026, 11, 31, 8, 15).getTime(),
  );
  assert.equal(
    parseDate("Jan 5 at 1:30 PM", NOW),
    new Date(2027, 0, 5, 13, 30).getTime(),
  );
  const api = JSON.parse(fixture("gclassroom-api.json"));
  api.courseWork[1].dueDate = { year: 2026, month: 2, day: 30 };
  api.courseWork[2].dueTime = { hours: 25, minutes: 0 };
  const r = await run(googleClassroom, JSON.stringify(api));
  const due = (id: string) =>
    r.courses[0].assignments.find((a) => a.id === id)!.due;
  assert.equal(due("800000000002"), null);
  assert.equal(due("800000000003"), null);
});

test("tutor context shows the local due date", async () => {
  const r = await run(
    jupiterEd,
    "course,assignment,due,possible\nM,Essay,12/18/2026,10\n",
  );
  const c = r.courses[0];
  const text = assignmentContext({
    course: c,
    assignmentId: c.assignments[0].id,
    consent: true,
    activeAssessment: false,
  });
  assert.match(text, /^due: 2026-12-18$/m);
});

test("preview reads check the byte size before reading", async () => {
  const { readExportFile, MAX_EXPORT_CHARS } = await import("./index.ts");
  let read = false;
  const big = {
    size: MAX_EXPORT_CHARS + 1,
    text: async () => ((read = true), ""),
  } as unknown as Blob;
  await rejectsWith(readExportFile(big, signal), "TOO_LARGE");
  assert.equal(read, false);
  await rejectsWith(
    run(
      jupiterEd,
      "course,assignment,score,possible\n" + "M,Q,1,2\n".repeat(20001),
    ),
    "TOO_LARGE",
  );
});

test("every supported fixture report passes the saveImport payload check", async () => {
  const pairs: [SchoolAdapter, string][] = [
    [googleClassroom, "gclassroom-takeout.json"],
    [googleClassroom, "gclassroom-api.json"],
    [infiniteCampus, "infinitecampus-grades.html"],
    [jupiterEd, "jupitered-grades.html"],
    [googleClassroom, "lockin-template.csv"],
    [infiniteCampus, "lockin-template.csv"],
    [jupiterEd, "lockin-template.csv"],
  ];
  for (const [adapter, file] of pairs) {
    const r = await run(adapter, fixture(file));
    assert.ok(r.courses.length > 0, `${adapter.source} ${file}`);
    importPayload(r);
  }
});

test("saved portal tables may open with a title row above the header", async () => {
  const page = fixture("titlerow-grades.html");
  assert.equal(detectAdapter(page), infiniteCampus);
  const r = await run(infiniteCampus, page);
  assert.deepEqual(
    r.courses[0].assignments.map((a) => [a.title, a.status]),
    [
      ["Cell model", "graded"],
      ["Enzyme lab", "pending"],
    ],
  );
  // A roster header below a title row is still refused.
  await zeroSaves(
    infiniteCampus,
    "<!doctype html><h2>Synthetic Biology</h2><table><tr><td>Class roster</td></tr>" +
      "<tr><th>Student</th><th>Assignment</th><th>Score</th></tr>" +
      "<tr><td>Synthetic A</td><td>Quiz</td><td>9</td></tr></table>",
    "MULTIPLE_STUDENTS",
  );
});

test("a saved Jupiter class Grades page imports with its categories", async () => {
  const page = fixture("jupiter-classpage.html");
  assert.equal(detectAdapter(page), jupiterEd);
  const r = await run(jupiterEd, page);
  assert.equal(r.courses.length, 1);
  const [c] = r.courses;
  // The class name comes from the class header box. The student's name in
  // the top tab and the print-only cell is never used.
  assert.equal(c.title, "Synthetic Geometry-A");
  assert.deepEqual(c.weights, { Homework: 40, Tests: 60 });
  // Header cells span several columns; Category still lines up. Scores are
  // rescaled to the points in the Worth column.
  assert.deepEqual(
    c.assignments.map((a) => [
      a.title,
      a.category,
      a.status,
      "earned" in a ? a.earned : null,
      a.possible,
      a.due,
    ]),
    [
      [
        "Synthetic homework 1",
        "Homework",
        "graded",
        18, // 9 / 10, worth 20 points
        20,
        endOfDay(2026, 12, 3),
      ],
      [
        "Synthetic homework 2",
        "Homework",
        "missing",
        null,
        30, // marked out of 15, worth 30 points
        endOfDay(2026, 12, 5),
      ],
      ["Synthetic test 1", "Tests", "graded", 40, 50, endOfDay(2026, 12, 8)],
    ],
  );
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /SAMPLE|Synthetic Teacher|Period 2|Valley/);
  importPayload(r);
});

test("Jupiter IDs stay the same when a title or due date changes", async () => {
  const page = fixture("jupiter-classpage.html");
  const ids = async (text: string) => {
    const [c] = (await run(jupiterEd, text)).courses;
    return [c.id, ...c.assignments.map((a) => a.id)];
  };
  const before = await ids(page);
  assert.deepEqual(before, [
    "jupitered:jc10000002",
    "ja10000011",
    "ja10000012",
    "ja10000013",
  ]);
  // Renamed class, renamed assignment and moved due date: same IDs.
  const edited = page
    .replace(/Synthetic Geometry-A<\/div>/, "Synthetic Geometry Honors-A</div>")
    .replace("Synthetic homework 1", "Synthetic homework 1 (revised)")
    .replace("<td>12/8</td>", "<td>12/9</td>");
  assert.notEqual(edited, page);
  assert.deepEqual(await ids(edited), before);
  // Without goassign numbers, IDs fall back to the content hash.
  const plain = page.replace(/ click="goassign\(\d+\)"/g, "");
  assert.ok((await ids(plain)).slice(1).every((id) => !id.startsWith("ja")));
  // Other platforms never read goassign numbers.
  const campus =
    "<!doctype html><h2>Synthetic Algebra</h2><table>" +
    "<tr><th>Assignment</th><th>Score</th></tr>" +
    '<tr click="goassign(10000099)"><td>Quiz</td><td>8/10</td></tr></table>';
  const r = await run(infiniteCampus, campus);
  assert.notEqual(r.courses[0].assignments[0].id, "ja10000099");
});

test("the Jupiter class number holds when the page has a course heading", async () => {
  const page = (body: string) =>
    '<!doctype html><title>Jupiter</title><form name="form1">' +
    '<input type="hidden" name="from" value="grades">' +
    '<input type="hidden" name="class1" value="123">' +
    body +
    "</form>";
  const table =
    "<table><tr><th>Assignment</th><th>Score</th></tr>" +
    '<tr click="goassign(1234)"><td>Quiz</td><td>8/10</td></tr></table>';
  const ids = async (text: string) =>
    (await run(jupiterEd, text)).courses.map((c) => [
      c.id,
      ...c.assignments.map((a) => a.id),
    ]);
  const expected = [["jupitered:jc123", "ja1234"]];
  assert.deepEqual(await ids(page(table)), expected);
  // A heading, then the same heading renamed: the course ID holds.
  assert.deepEqual(await ids(page("<h2>Course A</h2>" + table)), expected);
  assert.deepEqual(await ids(page("<h2>Course B</h2>" + table)), expected);
  // Two courses on one page: the single class number names neither.
  const two = await ids(
    page(
      "<h2>Course A</h2>" +
        table +
        "<h2>Course B</h2>" +
        table.replace("1234", "5678").replace("Quiz", "Test"),
    ),
  );
  assert.equal(two.length, 2);
  assert.ok(two.every(([id]) => id !== "jupitered:jc123"));
});

test("a Worth column rescales only on a Jupiter Grades page", async () => {
  const points = (r: ImportReport) =>
    r.courses[0].assignments.map((a) => [
      "earned" in a ? a.earned : null,
      a.possible,
    ]);
  // Blank Worth next to a numeric column: nothing is rescaled.
  const csv =
    "Course,Assignment,Score,Worth,Possible\n" +
    "Math,Quiz,8/10,,100\n" +
    "Math,Test,6/10,,10\n";
  for (const adapter of [infiniteCampus, jupiterEd])
    assert.deepEqual(points(await run(adapter, csv)), [
      [8, 10],
      [6, 10],
    ]);
  // A filled Worth column outside a Jupiter Grades page is not read.
  const csvFilled = csv.replace(",,100", ",20,100").replace(",,10", ",20,10");
  for (const adapter of [infiniteCampus, jupiterEd])
    assert.deepEqual(points(await run(adapter, csvFilled)), [
      [8, 10],
      [6, 10],
    ]);
  const table =
    "<!doctype html><h2>Synthetic Algebra</h2><table>" +
    "<tr><th>Assignment</th><th>Score</th><th>Worth</th><th>Possible</th></tr>" +
    "<tr><td>Quiz</td><td>8/10</td><td>× 20</td><td>100</td></tr></table>";
  assert.deepEqual(points(await run(infiniteCampus, table)), [[8, 10]]);
  // On a Jupiter Grades page, a blank Worth cell is not filled from the
  // next column.
  const page = fixture("jupiter-classpage.html").replace(
    /<td>×<\/td>(\s*)<td>50<\/td>/,
    "<td></td>$1<td>99</td>",
  );
  assert.notEqual(page, fixture("jupiter-classpage.html"));
  const r = await run(jupiterEd, page);
  assert.deepEqual(byTitle(r, "Synthetic Geometry-A", "Synthetic test 1"), {
    ...byTitle(r, "Synthetic Geometry-A", "Synthetic test 1"),
    earned: 40,
    possible: 50,
  });
});

test("Worth reads the next cell only across a real colspan", async () => {
  const jupiter = (header: string) =>
    '<!doctype html><title>Jupiter</title><form name="form1">' +
    '<input type="hidden" name="from" value="grades">' +
    '<table><tr><td class="wide"><div class="big">Synthetic Algebra-A</div></td></tr></table>' +
    `<table><tr><th>Assignment</th><th>Score</th>${header}</tr>` +
    "<tr><td>Quiz</td><td>8/10</td><td>×</td><td>100</td></tr>" +
    "<tr><td>Test</td><td>6/10</td><td></td><td>10</td></tr></table></form>";
  const points = async (page: string) =>
    (await run(jupiterEd, page)).courses[0].assignments.map((a) => [
      "earned" in a ? a.earned : null,
      a.possible,
    ]);
  // An ordinary blank header cell after Worth: the next column is separate.
  assert.deepEqual(await points(jupiter("<th>Worth</th><th></th>")), [
    [8, 10],
    [6, 10],
  ]);
  // Worth spanning two columns: "×" and the number are one value.
  assert.deepEqual(await points(jupiter('<th colspan="2">Worth</th>')), [
    [80, 100],
    [6, 10],
  ]);
});

test("an attendance-only page yields no invented course", async () => {
  await zeroSaves(
    infiniteCampus,
    "<!doctype html><title>Attendance | Infinite Campus</title><table>" +
      "<tr><th>Date</th><th>Attendance</th></tr><tr><td>12/01/2026</td><td>Absent</td></tr></table>",
    "NO_COURSES",
  );
});
