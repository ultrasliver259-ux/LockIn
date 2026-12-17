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
  const [y, mo, day] = [num(d.year)!, num(d.month)!, num(d.day)!];
  const hh = hasTime ? (num(t.hours) ?? 0) : 23;
  const mm = hasTime ? (num(t.minutes) ?? 0) : 59;
  const ms = Date.UTC(y, mo - 1, day, hh, mm);
  const back = new Date(ms);
  // Date.UTC silently rolls over impossible values such as February 30.
  if (
    ![y, mo, day, hh, mm].every(Number.isInteger) ||
    back.getUTCFullYear() !== y ||
    back.getUTCMonth() !== mo - 1 ||
    back.getUTCDate() !== day ||
    back.getUTCHours() !== hh ||
    back.getUTCMinutes() !== mm
  )
    return null;
  return Number.isSafeInteger(ms) ? ms : null;
}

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
    // An explicit maxPoints of 0 marks extra credit. An absent maxPoints is an
    // unknown denominator: normalization skips it with UNKNOWN_POSSIBLE.
    if (possible === 0)
      return { ...base, status: "bonus", earned: grade, possible: 0 };
    return { ...base, status: "graded", earned: grade, possible };
  }
  if (!possible || possible <= 0) return null;
  if (state === "RETURNED") return null; // returned without a grade
  // Turned in and not yet graded: shown, but left out of the grade.
  if (state === "TURNED_IN") return { ...base, status: "submitted", possible };
  const status = due !== null && due < now ? "missing" : "pending";
  return { ...base, status, possible };
}

function identityOf(s: Json): string | null {
  const profile =
    obj(s.student) && obj(s.student.profile) ? s.student.profile : {};
  const name = obj(profile.name) ? str(profile.name.fullName) : null;
  return (
    str(s.userId) ??
    str(profile.id) ??
    str(profile.emailAddress) ??
    name ??
    null
  );
}

/** Tracks submission owners across the whole file. A student's own export
 * holds at most one submission per item and one owner overall. */
class Owners {
  private readonly ids = new Set<string>();
  check(subs: Json[]) {
    if (subs.length > 1) throw new ExportError("MULTIPLE_STUDENTS");
    for (const s of subs) {
      const id = identityOf(s);
      if (id !== null) this.ids.add(id);
    }
    if (this.ids.size > 1) throw new ExportError("MULTIPLE_STUDENTS");
  }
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

function takeoutClass(
  data: Json,
  now: number,
  warnings: Warnings,
  owners: Owners,
): RawCourse {
  const assignments: RawAssignment[] = [];
  for (const post of arr(data.posts)) {
    if (!obj(post) || !obj(post.courseWork)) continue;
    const work = post.courseWork;
    const subs = arr(work.submissions).filter(obj);
    owners.check(subs);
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

function apiBundle(
  data: Json,
  now: number,
  warnings: Warnings,
  owners: Owners,
): RawCourse {
  // A bundle must carry the course and both lists, even when empty. A partial
  // bundle would otherwise replace a saved course with less data.
  if (
    !obj(data.course) ||
    !str(data.course.id) ||
    !Array.isArray(data.courseWork) ||
    !Array.isArray(data.studentSubmissions)
  )
    throw new ExportError("UNSUPPORTED_FORMAT");
  const course = data.course;
  const works = data.courseWork.filter(obj);
  const subs = data.studentSubmissions.filter(obj);
  if (
    works.length !== data.courseWork.length ||
    subs.length !== data.studentSubmissions.length
  )
    throw new ExportError("UNSUPPORTED_FORMAT");
  const workIds = new Set<string>();
  for (const w of works) {
    const id = str(w.id);
    if (!id || workIds.has(id)) throw new ExportError("AMBIGUOUS_RECORDS");
    workIds.add(id);
  }
  const byWork = new Map<string, Json>();
  for (const s of subs) {
    owners.check([s]);
    const id = str(s.courseWorkId);
    if (!id || !workIds.has(id) || byWork.has(id))
      throw new ExportError("AMBIGUOUS_RECORDS");
    byWork.set(id, s);
  }
  const assignments: RawAssignment[] = [];
  for (const work of works) {
    const raw = toRaw(work, byWork.get(str(work.id)!), now);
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

export async function analyzeClassroom(
  text: string,
  opts: ParseOptions,
): Promise<ImportReport> {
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
  const owners = new Owners();
  for (const item of items) {
    opts.signal.throwIfAborted();
    if (!obj(item)) throw new ExportError("UNSUPPORTED_FORMAT");
    if (item.kind === API_BUNDLE_KIND) {
      raws.push(apiBundle(item, now, warnings, owners));
      format ||= "classroom-api";
      const at = parseDate(str(item.retrievedAt), now);
      if (typeof at === "number") exportedAt = Math.max(exportedAt ?? 0, at);
    } else if (Array.isArray(item.posts) && typeof item.name === "string") {
      raws.push(takeoutClass(item, now, warnings, owners));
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
