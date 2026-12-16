import type { Course } from "@lockin/core";
export interface SchoolReader {
  readonly source: string;
  /** Adapter verifies current authorization before reading. Never return session material. */
  readAuthorizedCourses(signal: AbortSignal): Promise<readonly Course[]>;
}
