import { test } from "node:test";
import assert from "node:assert/strict";
import { detectAdapter, infiniteCampus, jupiterEd } from "./adapters.ts";
import { identifyPage } from "./pages.ts";
import { ExportError } from "./report.ts";
import { parseSchedule } from "./schedule.ts";

const signal = new AbortController().signal;
const NOW = Date.UTC(2027, 8, 1);

// Synthetic text in the layout of the Infinite Campus "Student Schedule"
// report as copied from its PDF view. All names are invented.
const SCHEDULE = `2027-2028
Synthetic Valley
Senior High School
Page 1 of 1
Student Schedule For SAMPLE, STUDENT
Grade: 10
Term(s): S1 Courses enrolled: 3
Term S1 (07/10/27- 12/30/27)
1
90001A-1 (Regular I (0-6), A-Block (1,3,5), F-Finals (0,1,2))
Synthetic Algebra II-A
Teacher, Alpha
Rm: 101
2
90002A-2 (Regular I (0-6), B-Block (2,4,6))
Synthetic Chemistry-A
Teacher, Beta
Rm: 102
Start: 07/12/2027
0 90003A-7 (Regular I (0-6), A-Block (1,3,5))
Synthetic Independent Study-A
`;

test("a pasted Campus schedule report becomes schedule entries", () => {
  const r = parseSchedule(SCHEDULE, NOW);
  assert.deepEqual(
    r.terms.map((t) => t.name),
    ["S1"],
  );
  assert.deepEqual(
    r.entries.map((e) => [e.period, e.section, e.course, e.teacher, e.room]),
    [
      ["1", "90001A-1", "Synthetic Algebra II-A", "Teacher, Alpha", "101"],
      ["2", "90002A-2", "Synthetic Chemistry-A", "Teacher, Beta", "102"],
      ["0", "90003A-7", "Synthetic Independent Study-A", null, null],
    ],
  );
  assert.match(r.entries[0].pattern ?? "", /A-Block \(1,3,5\)/);
  assert.equal(r.entries[1].start, new Date(2027, 6, 12, 23, 59).getTime());
  assert.ok(r.entries.every((e) => e.term === "S1"));
  // The student's own name in the header is never kept.
  assert.ok(!JSON.stringify(r).includes("SAMPLE"));
});

test("column-layout text, with periods inside each block, also parses", () => {
  const layout = `Student Schedule For SAMPLE, STUDENT
      Term S1 (07/10/27- 12/30/27)
      90001A-1 (Regular I (0-6), A-Block (1,3,5))
      Synthetic Algebra II-A
  1
      Teacher, Alpha
      Rm: 101
      90002A-2 (Regular I (0-6), B-Block (2,4,6))
      Synthetic Chemistry-A
  2         Teacher, Beta
      Rm: 102
`;
  assert.deepEqual(
    parseSchedule(layout, NOW).entries.map((e) => [
      e.period,
      e.course,
      e.teacher,
      e.room,
    ]),
    [
      ["1", "Synthetic Algebra II-A", "Teacher, Alpha", "101"],
      ["2", "Synthetic Chemistry-A", "Teacher, Beta", "102"],
    ],
  );
});

test("schedules for two students, or with no classes, are refused", () => {
  const twice = SCHEDULE + "Student Schedule For OTHER, PERSON\n" + SCHEDULE;
  assert.throws(
    () => parseSchedule(twice, NOW),
    (e: unknown) =>
      e instanceof ExportError && e.reason === "MULTIPLE_STUDENTS",
  );
  assert.throws(
    () => parseSchedule("Grade: 10\nPage 1 of 1\n", NOW),
    (e: unknown) => e instanceof ExportError && e.reason === "NO_COURSES",
  );
});

// Reduced synthetic copies of the two page layouts from the 2026-12-17
// sanitized samples. Text is invented; only the structure is kept.
const CAMPUS_FRAME = `<!-- saved from url=(0000)https://campus.example.invalid/campus/ -->
<html><head><title>Attendance | Infinite Campus</title></head><body>
<ic-nav-wrapper-app><nav><ul>
<li><a class="tool">Home</a></li>
<li><a class="tool tool--active">Attendance</a></li>
</ul></nav>
<ul><li><a class="notification__text">SAMPLE was marked Absent in Synthetic Algebra on 12/10/2027</a></li></ul>
<main><iframe class="iframeWorkspace" data-cy="workspace-frame" id="main-workspace"></iframe></main>
</ic-nav-wrapper-app></body></html>`;

const JUPITER_TODO = `<!-- saved from url=(0000)https://login.jupitered.com/ -->
<html><head><title>Jupiter</title></head><body><form name="form1">
<input name="from" type="hidden" value="todo"/>
<div class="whitebox classbox"><table><tr class="hi"><td><div class="big wrap">Synthetic Algebra-A</div></td>
<td><div class="big">88.5%   B+</div></td></tr></table>
<table><tr class="rowhi"><td></td><td><div>Due 12/10</div></td>
<td><div>Synthetic practice 1 <b class="red"><i>missing</i></b></div></td></tr></table></div>
</form></body></html>`;

test("pages without grades say which page to save instead", async () => {
  assert.equal(detectAdapter(CAMPUS_FRAME), infiniteCampus);
  assert.equal(detectAdapter(JUPITER_TODO), jupiterEd);
  for (const [adapter, page, kind, tool] of [
    [infiniteCampus, CAMPUS_FRAME, "campus-frame", "Attendance"],
    [jupiterEd, JUPITER_TODO, "jupiter-todo", "To Do"],
  ] as const) {
    assert.equal(identifyPage(page)?.kind, kind);
    await assert.rejects(
      adapter.analyze(page, { signal }),
      (e: unknown) =>
        e instanceof ExportError &&
        e.reason === "NO_COURSES" &&
        e.page?.kind === kind &&
        e.page.tool === tool &&
        !/Synthetic|SAMPLE/.test(e.page.advice),
    );
  }
});
