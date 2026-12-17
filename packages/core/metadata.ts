import type { Course } from "./index.ts";
import { assertCourses } from "./validate.ts";

export interface AttendanceRecord {
  courseId: string | null;
  date: number | null;
  status: "present" | "absent" | "tardy" | "excused" | "other";
  excused: boolean | null;
  label: string;
}
export interface ImportSnapshot {
  source: string;
  format: string;
  parsedAt: number;
  exportedAt: number | null;
  courses: readonly Course[];
  attendance: readonly AttendanceRecord[];
}
export interface ImportMetadata {
  provenance: {
    courseId: string;
    source: string;
    format: string;
    importedAt: number;
    exportedAt: number | null;
  }[];
  attendance: AttendanceRecord[];
}

const validIdentifier = (s: string) =>
  typeof s === "string" && /^[a-z0-9_-]{1,64}$/.test(s);
const validTime = (n: number) =>
  Number.isSafeInteger(n) && Math.abs(n) <= 8640000000000000;

export function validateSource(source: string, courses: readonly Course[]) {
  assertCourses(courses);
  if (
    !validIdentifier(source) ||
    courses.some(
      (c) =>
        !c.id.startsWith(source + ":") ||
        !c.id.slice(source.length + 1).trim() ||
        c.id.includes("\0"),
    )
  )
    throw Error("INVALID_SOURCE");
  if (!courses.length || courses.some((c) => !c.assignments.length))
    throw Error("INVALID_IMPORT");
}

// Pick only the persisted fields. Never forward warnings, file names or raw exports.
export function importPayload(report: ImportSnapshot) {
  const { source, format, parsedAt, exportedAt, courses, attendance } = report;
  validateSource(source, courses);
  const ids = new Set(courses.map((c) => c.id));
  if (
    !validIdentifier(format) ||
    !validTime(parsedAt) ||
    (exportedAt !== null && !validTime(exportedAt)) ||
    !Array.isArray(attendance)
  )
    throw Error("INVALID_IMPORT");
  for (const a of attendance) {
    if (
      !a ||
      Object.keys(a).some(
        (k) => !["courseId", "date", "status", "excused", "label"].includes(k),
      ) ||
      (a.courseId !== null && !ids.has(a.courseId)) ||
      (a.date !== null && !validTime(a.date)) ||
      !["present", "absent", "tardy", "excused", "other"].includes(a.status) ||
      (a.excused !== null && typeof a.excused !== "boolean") ||
      typeof a.label !== "string" ||
      !a.label.trim() ||
      Array.from(a.label).length > 80 ||
      /\p{Cc}/u.test(a.label)
    )
      throw Error("INVALID_IMPORT");
  }
  return {
    courses,
    attendance,
    provenance: { source, format, importedAt: parsedAt, exportedAt },
  };
}
