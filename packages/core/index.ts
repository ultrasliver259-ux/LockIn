export type Assignment = {
  id: string;
  title: string;
  category: string;
  due: number | null;
  possible: number;
} & (
  | { status: "pending" | "missing" | "submitted" }
  | { status: "graded" | "bonus"; earned: number }
);
export interface Course {
  id: string;
  title: string;
  credits: number;
  weights: Record<string, number>;
  assignments: Assignment[];
}
function positive(n: number) {
  if (!Number.isFinite(n) || n <= 0) throw Error("Expected positive value");
  return n;
}
export function grade(course: Course): number | null {
  const totals = new Map<string, { earned: number; possible: number }>();
  for (const a of course.assignments) {
    if (!Object.hasOwn(course.weights, a.category))
      throw Error("Unknown category");
    if (a.status === "pending" || a.status === "submitted") continue;
    const t = totals.get(a.category) ?? { earned: 0, possible: 0 };
    if (a.status !== "bonus") t.possible += positive(a.possible);
    if ("earned" in a) {
      if (!Number.isFinite(a.earned) || a.earned < 0)
        throw Error("Invalid score");
      t.earned += a.earned;
    }
    totals.set(a.category, t);
  }
  let weighted = 0,
    weight = 0;
  for (const [key, t] of totals) {
    if (!t.possible) continue;
    const w = positive(course.weights[key]);
    weighted += (w * t.earned) / t.possible;
    weight += w;
  }
  return weight ? (100 * weighted) / weight : null;
}
export function recover(course: Course, id: string, score: number) {
  const target = course.assignments.find((a) => a.id === id);
  if (!target || target.status === "bonus" || score > target.possible)
    throw Error("Invalid projection");
  return grade({
    ...course,
    assignments: course.assignments.map((a) =>
      a === target ? { ...a, status: "graded", earned: score } : a,
    ),
  });
}
export function gpa(courses: Course[]) {
  let points = 0,
    credits = 0;
  for (const course of courses) {
    const pct = grade(course);
    if (pct === null) continue;
    credits += positive(course.credits);
    points +=
      course.credits * [60, 70, 80, 90].filter((t) => pct + 1e-10 >= t).length;
  }
  return credits ? points / credits : null;
}
export function prioritize(courses: Course[], now = Date.now()) {
  return courses
    .flatMap((c) =>
      c.assignments
        .filter((a) => a.status === "pending" || a.status === "missing")
        .map((a) => {
          const days = a.due === null ? Infinity : (a.due - now) / 86400000;
          const impact =
            (recover(c, a.id, a.possible) ?? 0) - (recover(c, a.id, 0) ?? 0);
          return {
            ...a,
            courseId: c.id,
            priority:
              impact +
              (a.status === "missing" ? 30 : 0) +
              60 / (1 + Math.max(0, days)),
          };
        }),
    )
    .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
}
export const demo: Course[] = [
  {
    id: "math",
    title: "Algebra II",
    credits: 1,
    weights: { practice: 40, tests: 60 },
    assignments: [
      {
        id: "1",
        title: "Linear equations",
        category: "tests",
        possible: 100,
        status: "graded",
        earned: 85,
        due: null,
      },
      {
        id: "2",
        title: "Graphing lines",
        category: "practice",
        possible: 10,
        status: "missing",
        due: null,
      },
      {
        id: "3",
        title: "Quadratic functions",
        category: "practice",
        possible: 20,
        status: "pending",
        due: Date.now() + 86400000,
      },
    ],
  },
];
export { assertCourses } from "./validate.ts";
export { importExport, normalizedJson, type ExportParser } from "./import.ts";
export * from "./metadata.ts";
