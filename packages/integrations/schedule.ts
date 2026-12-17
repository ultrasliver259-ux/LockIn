// Reads a class schedule that a student copied from the Infinite Campus
// "Student Schedule" report (Ctrl+A, Ctrl+C in the PDF or print view) and
// pasted into LockIn. Offline and read-only. It returns entries only; it
// saves nothing, and the student's own name in the report header is never
// kept.
import { parseDate } from "./fields.ts";
import { cleanText } from "./normalize.ts";
import { checkSize, ExportError } from "./report.ts";

export interface ScheduleTerm {
  name: string;
  /** Local end-of-day timestamps, as for due dates, or null. */
  start: number | null;
  end: number | null;
}

export interface ScheduleEntry {
  term: string | null;
  /** Period as printed, for example "1" or "0", or null if not shown. */
  period: string | null;
  /** Section code such as "90001A-1", or null. */
  section: string | null;
  course: string;
  /** Rotation and day pattern in parentheses, for example "A-Block (1,3,5)". */
  pattern: string | null;
  teacher: string | null;
  room: string | null;
  start: number | null;
  end: number | null;
}

export interface ScheduleReport {
  source: "infinitecampus";
  format: "schedule-text";
  terms: ScheduleTerm[];
  entries: ScheduleEntry[];
}

const TERM =
  /^Term\s+(\S{1,20})\s*\(\s*([\d/]{6,10})\s*-\s*([\d/]{6,10})\s*\)/i;
const PERIOD = /^(\d{1,2})$/;
// Section codes such as 90001A-1: letters and digits with at least one
// digit, a hyphen and a number, optionally with the day pattern after it.
const SECTION =
  /^(?:(\d{1,2})\s+)?((?=[A-Z]*\d)[A-Z0-9]{2,12}-\d{1,3})\s*(?:\((.*)\))?$/;
const TEACHER = /^[\p{L}'’. -]{1,40},\s*[\p{L}'’. -]{1,40}$/u;
const ROOM = /^(?:Rm|Room)\s*:?\s*(.{1,20})$/i;
const DATED = /^(Start|End|Drop)\s*:?\s*([\d/]{6,10})$/i;
const HEADER = /^Student Schedule For\b/i;

const MAX_ENTRIES = 60;

export function parseSchedule(text: string, now = Date.now()): ScheduleReport {
  checkSize(text);
  const lines = text
    .split(/\r?\n/)
    // Column layout can put a period number and the teacher on one line.
    .flatMap((l) => {
      const m = /^\s*(\d{1,2})\s{2,}(\S.*)$/.exec(l);
      return m ? [m[1], m[2]] : [l];
    })
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  // A schedule is for one student. Two report headers mean two students.
  if (lines.filter((l) => HEADER.test(l)).length > 1)
    throw new ExportError("MULTIPLE_STUDENTS");
  const date = (s: string) => parseDate(s, now) ?? null;
  const terms: ScheduleTerm[] = [];
  const entries: ScheduleEntry[] = [];
  let term: string | null = null;
  let current: ScheduleEntry | null = null;
  let pendingPeriod: string | null = null;
  const open = (period: string | null, section: string, pattern?: string) => {
    current = {
      term,
      period,
      section,
      course: "",
      pattern: pattern ? cleanText(pattern, 120) || null : null,
      teacher: null,
      room: null,
      start: null,
      end: null,
    };
    entries.push(current);
    if (entries.length > MAX_ENTRIES) throw new ExportError("TOO_LARGE");
  };
  // Entries are anchored on section-code lines. The period number may come
  // before its section (copied text) or inside its block (column layout).
  for (const line of lines) {
    let m: RegExpExecArray | null;
    if (HEADER.test(line)) {
      // A report header (with the student's name) starts a new page.
      current = null;
      pendingPeriod = null;
    } else if ((m = TERM.exec(line))) {
      term = cleanText(m[1], 20);
      terms.push({ name: term, start: date(m[2]), end: date(m[3]) });
      current = null;
      pendingPeriod = null;
    } else if ((m = SECTION.exec(line))) {
      open(m[1] ?? pendingPeriod, m[2], m[3]);
      pendingPeriod = null;
    } else if ((m = PERIOD.exec(line))) {
      const c = current as ScheduleEntry | null;
      if (c && c.period === null) c.period = m[1];
      else pendingPeriod = m[1];
    } else if (current) {
      const c: ScheduleEntry = current;
      if (!c.course) c.course = cleanText(line, 120);
      else if ((m = ROOM.exec(line))) c.room = cleanText(m[1], 20);
      else if ((m = DATED.exec(line))) {
        if (/start/i.test(m[1])) c.start = date(m[2]);
        else c.end = date(m[2]);
      } else if (!c.teacher && TEACHER.test(line))
        c.teacher = cleanText(line, 80);
    }
  }
  const valid = entries.filter((e) => e.course);
  if (!valid.length) throw new ExportError("NO_COURSES");
  return {
    source: "infinitecampus",
    format: "schedule-text",
    terms,
    entries: valid,
  };
}
