import type { Course } from "@lockin/core";

export function courseUpsert(course: Course): readonly Course[] {
  return [course];
}
