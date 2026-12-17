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

const headerKey = (r: string[]) =>
  JSON.stringify(r.map((c) => c.trim().toLowerCase()).filter(Boolean));

/** A row is header-like when at least two whole cells are known header
 * names (gradebook fields or person identifiers) and no cell is numeric.
 * Single words inside data cells never count. */
function isHeaderLike(r: string[]) {
  const named = Object.keys(mapHeader(r)).length + identityCells(r);
  return named >= 2 && !r.some((c) => parseNumber(c) !== null);
}

/** Returns the data rows after the header. A CSV holds one table: a later
 * header that names a person means a roster, and any other new header
 * would be misread with the first column mapping, so both reject the file.
 * An exact repeat of the first header (pasted twice) is dropped. */
function laterRows(rows: string[][], headerAt: number) {
  const first = headerKey(rows[headerAt]);
  const out: string[][] = [];
  for (const r of rows.slice(headerAt + 1)) {
    if (isHeaderLike(r)) {
      assertNotRoster(r, mapHeader(r));
      if (headerKey(r) !== first) throw new ExportError("AMBIGUOUS_RECORDS");
      continue;
    }
    out.push(r);
  }
  return out;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

const GENERIC_HEADINGS =
  /^(?:assignments?|grades?|grade book|gradebook|details?|summary|categories|category summary|in progress grades?|posted grades?|current grades?|scores?|(?:term|quarter|semester|trimester|q|s|t)\s*\d+|progress report|report card|to do|all|course list)$/i;

const CATEGORY_HEADING =
  /^(.*?)\s*[(\[]?\s*(?:weight(?:ed)?|worth)?\s*:?\s*(\d+(?:\.\d+)?)\s*%\s*(?:of (?:the )?grade)?\s*[)\]]?$/i;

export async function analyzeHtml(
  text: string,
  source: string,
  opts: ParseOptions,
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
    cleanText(doc.title.replace(/\s*[|–-].*$/, "")) || "Imported course";
  const ensureCourse = () => {
    if (!course) {
      course = { title: fallbackTitle, weights: {}, assignments: [] };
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
    const [head, ...rows] = block.rows;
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
      for (const r of rows) {
        const a = rowToAssignment(
          r,
          cols,
          { now, warnings, category },
          c.title,
        );
        if (a) c.assignments.push(a);
      }
    }
  }
  const useful = raws.filter((r) => r.assignments.length > 0);
  if (!useful.length) throw new ExportError("NO_COURSES");
  return finish(source, "html", useful, warnings, opts, attendance);
}
