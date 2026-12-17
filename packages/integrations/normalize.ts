// Shared normalization from platform-shaped records to canonical Course
// snapshots. Adapters produce RawCourse values; buildCourses applies one set
// of rules for IDs, deduplication, categories, extra credit and sanitizing.
import type { Assignment, Course } from "@lockin/core";
import type { ImportWarning, WarningCode } from "./report.ts";

export type RawStatus =
  "graded" | "missing" | "pending" | "submitted" | "excused" | "bonus";

export interface RawAssignment {
  nativeId?: string | null;
  title: string;
  category?: string | null;
  due: number | null;
  status: RawStatus;
  earned?: number | null;
  possible?: number | null;
}

export interface RawCourse {
  nativeId?: string | null;
  title: string;
  /** Used only to keep two sections of the same course apart. */
  section?: string | null;
  credits?: number | null;
  /** Category name to weight percent. Null or empty means total points. */
  weights?: Record<string, number> | null;
  assignments: RawAssignment[];
}

export const TOTAL_POINTS = "Total points";
const GENERAL = "General";

export class Warnings {
  readonly list: ImportWarning[] = [];
  add(code: WarningCode, course?: string, item?: string) {
    this.list.push({
      code,
      ...(course === undefined ? {} : { course }),
      ...(item === undefined ? {} : { item }),
    });
  }
}

const INVISIBLE =
  /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g;
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Collapse whitespace, drop control and bidirectional override characters,
 * replace unpaired surrogates and cap the length in code points. */
export function cleanText(value: unknown, max = 200, warnings?: Warnings) {
  const text = String(value ?? "")
    .replace(LONE_SURROGATE, "\uFFFD")
    .normalize("NFC")
    .replace(INVISIBLE, " ")
    .replace(/\s+/g, " ")
    .trim();
  const points = Array.from(text);
  if (points.length <= max) return text;
  warnings?.add("TEXT_TRUNCATED", undefined, points.slice(0, 40).join(""));
  return points.slice(0, max).join("").trimEnd();
}

/** FNV-1a 64-bit hash rendered in base 36. Opaque and stable across runs. */
export function stableHash(...parts: string[]) {
  let h = 0xcbf29ce484222325n;
  for (const ch of new TextEncoder().encode(parts.join("\u001F"))) {
    h ^= BigInt(ch);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(36).padStart(13, "0");
}

function safeId(native: string | null | undefined, ...fallback: string[]) {
  const n = native == null ? "" : String(native).trim();
  if (/^[A-Za-z0-9_.-]{1,64}$/.test(n)) return n;
  return stableHash(...(n ? [n] : fallback.map((p) => p.toLowerCase())));
}

function safeNative(native: string | null | undefined) {
  const n = native == null ? "" : String(native).trim();
  if (!n) return null;
  return /^[A-Za-z0-9_.-]{1,64}$/.test(n) ? n : stableHash(n);
}

function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

export function buildCourses(
  source: string,
  raws: RawCourse[],
  warnings: Warnings,
): Course[] {
  const merged = new Map<string, RawCourse>();
  for (const raw of raws) {
    const title = cleanText(raw.title, 200, warnings) || "Untitled course";
    const section = cleanText(raw.section ?? "", 80);
    const id = `${source}:${safeId(raw.nativeId, title, section)}`;
    const prev = merged.get(id);
    if (prev) {
      prev.assignments.push(...raw.assignments);
      prev.weights = { ...(raw.weights ?? {}), ...(prev.weights ?? {}) };
      prev.credits ??= raw.credits;
    } else {
      merged.set(id, {
        ...raw,
        title,
        weights: raw.weights ? { ...raw.weights } : null,
        assignments: [...raw.assignments],
      });
    }
  }
  const courses: Course[] = [];
  for (const [id, raw] of merged) {
    const course = buildCourse(id, raw, warnings);
    // Saving an empty snapshot would erase a previously imported course.
    if (course.assignments.length) {
      flagLargeBonus(course, warnings);
      courses.push(course);
    } else warnings.add("EMPTY_COURSE_SKIPPED", course.title);
  }
  return courses;
}

/** Extra credit is inferred from flags, titles and zero denominators. When
 * the bonus in a category exceeds a quarter of its graded points, each bonus
 * item is flagged so the preview can ask the student to check it. */
function flagLargeBonus(course: Course, warnings: Warnings) {
  const bonus = new Map<string, number>();
  const graded = new Map<string, number>();
  for (const a of course.assignments) {
    if (a.status === "bonus")
      bonus.set(a.category, (bonus.get(a.category) ?? 0) + (a.earned ?? 0));
    else if (a.status === "graded")
      graded.set(a.category, (graded.get(a.category) ?? 0) + a.possible);
  }
  for (const a of course.assignments) {
    if (a.status !== "bonus") continue;
    const b = bonus.get(a.category) ?? 0;
    if (b > 0 && b > 0.25 * (graded.get(a.category) ?? 0))
      warnings.add("LARGE_BONUS", course.title, a.title);
  }
}

function buildCourse(id: string, raw: RawCourse, warnings: Warnings): Course {
  const title = raw.title;
  let credits = raw.credits;
  if (!finite(credits) || credits <= 0) {
    credits = 1;
    warnings.add("CREDITS_DEFAULTED", title);
  }
  const named = new Map<string, number>();
  for (const [name, w] of Object.entries(raw.weights ?? {})) {
    const key = cleanText(name, 80);
    if (key && finite(w) && w >= 0) named.set(key, w);
  }
  const items = raw.assignments
    .map((a) => ({
      ...a,
      title: cleanText(a.title, 200, warnings) || "Untitled assignment",
      category: cleanText(a.category ?? "", 80) || GENERAL,
    }))
    .filter((a) => {
      if (a.status !== "excused") return true;
      warnings.add("EXCUSED_SKIPPED", title, a.title);
      return false;
    });
  const used = new Set(items.map((a) => a.category));
  // Weighted only when every used category has a known weight.
  let weighted = named.size > 0 && [...used].every((c) => named.has(c));
  if (named.size > 0 && !weighted) warnings.add("WEIGHTS_INCOMPLETE", title);
  const weights: Record<string, number> = {};
  const out: Assignment[] = [];
  const seen = new Map<string, string>();
  for (const a of items) {
    let category = weighted ? a.category : TOTAL_POINTS;
    if (weighted && !(named.get(category)! > 0)) {
      // Zero-weight categories do not count toward the grade.
      warnings.add("UNGRADED_SKIPPED", title, a.title);
      continue;
    }
    const assignment = toAssignment(a, category, title, warnings);
    if (!assignment) continue;
    const native = safeNative(a.nativeId);
    const base = native ?? safeId(null, a.category, a.title, String(a.due));
    const fingerprint = JSON.stringify({ ...assignment, id: undefined });
    let key = base;
    if (native && seen.has(key) && seen.get(key) !== fingerprint) {
      // Two different records claim one platform ID: keep the first only.
      warnings.add("NATIVE_ID_CONFLICT", title, a.title);
      continue;
    }
    for (let n = 2; seen.has(key); n++) {
      if (seen.get(key) === fingerprint) {
        warnings.add("DUPLICATE_MERGED", title, a.title);
        key = "";
        break;
      }
      if (n === 2) warnings.add("ID_COLLISION", title, a.title);
      key = `${base}~${n}`;
    }
    if (!key) continue;
    seen.set(key, fingerprint);
    out.push({ ...assignment, id: key });
    weights[category] = weighted ? named.get(category)! : 1;
  }
  if (!weighted) weights[TOTAL_POINTS] = 1;
  else if (out.length === 0)
    for (const [k, w] of named) if (w > 0) weights[k] = w;
  return { id, title, credits, weights, assignments: out };
}

function toAssignment(
  a: RawAssignment & { title: string; category: string },
  category: string,
  course: string,
  warnings: Warnings,
): Assignment | null {
  const base = { id: "", title: a.title, category, due: a.due };
  const possible = finite(a.possible) && a.possible > 0 ? a.possible : null;
  const earned = finite(a.earned) && a.earned >= 0 ? a.earned : null;
  const due = Number.isSafeInteger(a.due) ? a.due : null;
  switch (a.status) {
    case "bonus":
      if (earned === null) break;
      return { ...base, due, status: "bonus", possible: 0, earned };
    case "graded":
      if (earned === null) break;
      if (possible === null) {
        // Never guess a denominator; extra credit needs explicit evidence.
        warnings.add("UNKNOWN_POSSIBLE", course, a.title);
        return null;
      }
      return { ...base, due, status: "graded", possible, earned };
    case "missing":
    case "pending":
    case "submitted":
      if (possible === null) {
        warnings.add("UNKNOWN_POSSIBLE", course, a.title);
        return null;
      }
      return { ...base, due, status: a.status, possible };
  }
  warnings.add("UNGRADED_SKIPPED", course, a.title);
  return null;
}
