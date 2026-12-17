// Local inspection of a school export, for debugging a parser without
// sharing the file. It prints structure only: never titles, names, scores,
// dates, URLs or any cell text that is not a known header name.
//
//   npm run inspect-export -w @lockin/integrations -- path/to/export.html
//
// Optional: --platform classroom | campus | jupiter
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import {
  detectAdapter,
  googleClassroom,
  infiniteCampus,
  jupiterEd,
  type SchoolAdapter,
} from "./adapters.ts";
import { parseCsv } from "./csv.ts";
import { headerRow, headingKind } from "./generic.ts";
import { parseDate, parseScore } from "./fields.ts";
import { readHtml } from "./html.ts";
import { identifyPage } from "./pages.ts";
import { ExportError, MAX_EXPORT_CHARS } from "./report.ts";
import { hasIdentity, knownHeader, mapHeader } from "./tabular.ts";

const PLATFORMS: Record<string, SchoolAdapter> = {
  classroom: googleClassroom,
  campus: infiniteCampus,
  jupiter: jupiterEd,
};

function tally(values: string[]) {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return (
    [...counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, n]) => `${k}=${n}`)
      .join(", ") || "none"
  );
}

/** Known header names are printed. Any other cell is shown only as a bare
 * placeholder, with no length, because header cells can hold names. */
function describeHeader(row: string[]) {
  return row
    .map((c) => (c.trim() ? (knownHeader(c) ?? "<other>") : "<blank>"))
    .join(" | ");
}

function describeTable(head: string[], rows: number) {
  const cols = mapHeader(head);
  const fields = Object.keys(cols).sort().join(", ") || "none";
  const identity = hasIdentity(head, cols) ? " IDENTITY" : "";
  return [
    `    header: ${describeHeader(head)}`,
    `    fields: ${fields}${identity}; data rows: ${rows}`,
  ];
}

const NOW = Date.UTC(2026, 0, 1);

/** The kind of value a cell holds. Only the kind is ever printed. */
export function cellType(cell: string): string {
  const c = cell.trim();
  if (!c) return "blank";
  if (/^\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?$/i.test(c)) return "time";
  if (/^[\d.]+\s*\/\s*[\d.]+$/.test(c))
    return /^\d{1,2}\/\d{1,2}$/.test(c) && parseDate(c, NOW)
      ? "date-or-fraction"
      : "fraction";
  if (/^-?[\d.]+\s*%$/.test(c)) return "percent";
  if (/^-?\d+(?:\.\d+)?$/.test(c)) return "number";
  if (/^[A-F][+-]?$/.test(c)) return "letter";
  const score = parseScore(c);
  if (["missing", "excused", "incomplete"].includes(score.kind))
    return "marker";
  if (/^[^\p{L}\p{N}]{1,3}$/u.test(c)) return "symbol";
  const date = parseDate(c, NOW);
  if (date !== undefined && date !== null) return "date";
  return /\s/.test(c) ? "text-words" : "text-word";
}

/** Per-column counts of cell kinds over the first 200 data rows. */
function columnProfile(rows: string[][]) {
  const sample = rows.slice(0, 200);
  const width = Math.max(0, ...sample.map((r) => r.length));
  const out: string[] = [];
  for (let i = 0; i < Math.min(width, 20); i++)
    out.push(
      `      col ${i + 1}: ${tally(sample.map((r) => cellType(r[i] ?? "")))}`,
    );
  if (width > 20) out.push(`      (${width - 20} more columns)`);
  return out;
}

function count(text: string, re: RegExp) {
  return (text.match(re) ?? []).length;
}

/** Page-level counts that show where data lives when it is not in tables. */
function pageProfile(src: string) {
  const noComments = src.replace(/<!--[\s\S]*?(?:-->|$)/g, " ");
  const scripts = [
    ...noComments.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi),
  ];
  const iframes = [...noComments.matchAll(/<i?frame\b([^>]*)>/gi)];
  const srcs = iframes
    .map((m) => /\bsrc\s*=\s*["']?([^"'\s>]*)/i.exec(m[1])?.[1])
    .filter((s): s is string => !!s);
  const local = srcs.filter((s) => !/^[a-z][a-z0-9+.-]*:/i.test(s));
  const custom = new Map<string, number>();
  for (const m of noComments.matchAll(
    /<([a-z][a-z0-9]*-[a-z0-9-]{1,40})\b/gi,
  )) {
    const tag = m[1].toLowerCase();
    custom.set(tag, (custom.get(tag) ?? 0) + 1);
  }
  const text = noComments
    .replace(/<(script|style|template|svg)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ");
  const top = [...custom]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 15)
    .map(([t, n]) => `${t}=${n}`)
    .join(", ");
  return [
    "Page:",
    `  tags: table=${count(noComments, /<table\b/gi)}, div=${count(noComments, /<div\b/gi)}, li=${count(noComments, /<li\b/gi)}, span=${count(noComments, /<span\b/gi)}`,
    `  frames: ${iframes.length} (with a source: ${srcs.length}; local files: ${local.length}); scripts: ${scripts.length} (${Math.round(scripts.reduce((n, m) => n + m[1].length, 0) / 1024)} KiB inline)`,
    `  custom elements: ${top || "none"}`,
    `  text patterns: dates=${count(text, /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b/gi)}, fractions=${count(text, /\b\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\b/g)}, percents=${count(text, /\d(?:\.\d+)?\s*%/g)}, times=${count(text, /\b\d{1,2}:\d{2}\b/g)}, letter grades=${count(text, /(?:^|\s)[A-F][+-]?(?=\s|$)/g)}, "period"=${count(text, /\bperiod\b/gi)}`,
  ];
}

// JSON key names printed by the summary. Other keys are only counted.
const KNOWN_KEYS = new Set([
  "alternateLink",
  "assignedGrade",
  "course",
  "courseId",
  "courseWork",
  "courseWorkId",
  "creationTime",
  "description",
  "dueDate",
  "dueTime",
  "gradeCategory",
  "gradebookSettings",
  "id",
  "kind",
  "maxPoints",
  "name",
  "posts",
  "retrievedAt",
  "section",
  "state",
  "studentSubmissions",
  "submissions",
  "title",
  "updateTime",
  "userId",
  "version",
  "workType",
]);

function keysOf(o: unknown) {
  if (Array.isArray(o)) return `array(${o.length})`;
  if (!o || typeof o !== "object") return typeof o;
  const keys = Object.keys(o);
  const known = keys.filter((k) => KNOWN_KEYS.has(k)).sort();
  const other = keys.length - known.length;
  return [...known, ...(other ? [`+${other} other`] : [])].join(", ") || "none";
}

function jsonShape(text: string) {
  const out: string[] = [];
  try {
    const data: unknown = JSON.parse(text);
    out.push(`  top level: ${keysOf(data)}`);
    if (data && typeof data === "object" && !Array.isArray(data))
      for (const [k, v] of Object.entries(data))
        if (KNOWN_KEYS.has(k) && Array.isArray(v))
          out.push(
            `  ${k}: array(${v.length}); first item keys: ${keysOf(v[0])}`,
          );
  } catch {
    out.push("  not valid JSON");
  }
  return out;
}

/** Builds the structural report for one export's text. */
export async function inspectExport(
  text: string,
  platform?: SchoolAdapter,
): Promise<string> {
  const out: string[] = [];
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  const kind = /^[[{]/.test(trimmed)
    ? "json"
    : /^</.test(trimmed)
      ? "html"
      : "csv/text";
  out.push(`File: ${kind}, ${text.length} characters`);
  const detected = detectAdapter(text);
  out.push(`Detected platform: ${detected?.platform ?? "none"}`);
  const page = kind === "html" ? identifyPage(text) : null;
  if (page)
    out.push(
      `Page kind: ${page.kind}${page.tool ? ` (open tool: ${page.tool})` : ""}`,
      `  advice: ${page.advice}`,
    );
  const adapter = platform ?? detected;

  out.push("Structure:");
  if (kind === "json") out.push(...jsonShape(text));
  else if (kind === "html") {
    const doc = readHtml(text);
    let headings = 0;
    for (const b of doc.blocks) {
      if (b.type === "heading") {
        headings++;
        out.push(`  heading h${b.level}: ${headingKind(b.text)}`);
      } else {
        const at = headerRow(b.rows);
        const head = b.rows[at];
        const rows = b.rows.slice(at + 1);
        out.push(
          `  table (${b.rows.length} rows; header row ${at + 1}${b.caption ? "; has caption" : ""})`,
        );
        if (head) out.push(...describeTable(head, rows.length));
        out.push("    column kinds:", ...columnProfile(rows));
      }
    }
    if (!doc.blocks.length) out.push("  no headings or tables found");
    out.push(
      `  headings: ${headings}; saved-from host recorded: ${doc.hosts.length > 0}`,
    );
    out.push(...pageProfile(text));
  } else {
    try {
      const rows = parseCsv(text);
      const at = rows.findIndex((r) => Object.keys(mapHeader(r)).length >= 2);
      out.push(
        `  rows: ${rows.length}; first header-like row: ${at < 0 ? "none" : at + 1}`,
      );
      if (at >= 0) out.push(...describeTable(rows[at], rows.length - at - 1));
    } catch (e) {
      out.push(
        `  CSV error: ${e instanceof ExportError ? e.reason : "unreadable"}`,
      );
    }
  }

  if (!adapter) {
    out.push("Parse: skipped (no platform detected; pass --platform)");
    return out.join("\n");
  }
  out.push(`Parse with ${adapter.platform}:`);
  try {
    const r = await adapter.analyze(text, {
      signal: new AbortController().signal,
    });
    const items = r.courses.flatMap((c) => c.assignments);
    out.push(`  result: ok (format ${r.format})`);
    out.push(
      `  courses: ${r.courses.length}; weighted: ${r.courses.filter((c) => !("Total points" in c.weights)).length}`,
    );
    out.push(
      `  assignments: ${items.length} (${tally(items.map((a) => a.status))})`,
    );
    out.push(
      `  undated assignments: ${items.filter((a) => a.due === null).length}`,
    );
    out.push(
      `  attendance rows: ${r.attendance.length} (${tally(r.attendance.map((a) => a.status))})`,
    );
    out.push(`  warnings: ${tally(r.warnings.map((w) => w.code))}`);
  } catch (e) {
    out.push(
      `  result: rejected (${e instanceof ExportError ? e.reason : e instanceof Error ? e.name : "unknown error"})`,
    );
    if (e instanceof ExportError && e.reason === "NO_COURSES")
      out.push(
        "  hint: no table has an assignment header (a title column plus score, possible, status or due)",
      );
  }
  return out.join("\n");
}

async function main(args: string[]) {
  let platform: SchoolAdapter | undefined;
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--platform") {
      platform = PLATFORMS[args[++i] ?? ""];
      if (!platform)
        throw new Error("--platform must be classroom, campus or jupiter");
    } else files.push(args[i]);
  }
  if (!files.length)
    throw new Error(
      "usage: npm run inspect-export -w @lockin/integrations -- <file> [more files] [--platform classroom|campus|jupiter]",
    );
  // npm runs workspace scripts in the package folder; resolve each path
  // against the folder the command was typed in.
  const base = process.env.INIT_CWD ?? process.cwd();
  for (const [n, file] of files.entries()) {
    const path = isAbsolute(file) ? file : resolve(base, file);
    // Number files instead of printing names, which can include a name.
    console.log(`=== File ${n + 1} of ${files.length}`);
    if ((await stat(path)).size > MAX_EXPORT_CHARS * 4)
      console.log("too large for import");
    else
      console.log(await inspectExport(await readFile(path, "utf8"), platform));
  }
  console.log(
    "\nThis summary has no titles, names, scores, dates or URLs. Check it before sharing.",
  );
}

if (import.meta.main ?? process.argv[1]?.endsWith("inspect.ts"))
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
