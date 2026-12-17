// Maps gradebook-style tables (CSV rows or saved HTML tables) to raw records.
import {
  isExtraCredit,
  parseDate,
  parseNumber,
  parseScore,
  truthy,
} from "./fields.ts";
import {
  cleanText,
  type RawAssignment,
  type RawCourse,
  type Warnings,
} from "./normalize.ts";
import { ExportError, type AttendanceRecord } from "./report.ts";

export type Field =
  | "course"
  | "courseId"
  | "section"
  | "credits"
  | "category"
  | "categoryWeight"
  | "title"
  | "assignmentId"
  | "due"
  | "score"
  | "possible"
  | "percent"
  | "status"
  | "missing"
  | "excused"
  | "extraCredit"
  | "date"
  | "attendance";

// Earlier aliases win when two headers could map to the same field.
const ALIASES: Record<Field, string[]> = {
  course: [
    "course",
    "course name",
    "class",
    "class name",
    "subject",
    "section name",
  ],
  courseId: [
    "course id",
    "class id",
    "section id",
    "course code",
    "course number",
  ],
  section: ["section", "period", "hour", "block"],
  credits: ["credits", "credit", "credit hours"],
  category: [
    "category",
    "grading category",
    "assignment type",
    "type",
    "group",
  ],
  categoryWeight: [
    "category weight",
    "weight",
    "weight percent",
    "category percent",
  ],
  title: ["assignment", "assignment name", "assignment title", "title", "task"],
  assignmentId: ["assignment id", "item id"],
  due: ["due", "due date", "date due", "due on"],
  score: [
    "score",
    "points earned",
    "earned",
    "earned points",
    "points",
    "mark",
    "result",
  ],
  possible: [
    "possible",
    "points possible",
    "out of",
    "max",
    "max points",
    "max score",
    "total points",
    "total",
  ],
  percent: ["percent", "percentage", "pct"],
  status: ["status", "flag", "flags", "comments flags"],
  missing: ["missing"],
  excused: ["excused", "exempt"],
  extraCredit: ["extra credit", "bonus"],
  date: ["date", "attendance date", "day"],
  attendance: [
    "attendance",
    "attendance code",
    "code",
    "description",
    "absence",
    "attendance status",
  ],
};

function key(h: string) {
  return h
    .toLowerCase()
    .replace(/[%#*:()]/g, (c) => (c === "%" ? " percent " : " "))
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type Columns = Partial<Record<Field, number>>;

// Headers that identify a person. A student's own export never needs them,
// so a table carrying one is treated as a roster with other students' data.
const IDENTITY =
  /^(?:student|students|student name|learner|pupil|first name|last name|full name|given name|family name|surname|email|e mail|email address|student id|student number|student email|user|username|user name|user id|login|sis id|state id)$/;

/** True for headers that identify a person. A bare "Name" column counts as
 * identity when the table also has an assignment or score column, because
 * "Name" alone cannot tell an assignment list from a class roster. */
export function hasIdentity(row: string[], cols: Columns) {
  const keys = row.map(key);
  return (
    keys.some((k) => IDENTITY.test(k)) ||
    (keys.includes("name") &&
      (cols.title !== undefined || cols.score !== undefined))
  );
}

/** Number of cells that are person-identifying header names. */
export function identityCells(row: string[]) {
  return row.filter((c) => IDENTITY.test(key(c)) || key(c) === "name").length;
}

/** The normalized header label when a cell is a known gradebook or identity
 * header name, otherwise null. Used by the inspect script, which must never
 * print unknown cell text because it may be student data. */
export function knownHeader(cell: string): string | null {
  const k = key(cell);
  if (IDENTITY.test(k) || k === "name") return k;
  for (const aliases of Object.values(ALIASES))
    if (aliases.includes(k)) return k;
  return null;
}

export function assertNotRoster(row: string[], cols: Columns) {
  if (hasIdentity(row, cols)) throw new ExportError("MULTIPLE_STUDENTS");
}

export function mapHeader(row: string[]): Columns {
  const cols: Columns = {};
  const keys = row.map(key);
  for (const field of Object.keys(ALIASES) as Field[]) {
    for (const alias of ALIASES[field]) {
      const i = keys.indexOf(alias);
      if (i >= 0 && !Object.values(cols).includes(i)) {
        cols[field] = i;
        break;
      }
    }
  }
  return cols;
}

export function isAssignmentHeader(c: Columns) {
  return (
    c.title !== undefined &&
    (c.score !== undefined ||
      c.possible !== undefined ||
      c.status !== undefined ||
      c.missing !== undefined ||
      c.due !== undefined)
  );
}

export function isWeightHeader(c: Columns) {
  return (
    c.category !== undefined &&
    c.categoryWeight !== undefined &&
    c.title === undefined
  );
}

export function isAttendanceHeader(c: Columns) {
  return (
    c.date !== undefined &&
    c.attendance !== undefined &&
    c.title === undefined &&
    c.score === undefined
  );
}

export interface Context {
  course?: string;
  category?: string | null;
  now: number;
  warnings: Warnings;
  /** Jupiter Grades pages only: the Worth column, the points an assignment
   * counts for ("8 / 10" worth "× 20" is 16 of 20). Set by the caller from
   * the page layout, never from a header name alone. */
  worth?: { col: number; spansNext: boolean };
}

const cell = (row: string[], i: number | undefined) =>
  i === undefined ? "" : (row[i] ?? "").trim();

// Status labels that state the student handed the work in. Only a whole
// label counts ("Submitted", "Turned in late"), so instructions such as
// "To be submitted" or "Must be turned in" stay pending.
const TURNED_IN_LABEL =
  /^(?:late\s+)?(?:turned in|handed in|submitted)(?:\s+(?:late|on time))?$/;

function saysTurnedIn(status: string) {
  return status
    .toLowerCase()
    .split(/[,;/|]/)
    .map((s) =>
      s
        .replace(/[^a-z ]+/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .some((s) => TURNED_IN_LABEL.test(s));
}

const WORTH = /^(?:[×x*]\s*)?(\d{1,5}(?:\.\d+)?)$/i;

/** A Worth value such as "× 20" or "20". Jupiter's Worth header spans two
 * columns, with the × sign and the number in separate cells; the next cell
 * is read only then, and only after a lone sign. A blank cell is no value. */
function worthOf(row: string[], w: Context["worth"]): number | null {
  if (!w) return null;
  const here = cell(row, w.col);
  const text =
    w.spansNext && /^[×x*]$/i.test(here) ? cell(row, w.col + 1) : here;
  const m = WORTH.exec(text);
  return m && +m[1] > 0 ? +m[1] : null;
}

export function rowToAssignment(
  row: string[],
  c: Columns,
  ctx: Context,
  courseTitle: string,
): RawAssignment | null {
  const title = cell(row, c.title);
  if (!title) return null;
  const category = cell(row, c.category) || ctx.category || null;
  const statusText = cell(row, c.status);
  const dueText = cell(row, c.due);
  let due = parseDate(dueText, ctx.now);
  if (due === undefined) {
    ctx.warnings.add("UNKNOWN_DATE", courseTitle, title);
    due = null;
  }
  const score = parseScore(cell(row, c.score));
  let possible = parseNumber(cell(row, c.possible));
  const flagMissing =
    truthy(cell(row, c.missing)) || /\bmissing\b/i.test(statusText);
  const flagExcused =
    truthy(cell(row, c.excused)) || /\b(?:excused|exempt)\b/i.test(statusText);
  const flagExtra =
    truthy(cell(row, c.extraCredit)) ||
    isExtraCredit(statusText, cell(row, c.category));
  const base = {
    nativeId: cell(row, c.assignmentId) || null,
    title,
    category,
    due,
  };
  if (flagExcused || score.kind === "excused")
    return { ...base, status: "excused" };
  let earned: number | null = null;
  if (
    "possible" in score &&
    score.kind !== "points" &&
    score.possible !== undefined
  )
    possible = score.possible;
  if (score.kind === "points") {
    earned = score.earned;
    possible = score.possible ?? possible;
  } else if (score.kind === "percent") {
    if (possible === null) {
      possible = 100;
      ctx.warnings.add("PERCENT_SCORE", courseTitle, title);
    }
    earned = Math.round(score.value * possible) / 100;
  } else if (score.kind === "other") {
    ctx.warnings.add("NON_NUMERIC_SCORE", courseTitle, title);
  }
  // Rescale to the points the assignment is worth.
  const worth = worthOf(row, ctx.worth);
  if (worth !== null) {
    if (possible !== null && possible > 0) {
      if (earned !== null)
        earned = Math.round((earned / possible) * worth * 100) / 100;
      possible = worth;
    } else if (possible === null && earned === null) possible = worth;
  }
  // Extra credit needs explicit evidence: a flag, an extra-credit category or
  // status, an extra-credit title, or points scored against an explicit 0.
  const titleExtra = isExtraCredit(title) && !(possible && possible > 0);
  const zeroDenominator = possible === 0 && earned !== null && earned > 0;
  if (flagExtra || titleExtra || zeroDenominator)
    return { ...base, status: "bonus", earned, possible: 0 };
  if (flagMissing || score.kind === "missing")
    return { ...base, status: "missing", possible };
  if (earned !== null) return { ...base, status: "graded", earned, possible };
  if (score.kind !== "other" && saysTurnedIn(statusText))
    return { ...base, status: "submitted", possible };
  return { ...base, status: "pending", possible };
}

export function attendanceRow(
  row: string[],
  c: Columns,
  ctx: Context,
  courseId: string | null,
): AttendanceRecord | null {
  // Labels are stored, so strip control and invisible characters first.
  const label = cleanText(cell(row, c.attendance), 80);
  if (!label) return null;
  const date = parseDate(cell(row, c.date), ctx.now) ?? null;
  const l = label.toLowerCase();
  const status: AttendanceRecord["status"] = /tard|late/.test(l)
    ? "tardy"
    : /absen|^a\b|^abs\b|unexcused/.test(l)
      ? "absent"
      : /present|^p$/.test(l)
        ? "present"
        : /excus|exempt/.test(l)
          ? "excused"
          : "other";
  const excused = /unexcused/.test(l) ? false : /excus/.test(l) ? true : null;
  return { courseId, date, status, excused, label };
}

export const MAX_ROWS = 20000;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Converts a header row plus data rows into raw courses grouped by course.
 * A course is created only when one of its rows yields an assignment. */
export async function tableToCourses(
  rows: string[][],
  c: Columns,
  ctx: Context & { signal: AbortSignal },
): Promise<RawCourse[]> {
  if (rows.length > MAX_ROWS) throw new ExportError("TOO_LARGE");
  const byCourse = new Map<string, RawCourse>();
  const weights = new Map<string, Record<string, number>>();
  for (let n = 0; n < rows.length; n++) {
    if (n % 1000 === 999) {
      await tick();
      ctx.signal.throwIfAborted();
    }
    const row = rows[n];
    const title = cell(row, c.course) || ctx.course || "Imported course";
    const section = cell(row, c.section);
    const nativeId = cell(row, c.courseId) || null;
    const k = JSON.stringify([nativeId, title, section]);
    const cat = cell(row, c.category);
    const w = parseNumber(cell(row, c.categoryWeight));
    if (cat && w !== null) {
      const ws = weights.get(k) ?? {};
      ws[cat] = w;
      weights.set(k, ws);
    }
    const a = rowToAssignment(row, c, ctx, title);
    if (!a) continue;
    let course = byCourse.get(k);
    if (!course) {
      course = {
        nativeId,
        title,
        section,
        credits: null,
        weights: {},
        assignments: [],
      };
      byCourse.set(k, course);
    }
    const credits = parseNumber(cell(row, c.credits));
    if (credits !== null && credits > 0) course.credits = credits;
    course.assignments.push(a);
  }
  for (const [k, course] of byCourse) course.weights = weights.get(k) ?? {};
  return [...byCourse.values()];
}
