import assert from "node:assert/strict";
import { test } from "node:test";
import { grade, gpa } from "@lockin/core";
import {
  applyScore,
  categoryLines,
  dailyBriefing,
  diffGrades,
  dueToday,
  estimateMinutes,
  missingAssignments,
  planBlocks,
  pointsFor,
  scoreNeeded,
  upcomingAssessments,
  workload,
} from "./academic.ts";
import { sampleCourses } from "./preview.ts";

const now = new Date(2026, 11, 16, 15).getTime();

test("sample algebra keeps the foundation projection", () => {
  const [algebra] = sampleCourses(now);
  assert.equal(grade(algebra), 51);
  assert.equal(grade(applyScore(algebra, "2", 10)), 91);
  const needed = scoreNeeded(algebra, "2", 90);
  assert.ok(needed !== null && needed <= 10);
  assert.ok((grade(applyScore(algebra, "2", needed)) ?? 0) + 1e-9 >= 90);
  if (needed > 0.01) {
    assert.ok((grade(applyScore(algebra, "2", needed - 0.01)) ?? 100) < 90);
  }
});

test("submitted work stays out of the grade and the queue", () => {
  const [algebra] = sampleCourses(now);
  const submitted = {
    ...algebra,
    assignments: [
      ...algebra.assignments,
      {
        id: "handed",
        title: "Lab check-in",
        category: "practice",
        due: now,
        possible: 10,
        status: "submitted" as const,
      },
    ],
  };
  assert.equal(grade(submitted), grade(algebra));
  assert.equal(estimateMinutes(submitted.assignments.at(-1)!), 0);
  assert.equal(
    dueToday([submitted], now).some((item) => item.id === "handed"),
    false,
  );
  assert.equal(
    workload([submitted], {}).items.some(
      (item) => item.assignment.id === "handed",
    ),
    false,
  );
});

test("category lines skip submitted work the same way as the grade", () => {
  const course = {
    id: "math",
    title: "Algebra II",
    credits: 1,
    weights: { practice: 1 },
    assignments: [
      {
        id: "done",
        title: "Quiz",
        category: "practice",
        due: null,
        possible: 10,
        status: "graded" as const,
        earned: 9,
      },
      {
        id: "handed",
        title: "Lab check-in",
        category: "practice",
        due: null,
        possible: 10,
        status: "submitted" as const,
      },
    ],
  };
  assert.equal(grade(course), 90);
  const [line] = categoryLines(course);
  assert.equal(line?.possible, 10);
  assert.equal(line?.earned, 9);
  assert.equal(line?.percent, 90);
});

test("points follow the core GPA thresholds", () => {
  for (const course of sampleCourses(now)) {
    const percent = grade(course);
    if (percent === null) continue;
    assert.equal(gpa([{ ...course, credits: 1 }]), pointsFor(percent));
  }
});

test("today, missing work and assessments stay distinct", () => {
  const courses = sampleCourses(now);
  assert.ok(
    dueToday(courses, now).some((item) => item.title === "Close reading draft"),
  );
  assert.ok(
    missingAssignments(courses).some((item) => item.title === "Graphing lines"),
  );
  assert.ok(
    upcomingAssessments(courses, now).some(
      (item) => item.title === "Photosynthesis quiz",
    ),
  );
  assert.equal(
    upcomingAssessments(courses, now).some(
      (item) => item.title === "Graphing lines",
    ),
    false,
  );
});

test("planner fills the budget without passing it", () => {
  const blocks = planBlocks(sampleCourses(now), {}, 25, 70, now);
  const total = blocks.reduce((sum, block) => sum + block.minutes, 0);
  assert.ok(total > 0 && total <= 70);
  assert.ok(blocks.every((block) => block.minutes <= 25));
});

test("briefing names the queue and hides secrets", () => {
  const text = dailyBriefing({
    courses: sampleCourses(now),
    now,
    targetGpa: 3,
    estimates: {},
  });
  assert.match(text, /Graphing lines|Close reading draft|Enzyme worksheet/);
  assert.equal(text.includes("sk-"), false);
  assert.match(
    dailyBriefing({ courses: [], now, targetGpa: 3, estimates: {} }),
    /No courses/,
  );
});

test("grade diffs ignore a first snapshot and unchanged scores", () => {
  const courses = sampleCourses(now);
  assert.deepEqual(diffGrades([], courses), []);
  const changed = courses.map((course) =>
    course.id === "math" ? applyScore(course, "2", 8) : course,
  );
  const [diff] = diffGrades(courses, changed);
  assert.equal(diff?.title, "Graphing lines");
  assert.equal(diff?.before, null);
  assert.equal(diff?.after, 8);
});
