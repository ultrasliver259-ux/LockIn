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

export function analyzeCsv(
  text: string,
  source: string,
  opts: ParseOptions,
  defaultCourse?: string,
): ImportReport {
  checkSize(text);
  opts.signal.throwIfAborted();
  const rows = parseCsv(text);
  const headerAt = rows.findIndex(
    (r, i) => i < 10 && isAssignmentHeader(mapHeader(r)),
  );
  if (headerAt < 0) throw new ExportError("MISSING_COLUMNS");
  const cols = mapHeader(rows[headerAt]);
  const warnings = new Warnings();
  const raws = tableToCourses(rows.slice(headerAt + 1), cols, {
    course: defaultCourse,
    now: opts.now ?? Date.now(),
    warnings,
  });
  return finish(source, "csv", raws, warnings, opts);
}

const GENERIC_HEADINGS =
  /^(?:assignments?|grades?|grade book|gradebook|details?|summary|categories|category summary|in progress grades?|posted grades?|current grades?|scores?|(?:term|quarter|semester|trimester|q|s|t)\s*\d+|progress report|report card|to do|all|course list)$/i;

const CATEGORY_HEADING =
  /^(.*?)\s*[(\[]?\s*(?:weight(?:ed)?|worth)?\s*:?\s*(\d+(?:\.\d+)?)\s*%\s*(?:of (?:the )?grade)?\s*[)\]]?$/i;

export function analyzeHtml(
  text: string,
  source: string,
  opts: ParseOptions,
): ImportReport {
  checkSize(text);
  opts.signal.throwIfAborted();
  const doc = readHtml(text);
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
        raws.push(...tableToCourses(rows, cols, { now, warnings, category }));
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
