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
import { headingKind } from "./generic.ts";
import { readHtml } from "./html.ts";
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
        const [head, ...rows] = b.rows;
        out.push(`  table (${b.rows.length} rows)`);
        if (head) out.push(...describeTable(head, rows.length));
      }
    }
    if (!doc.blocks.length) out.push("  no headings or tables found");
    out.push(
      `  headings: ${headings}; saved-from host recorded: ${doc.hosts.length > 0}`,
    );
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
  if (files.length !== 1)
    throw new Error(
      "usage: npm run inspect-export -w @lockin/integrations -- <file> [--platform classroom|campus|jupiter]",
    );
  // npm runs workspace scripts in the package folder; resolve the path
  // against the folder the command was typed in.
  const base = process.env.INIT_CWD ?? process.cwd();
  const path = isAbsolute(files[0]) ? files[0] : resolve(base, files[0]);
  if ((await stat(path)).size > MAX_EXPORT_CHARS * 4)
    throw new Error("file is larger than the import limit");
  console.log(await inspectExport(await readFile(path, "utf8"), platform));
  console.log(
    "\nThis summary has no titles, names, scores, dates or URLs. Check it before sharing.",
  );
}

if (import.meta.main ?? process.argv[1]?.endsWith("inspect.ts"))
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
