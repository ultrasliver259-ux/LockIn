import type { Course } from "./index.ts";
type Row = Record<string, unknown>;
function row(value: unknown, keys?: string[]): value is Row {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (!keys || Object.keys(value).every((k) => keys.includes(k)))
  );
}
function positive(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}
function unique(value: unknown, ids: Set<string>) {
  if (typeof value !== "string" || !value.trim() || ids.has(value))
    return false;
  ids.add(value);
  return true;
}
export function assertCourses(data: unknown): asserts data is Course[] {
  const ids = new Set<string>();
  if (!Array.isArray(data)) throw Error("INVALID_COURSE");
  for (const c of data) {
    if (
      !row(c, ["id", "title", "credits", "weights", "assignments"]) ||
      !unique(c.id, ids) ||
      typeof c.title !== "string" ||
      !positive(c.credits) ||
      !row(c.weights) ||
      !Object.values(c.weights).every(positive) ||
      !Array.isArray(c.assignments)
    )
      throw Error("INVALID_COURSE");
    const seen = new Set<string>();
    for (const a of c.assignments) {
      if (
        !row(a, [
          "id",
          "title",
          "category",
          "due",
          "possible",
          "status",
          "earned",
        ]) ||
        !unique(a.id, seen) ||
        typeof a.title !== "string" ||
        typeof a.category !== "string" ||
        !Object.hasOwn(c.weights, a.category) ||
        (a.due !== null && !Number.isSafeInteger(a.due)) ||
        (a.status === "bonus" ? a.possible !== 0 : !positive(a.possible))
      )
        throw Error("INVALID_COURSE");
      if (a.status === "graded" || a.status === "bonus") {
        if (a.earned !== 0 && !positive(a.earned))
          throw Error("INVALID_COURSE");
      } else if (
        (a.status !== "pending" &&
          a.status !== "missing" &&
          a.status !== "submitted") ||
        "earned" in a
      )
        throw Error("INVALID_COURSE");
    }
  }
}
