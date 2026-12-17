import { assertCourses, type Course } from "@lockin/core";

export type SchoolSource = {
  id: string;
  title: string;
  parser: "json" | null;
  detail: string;
};

export const schoolSources: readonly SchoolSource[] = [
  {
    id: "google-classroom",
    title: "Google Classroom",
    parser: null,
    detail:
      "No Classroom parser is connected to this screen. Live sync is not available.",
  },
  {
    id: "infinite-campus",
    title: "Infinite Campus",
    parser: null,
    detail:
      "An offline parser for some Campus report text is in the integrations package. This screen does not call it yet.",
  },
  {
    id: "jupiter-ed",
    title: "Jupiter Ed",
    parser: null,
    detail:
      "An offline parser for a class Grades page is in the integrations package. This screen does not call it yet.",
  },
  {
    id: "json",
    title: "Normalized JSON",
    parser: "json",
    detail:
      "This parser is part of the foundation and accepts an authorized UTF-8 file.",
  },
];

export type CheckedExport =
  | { ok: true; courses: Course[]; duplicates: string[] }
  | { ok: false; code: string };

export function checkParsed(
  data: unknown,
  source: string,
  existing: readonly Course[],
): CheckedExport {
  try {
    assertCourses(data);
  } catch {
    return { ok: false, code: "INVALID_COURSE" };
  }
  if (
    !/^[a-z0-9_-]+$/.test(source) ||
    data.some(
      (course) =>
        !course.id.startsWith(`${source}:`) ||
        course.id.length <= source.length + 1,
    )
  ) {
    return { ok: false, code: "INVALID_SOURCE" };
  }
  const saved = new Set(existing.map((course) => course.id));
  return {
    ok: true,
    courses: data,
    duplicates: data
      .filter((course) => saved.has(course.id))
      .map((course) => course.id),
  };
}

export const sampleExport = [
  {
    id: "json:sample",
    title: "Sample course",
    credits: 1,
    weights: { work: 1 },
    assignments: [
      {
        id: "task",
        title: "Sample task",
        category: "work",
        due: null,
        possible: 10,
        status: "pending",
      },
    ],
  },
];
