// Shared CSV and saved-HTML importers used by the platform adapters.
import { assertCourses } from "../core/validate.ts";
import { parseCsv } from "./csv.ts";
import { readHtml } from "./html.ts";
import {
  buildCourses,
  cleanText,
  Warnings,
  type RawCourse,
} from "./normalize.ts";
import {
  checkSize,
  ExportError,
  type AttendanceRecord,
  type ImportReport,
  type ParseOptions,
} from "./report.ts";
import {
  attendanceRow,
  isAssignmentHeader,
  isAttendanceHeader,
  isWeightHeader,
  mapHeader,
  assertNotRoster,
  hasIdentity,
  identityCells,
  MAX_ROWS,
  rowToAssignment,
  tableToCourses,
} from "./tabular.ts";
import { parseNumber } from "./fields.ts";

export function finish(
  source: string,
  format: string,
  raws: RawCourse[],
  warnings: Warnings,
  opts: ParseOptions,
  attendance: AttendanceRecord[] = [],
  exportedAt: number | null = null,
): ImportReport {
  opts.signal.throwIfAborted();
  const courses = buildCourses(source, raws, warnings);
  if (!courses.length) throw new ExportError("NO_COURSES");
  assertCourses(courses);
  return {
    source,
    format,
    parsedAt: opts.now ?? Date.now(),
    exportedAt,
    courses,
    attendance,
    warnings: warnings.list,
  };
}

export async function analyzeCsv(
  text: string,
  source: string,
  opts: ParseOptions,
  defaultCourse?: string,
): Promise<ImportReport> {
  checkSize(text);
  opts.signal.throwIfAborted();
  const rows = parseCsv(text);
  const headerAt = rows.findIndex(
    (r, i) => i < 10 && isAssignmentHeader(mapHeader(r)),
  );
  // Check the header and any preamble rows above it, or the first row when
  // no assignment header was found (a "Name,Score" roster, for example).
  for (const r of rows.slice(0, Math.max(headerAt, 0) + 1))
    assertNotRoster(r, mapHeader(r));
  if (headerAt < 0) throw new ExportError("MISSING_COLUMNS");
  if (rows.length - headerAt - 1 > MAX_ROWS) throw new ExportError("TOO_LARGE");
  const cols = mapHeader(rows[headerAt]);
  const data = laterRows(rows, headerAt);
  const warnings = new Warnings();
  const raws = await tableToCourses(data, cols, {
    course: defaultCourse,
    now: opts.now ?? Date.now(),
    warnings,
    signal: opts.signal,
  });
  return finish(source, "csv", raws, warnings, opts);
}

// Trailing blank cells are dropped, but every inner position is kept, so a
// moved or inserted blank column changes the key.
function trimEnd(r: string[]) {
  let n = r.length;
  while (n > 0 && !r[n - 1].trim()) n--;
  return r.slice(0, n);
}
const headerKey = (r: string[]) =>
  JSON.stringify(trimEnd(r).map((c) => c.trim().toLowerCase()));

/** A person-identifying cell next to an assignment or grade header is a
 * roster header, whatever else the row holds. A data row may contain one
 * identity word (an assignment titled "Student"), but its other cells are
 * values, not grade header names. */
function isRosterHeader(r: string[]) {
  const c = mapHeader(r);
  return (
    identityCells(r) > 0 &&
    (c.title !== undefined ||
      c.score !== undefined ||
      c.possible !== undefined ||
      c.percent !== undefined)
  );
}

/** A row is header-like when at least two whole cells, and more than half
 * of its non-blank cells, are known header names. */
function isHeaderLike(r: string[]) {
  const named = Object.keys(mapHeader(r)).length + identityCells(r);
  const filled = r.filter((c) => c.trim()).length;
  return named >= 2 && named * 2 > filled;
}

/** Returns the data rows after the header. A CSV holds exactly one table:
 * - a later roster header rejects the file (MULTIPLE_STUDENTS);
 * - any other new header, or a row wider than the header, would be read
 *   with the wrong column mapping, so it rejects the file
 *   (AMBIGUOUS_RECORDS);
 * - an exact repeat of the first header (pasted twice) is dropped. */
function laterRows(rows: string[][], headerAt: number) {
  const head = rows[headerAt];
  const first = headerKey(head);
  const width = trimEnd(head).length;
  const out: string[][] = [];
  for (const r of rows.slice(headerAt + 1)) {
    if (isRosterHeader(r)) throw new ExportError("MULTIPLE_STUDENTS");
    if (isHeaderLike(r)) {
      if (headerKey(r) !== first) throw new ExportError("AMBIGUOUS_RECORDS");
      continue;
    }
    if (trimEnd(r).length > width) throw new ExportError("AMBIGUOUS_RECORDS");
    out.push(r);
  }
  return out;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

const GENERIC_HEADINGS =
  /^(?:assignments?|grades?|grade book|gradebook|details?|summary|categories|category summary|in progress grades?|posted grades?|current grades?|scores?|(?:term|quarter|semester|trimester|q|s|t)\s*\d+|progress report|report card|to do|all|course list)$/i;

const CATEGORY_HEADING =
  /^(.*?)\s*[(\[]?\s*(?:weight(?:ed)?|worth)?\s*:?\s*(\d+(?:\.\d+)?)\s*%\s*(?:of (?:the )?grade)?\s*[)\]]?$/i;

/** Index of a table's header row. Saved portal tables often open with a
 * title or term row above the real header, so the first few rows are
 * searched. A roster header found there wins, so the caller refuses it. */
export function headerRow(rows: string[][]) {
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const cols = mapHeader(rows[i]);
    if (
      (hasIdentity(rows[i], cols) &&
        (isAssignmentHeader(cols) || cols.score !== undefined)) ||
      isAssignmentHeader(cols) ||
      isWeightHeader(cols) ||
      isAttendanceHeader(cols)
    )
      return i;
  }
  return 0;
}

const GRADE_SHARE = /^(\d{1,3}(?:\.\d+)?)\s*%\s+of\s+(?:the\s+)?grade$/i;

/** Category weights from rows whose first cell names the category and
 * another cell reads "N% of grade". */
export function gradeShares(rows: string[][]): [string, number][] {
  const out: [string, number][] = [];
  for (const r of rows) {
    const name = cleanText(r[0] ?? "", 80);
    const share = r
      .slice(1)
      .map((c) => GRADE_SHARE.exec(c.trim()))
      .find(Boolean);
    if (name && share && +share[1] <= 100 && !/^total$/i.test(name))
      out.push([name, +share[1]]);
  }
  return out;
}

/** How analyzeHtml treats a heading. Exported for the inspect script. */
export function headingKind(text: string) {
  if (/^attendance\b/i.test(text) || GENERIC_HEADINGS.test(text))
    return "ignored";
  const cat = CATEGORY_HEADING.exec(text);
  return cat && cat[1] ? "weighted-category" : "course-or-category";
}

export async function analyzeHtml(
  text: string,
  source: string,
  opts: ParseOptions,
  hints: {
    courseTitle?: string | null;
    /** Platform number for the page's one class (Jupiter class1). */
    courseId?: string | null;
    jupiterGrades?: boolean;
  } = {},
): Promise<ImportReport> {
  checkSize(text);
  opts.signal.throwIfAborted();
  const doc = readHtml(text);
  const totalRows = doc.blocks.reduce(
    (n, b) => n + (b.type === "table" ? b.rows.length : 0),
    0,
  );
  if (totalRows > MAX_ROWS) throw new ExportError("TOO_LARGE");
  await tick();
  const now = opts.now ?? Date.now();
  const warnings = new Warnings();
  const raws: RawCourse[] = [];
  const attendance: AttendanceRecord[] = [];
  let course: RawCourse | null = null;
  let courseLevel = 0;
  let category: string | null = null;
  const fallbackTitle =
    hints.courseTitle ||
    cleanText(doc.title.replace(/\s*[|–-].*$/, "")) ||
    "Imported course";
  const ensureCourse = () => {
    if (!course) {
      course = {
        title: fallbackTitle,
        weights: {},
        assignments: [],
      };
      raws.push(course);
    }
    return course;
  };
  for (const block of doc.blocks) {
    if (block.type === "table") await tick();
    opts.signal.throwIfAborted();
    if (block.type === "heading") {
      if (/^attendance\b/i.test(block.text)) continue;
      if (GENERIC_HEADINGS.test(block.text)) continue;
      const cat = CATEGORY_HEADING.exec(block.text);
      if (cat && cat[1]) {
        category = cat[1].replace(/[\s:–-]+$/, "");
        ensureCourse().weights![category] = +cat[2];
      } else if (course && block.level > courseLevel) {
        category = block.text;
      } else {
        course = { title: block.text, weights: {}, assignments: [] };
        courseLevel = block.level;
        category = null;
        raws.push(course);
      }
      continue;
    }
    const at = headerRow(block.rows);
    const head = block.rows[at];
    const rows = block.rows.slice(at + 1);
    if (!head) continue;
    const cols = mapHeader(head);
    if (hasIdentity(head, cols)) {
      // Person-identifying tables with scores are rosters: refuse the file.
      // Others (a teacher contact table, say) are skipped, never imported.
      if (isAssignmentHeader(cols) || cols.score !== undefined)
        throw new ExportError("MULTIPLE_STUDENTS");
      continue;
    }
    if (isWeightHeader(cols)) {
      const c = ensureCourse();
      for (const r of rows) {
        const w = parseNumber(r[cols.categoryWeight!]);
        const name = (r[cols.category!] ?? "").trim();
        if (name && w !== null && !/^total$/i.test(name)) c.weights![name] = w;
      }
    } else if (isAttendanceHeader(cols)) {
      for (const r of rows) {
        const rec = attendanceRow(r, cols, { now, warnings }, null);
        if (rec) attendance.push(rec);
      }
    } else if (isAssignmentHeader(cols)) {
      if (cols.course !== undefined) {
        raws.push(
          ...(await tableToCourses(rows, cols, {
            now,
            warnings,
            category,
            signal: opts.signal,
          })),
        );
        continue;
      }
      const c = ensureCourse();
      // Only a Jupiter Grades page has a Worth column with a known meaning.
      const wi = hints.jupiterGrades
        ? head.findIndex((h) => /^worth$/i.test(h.trim()))
        : -1;
      // The next cell belongs to Worth only if the header cell spans it.
      const worth =
        wi >= 0
          ? { col: wi, spansNext: (block.spans[at]?.[wi] ?? 1) >= 2 }
          : undefined;
      rows.forEach((r, i) => {
        const a = rowToAssignment(
          r,
          cols,
          { now, warnings, category, worth },
          c.title,
        );
        if (!a) return;
        // Jupiter's goassign(N) number keeps an assignment's ID stable when
        // its title or due date changes.
        const ref = hints.jupiterGrades ? block.refs[at + 1 + i] : null;
        if (ref && !a.nativeId) a.nativeId = `ja${ref}`;
        c.assignments.push(a);
      });
    } else {
      // A category summary without a header: "Quizzes | B | 85% | … |
      // 20.0% of grade". Rows without such a cell (a term total) are skipped.
      const shares = gradeShares(block.rows);
      if (shares.length) {
        const c = ensureCourse();
        for (const [name, w] of shares) c.weights![name] = w;
      }
    }
  }
  const useful = raws.filter((r) => r.assignments.length > 0);
  // The page's class number names one class. It is used only when the page
  // yields exactly one course, whether titled by a heading or not, so it
  // can never merge two different courses.
  if (hints.courseId && useful.length === 1)
    useful[0].nativeId = hints.courseId;
  if (!useful.length) throw new ExportError("NO_COURSES");
  return finish(source, "html", useful, warnings, opts, attendance);
}
