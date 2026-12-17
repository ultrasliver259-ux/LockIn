import type { PageInfo } from "./pages.ts";
import type { Course } from "@lockin/core";

/** Stable reasons for a rejected export. The Error message stays
 * INVALID_EXPORT so errorCode() in src/ipc.ts maps it without changes. */
export type ExportFailure =
  | "UNSUPPORTED_FORMAT"
  | "MALFORMED_JSON"
  | "MALFORMED_CSV"
  | "MISSING_COLUMNS"
  | "MULTIPLE_STUDENTS"
  | "AMBIGUOUS_RECORDS"
  | "NO_COURSES"
  | "TOO_LARGE";

export class ExportError extends Error {
  readonly reason: ExportFailure;
  /** Set when the file is a known page that holds no importable grades. */
  page?: PageInfo;
  constructor(reason: ExportFailure, page?: PageInfo) {
    super("INVALID_EXPORT");
    this.name = "ExportError";
    this.reason = reason;
    if (page) this.page = page;
  }
}

export type WarningCode =
  | "EXCUSED_SKIPPED"
  | "UNGRADED_SKIPPED"
  | "NON_NUMERIC_SCORE"
  | "PERCENT_SCORE"
  | "UNKNOWN_DATE"
  | "DUPLICATE_MERGED"
  | "ID_COLLISION"
  | "WEIGHTS_INCOMPLETE"
  | "CREDITS_DEFAULTED"
  | "TEXT_TRUNCATED"
  | "UNKNOWN_POSSIBLE"
  | "NATIVE_ID_CONFLICT"
  | "EMPTY_COURSE_SKIPPED"
  | "LARGE_BONUS";

export interface ImportWarning {
  code: WarningCode;
  course?: string;
  item?: string;
}

/** Attendance is extracted where an export provides it. The canonical Course
 * snapshot has no attendance field yet, so desktop.save does not persist it. */
export interface AttendanceRecord {
  courseId: string | null;
  date: number | null;
  status: "present" | "absent" | "tardy" | "excused" | "other";
  excused: boolean | null;
  label: string;
}

export interface ImportReport {
  source: string;
  format: string;
  /** Unix ms when LockIn parsed the export. */
  parsedAt: number;
  /** Unix ms the export says it was produced, when it says so. */
  exportedAt: number | null;
  courses: Course[];
  attendance: AttendanceRecord[];
  warnings: ImportWarning[];
}

export interface ParseOptions {
  signal: AbortSignal;
  /** Clock used for missing-work inference and parsedAt. */
  now?: number;
}

export const MAX_EXPORT_CHARS = 5 * 1024 * 1024;

/** Reads a selected file for preview, checking its byte size before reading
 * it into memory. Rejects with TOO_LARGE or AbortError. */
export async function readExportFile(file: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  if (file.size > MAX_EXPORT_CHARS) throw new ExportError("TOO_LARGE");
  const text = await file.text();
  signal.throwIfAborted();
  return text;
}

export function checkSize(text: string) {
  if (text.length > MAX_EXPORT_CHARS) throw new ExportError("TOO_LARGE");
}
