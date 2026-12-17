import { demo, type Course } from "@lockin/core";
import { atHour } from "./academic.ts";

function course(
  id: string,
  title: string,
  weights: Record<string, number>,
  assignments: Course["assignments"],
): Course {
  return { id, title, credits: 1, weights, assignments };
}

export function sampleCourses(now: number): Course[] {
  const algebra = structuredClone(demo[0]);
  algebra.assignments = algebra.assignments.map((assignment) =>
    assignment.id === "3"
      ? { ...assignment, due: atHour(now, 1, 16) }
      : assignment,
  );
  return [
    algebra,
    course("bio", "Biology", { labs: 30, tests: 50, homework: 20 }, [
      {
        id: "lab1",
        title: "Cell membrane lab",
        category: "labs",
        due: atHour(now, -6, 11),
        possible: 20,
        status: "graded",
        earned: 18,
      },
      {
        id: "hw1",
        title: "Enzyme worksheet",
        category: "homework",
        due: atHour(now, -2, 9),
        possible: 10,
        status: "missing",
      },
      {
        id: "quiz1",
        title: "Photosynthesis quiz",
        category: "tests",
        due: atHour(now, 3, 10),
        possible: 40,
        status: "pending",
      },
      {
        id: "bonus1",
        title: "Science fair reflection",
        category: "labs",
        due: null,
        possible: 0,
        status: "bonus",
        earned: 2,
      },
    ]),
    course("eng", "English 11", { essays: 70, discussion: 30 }, [
      {
        id: "disc1",
        title: "Seminar notes",
        category: "discussion",
        due: atHour(now, -1, 14),
        possible: 10,
        status: "graded",
        earned: 9,
      },
      {
        id: "essay1",
        title: "Close reading draft",
        category: "essays",
        due: atHour(now, 0, 23),
        possible: 100,
        status: "pending",
      },
    ]),
    course("hist", "US History", { tests: 60, papers: 40 }, [
      {
        id: "unit",
        title: "Unit test",
        category: "tests",
        due: atHour(now, -10, 9),
        possible: 100,
        status: "graded",
        earned: 88,
      },
      {
        id: "final",
        title: "Final exam",
        category: "tests",
        due: atHour(now, 6, 9),
        possible: 100,
        status: "pending",
      },
      {
        id: "paper",
        title: "Primary source essay",
        category: "papers",
        due: atHour(now, -8, 16),
        possible: 100,
        status: "graded",
        earned: 84,
      },
      {
        id: "makeup",
        title: "Chapter 4 makeup response",
        category: "papers",
        due: atHour(now, -4, 9),
        possible: 10,
        status: "missing",
      },
    ]),
    course("art", "Studio Art", { projects: 100 }, [
      {
        id: "sketch",
        title: "Sketchbook review",
        category: "projects",
        due: atHour(now, -3, 13),
        possible: 50,
        status: "graded",
        earned: 46,
      },
      {
        id: "install",
        title: "Installation proposal",
        category: "projects",
        due: atHour(now, 9, 15),
        possible: 50,
        status: "pending",
      },
    ]),
  ];
}
