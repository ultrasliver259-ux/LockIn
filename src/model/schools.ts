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
      "Offline parsers for a saved Grades page (not yet verified on a real layout) and for copied Student Schedule text are in the integrations package. This screen does not call them yet.",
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

export type RemovedAssignment = {
  courseId: string;
  id: string;
  title: string;
};

export type CheckedExport =
  | {
      ok: true;
      courses: Course[];
      duplicates: string[];
      removed: RemovedAssignment[];
    }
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
  if (!data.length || data.some((course) => course.assignments.length === 0)) {
    return { ok: false, code: "EMPTY_IMPORT" };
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
  const saved = new Map(existing.map((course) => [course.id, course]));
  const removed = data.flatMap((course) => {
    const prior = saved.get(course.id);
    if (!prior) return [];
    const next = new Set(course.assignments.map((assignment) => assignment.id));
    return prior.assignments
      .filter((assignment) => !next.has(assignment.id))
      .map((assignment) => ({
        courseId: prior.id,
        id: assignment.id,
        title: assignment.title,
      }));
  });
  return {
    ok: true,
    courses: data,
    duplicates: data
      .filter((course) => saved.has(course.id))
      .map((course) => course.id),
    removed,
  };
}

export type ImportTicket = {
  generation: number;
  courses: Course[] | null;
};

export function beginImportRead(generation: number): ImportTicket {
  return { generation: generation + 1, courses: null };
}

export function publishImportRead(
  current: ImportTicket,
  ticket: number,
  courses: Course[] | null,
): ImportTicket {
  if (ticket !== current.generation) return current;
  return { generation: current.generation, courses };
}

export function writableCourses(
  current: ImportTicket,
): readonly Course[] | null {
  return current.courses;
}

export function coursesForConfirmedSave(
  checked: Extract<CheckedExport, { ok: true }>,
  confirmRemoved: boolean,
): { ok: true; courses: Course[] } | { ok: false; code: string } {
  if (checked.removed.length > 0 && !confirmRemoved) {
    return { ok: false, code: "CONFIRM_REMOVAL" };
  }
  return { ok: true, courses: checked.courses };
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
