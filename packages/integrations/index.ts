import type { Course } from "@lockin/core";

/**
 * Legacy shape kept for compatibility. Online readers are not supported in
 * the webview. Future synchronization runs in Rust; see docs/SYNC.md.
 */
export interface SchoolReader {
  readonly source: string;
  /** Adapter verifies current authorization before reading. Never return session material. */
  readAuthorizedCourses(signal: AbortSignal): Promise<readonly Course[]>;
}

export {
  adapters,
  detectAdapter,
  googleClassroom,
  infiniteCampus,
  jupiterEd,
  type SchoolAdapter,
} from "./adapters.ts";
export { API_BUNDLE_KIND } from "./google-classroom.ts";
export {
  ExportError,
  MAX_EXPORT_CHARS,
  readExportFile,
  type AttendanceRecord,
  type ExportFailure,
  type ImportReport,
  type ImportWarning,
  type ParseOptions,
  type WarningCode,
} from "./report.ts";
export {
  assignmentContext,
  ConsentRequired,
  tutorMessage,
  TUTOR_MAX_BYTES,
  type ContextRequest,
  type TutorAttachment,
  type TutorMessage,
  type TutorMessageRequest,
} from "./ai-context.ts";
export { cleanText } from "./normalize.ts";
export { identifyPage, type PageInfo, type PageKind } from "./pages.ts";
export {
  parseSchedule,
  type ScheduleEntry,
  type ScheduleReport,
  type ScheduleTerm,
} from "./schedule.ts";
