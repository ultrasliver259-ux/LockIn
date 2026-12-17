// Google Classroom importers.
//
// 1. Google Takeout class JSON ("Classroom/Classes/<class>.json"). Google
//    documents what Takeout includes but not its schema. Field names follow
//    the community-observed layout (name, section, posts[].courseWork) and the
//    Classroom API names for grades. Unverified against a current real export.
// 2. Classroom API bundle: raw responses from the documented Classroom REST
//    API (courses.get, courseWork.list, studentSubmissions.list with
//    userId=me). This is the seam a future authorized sync command would use.
import { analyzeCsv, finish } from "./generic.ts";
import { Warnings, type RawAssignment, type RawCourse } from "./normalize.ts";
import { parseDate } from "./fields.ts";
import {
  checkSize,
  ExportError,
  type ImportReport,
  type ParseOptions,
} from "./report.ts";

export const SOURCE = "gclassroom";
export const API_BUNDLE_KIND = "lockin.gclassroom-api.v1";

type Json = Record<string, unknown>;
const obj = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown) => (typeof v === "string" ? v : null);

function dueOf(work: Json, now: number): number | null {
  const iso = str(work.dueTime) ?? str(work.due);
  if (iso) return parseDate(iso, now) ?? null;
  const d = work.dueDate;
  if (
    !obj(d) ||
    num(d.year) === null ||
    num(d.month) === null ||
    num(d.day) === null
  )
    return null;
  const t = obj(work.dueTime) ? work.dueTime : {};
  // The API documents dueDate and dueTime in UTC. Date-only means 11:59 PM UTC.
  const hasTime = obj(work.dueTime);
  const ms = Date.UTC(
    num(d.year)!,
    num(d.month)! - 1,
    num(d.day)!,
    hasTime ? (num(t.hours) ?? 0) : 23,
    hasTime ? (num(t.minutes) ?? 0) : 59,
  );
  return Number.isSafeInteger(ms) ? ms : null;
}

const SUBMITTED = new Set(["TURNED_IN", "RETURNED"]);

function toRaw(
  work: Json,
  submission: Json | undefined,
  now: number,
): RawAssignment | null {
  if (str(work.state) && work.state !== "PUBLISHED") return null;
  const possible = num(work.maxPoints);
  const cat = obj(work.gradeCategory) ? str(work.gradeCategory.name) : null;
  const due = dueOf(work, now);
  const base = {
    nativeId: str(work.id),
    title: str(work.title) ?? "",
    category: cat,
    due,
  };
  const grade = submission ? num(submission.assignedGrade) : null;
  const state = submission ? str(submission.state) : null;
  if (grade !== null) {
    return possible && possible > 0
      ? { ...base, status: "graded", earned: grade, possible }
      : { ...base, status: "bonus", earned: grade, possible: 0 };
  }
  if (!possible || possible <= 0) return null;
  if (state === "RETURNED") return null; // returned without a grade
  if (state && SUBMITTED.has(state))
    return { ...base, status: "pending", possible };
  const status = due !== null && due < now ? "missing" : "pending";
  return { ...base, status, possible };
}

function oneStudent(subs: Json[]) {
  const users = new Set(
    subs.map((s) => str(s.userId) ?? JSON.stringify(s.student ?? null)),
  );
  if (subs.length > 1 && users.size > 1)
    throw new ExportError("MULTIPLE_STUDENTS");
}

function weightsOf(settings: unknown): Record<string, number> | null {
  if (!obj(settings) || settings.calculationType !== "WEIGHTED_CATEGORIES")
    return null;
  const out: Record<string, number> = {};
  for (const c of arr(settings.gradeCategories)) {
    if (!obj(c)) continue;
    const name = str(c.name);
    const w = num(c.weight);
    // Weight is a percentage multiplied by 10,000.
    if (name && w !== null) out[name] = w / 10000;
  }
  return out;
}

function takeoutClass(data: Json, now: number, warnings: Warnings): RawCourse {
  const assignments: RawAssignment[] = [];
  for (const post of arr(data.posts)) {
    if (!obj(post) || !obj(post.courseWork)) continue;
    const work = post.courseWork;
    const subs = arr(work.submissions).filter(obj);
    oneStudent(subs);
    const raw = toRaw(work, subs[0], now);
    if (raw) assignments.push(raw);
    else
      warnings.add(
        "UNGRADED_SKIPPED",
        str(data.name) ?? undefined,
        str(work.title) ?? undefined,
      );
  }
  return {
    nativeId: str(data.id),
    title: str(data.name) ?? "",
    section: str(data.section),
    weights: weightsOf(data.gradebookSettings),
    assignments,
  };
}

function apiBundle(data: Json, now: number, warnings: Warnings): RawCourse {
  const course = obj(data.course) ? data.course : {};
  const subs = arr(data.studentSubmissions).filter(obj);
  oneStudent(subs);
  const byWork = new Map(subs.map((s) => [str(s.courseWorkId), s]));
  const assignments: RawAssignment[] = [];
  for (const work of arr(data.courseWork)) {
    if (!obj(work)) continue;
    const raw = toRaw(work, byWork.get(str(work.id)), now);
    if (raw) assignments.push(raw);
    else
      warnings.add(
        "UNGRADED_SKIPPED",
        str(course.name) ?? undefined,
        str(work.title) ?? undefined,
      );
  }
  return {
    nativeId: str(course.id),
    title: str(course.name) ?? "",
    section: str(course.section),
    weights: weightsOf(course.gradebookSettings),
    assignments,
  };
}

export function analyzeClassroom(
  text: string,
  opts: ParseOptions,
): ImportReport {
  checkSize(text);
  opts.signal.throwIfAborted();
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("["))
    return analyzeCsv(text, SOURCE, opts);
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    throw new ExportError("MALFORMED_JSON");
  }
  const now = opts.now ?? Date.now();
  const warnings = new Warnings();
  const items = Array.isArray(data) ? data : [data];
  const raws: RawCourse[] = [];
  let format = "";
  let exportedAt: number | null = null;
  for (const item of items) {
    opts.signal.throwIfAborted();
    if (!obj(item)) throw new ExportError("UNSUPPORTED_FORMAT");
    if (item.kind === API_BUNDLE_KIND) {
      raws.push(apiBundle(item, now, warnings));
      format ||= "classroom-api";
      const at = parseDate(str(item.retrievedAt), now);
      if (typeof at === "number") exportedAt = Math.max(exportedAt ?? 0, at);
    } else if (Array.isArray(item.posts) && typeof item.name === "string") {
      raws.push(takeoutClass(item, now, warnings));
      format ||= "takeout-json";
    } else throw new ExportError("UNSUPPORTED_FORMAT");
  }
  return finish(SOURCE, format, raws, warnings, opts, [], exportedAt);
}

export function looksLikeClassroom(text: string) {
  const head = text.slice(0, 4096);
  return (
    head.includes(API_BUNDLE_KIND) ||
    (/"posts"\s*:/.test(head) && /"courseWork"\s*:/.test(text.slice(0, 65536)))
  );
}
