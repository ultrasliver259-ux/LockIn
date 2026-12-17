import type { Course, ExportParser } from "@lockin/core";
import { analyzeCsv, analyzeHtml } from "./generic.ts";
import {
  analyzeClassroom,
  looksLikeClassroom,
  SOURCE as GCLASSROOM,
} from "./google-classroom.ts";
import { readHtml } from "./html.ts";
import {
  identifyPage,
  isJupiterGradesPage,
  jupiterClassId,
  jupiterCourseTitle,
} from "./pages.ts";
import { ExportError, type ImportReport, type ParseOptions } from "./report.ts";

export interface SchoolAdapter extends ExportParser {
  /** Source prefix of every course ID this adapter emits. */
  readonly source: string;
  readonly platform: string;
  /** Export formats the adapter accepts, in detection order. */
  readonly formats: readonly string[];
  /** Full result: courses, attendance, warnings and timestamps. */
  analyze(text: string, opts: ParseOptions): Promise<ImportReport>;
  /** ExportParser entry point for desktop.importFile: courses only. */
  parse(text: string, signal: AbortSignal): Promise<Course[]>;
}

function looksLikeHtml(text: string) {
  return /^\s*(?:\uFEFF)?\s*(?:<!doctype html|<html|<!--|<head|<body|<table|<div|<meta)/i.test(
    text.slice(0, 2048),
  );
}

function portalAdapter(source: string, platform: string): SchoolAdapter {
  const analyze = async (text: string, opts: ParseOptions) => {
    if (!looksLikeHtml(text)) return analyzeCsv(text, source, opts);
    try {
      const jupiterGrades = source === "jupitered" && isJupiterGradesPage(text);
      const classId = jupiterGrades ? jupiterClassId(text) : null;
      return await analyzeHtml(text, source, opts, {
        courseTitle: jupiterGrades ? jupiterCourseTitle(text) : null,
        courseId: classId && `jc${classId}`,
        jupiterGrades,
      });
    } catch (e) {
      // Say which page to save instead when this one holds no grades.
      const page = identifyPage(text);
      if (e instanceof ExportError && e.reason === "NO_COURSES" && page)
        throw new ExportError("NO_COURSES", page);
      throw e;
    }
  };
  return {
    source,
    platform,
    formats: ["html", "csv"],
    analyze,
    parse: async (text, signal) => (await analyze(text, { signal })).courses,
  };
}

export const infiniteCampus = portalAdapter(
  "infinitecampus",
  "Infinite Campus",
);
export const jupiterEd = portalAdapter("jupitered", "Jupiter Ed");

const classroomAnalyze = async (text: string, opts: ParseOptions) =>
  analyzeClassroom(text, opts);
export const googleClassroom: SchoolAdapter = {
  source: GCLASSROOM,
  platform: "Google Classroom",
  formats: ["takeout-json", "classroom-api", "csv"],
  analyze: classroomAnalyze,
  parse: async (text, signal) =>
    (await classroomAnalyze(text, { signal })).courses,
};

export const adapters: readonly SchoolAdapter[] = [
  googleClassroom,
  infiniteCampus,
  jupiterEd,
];

/**
 * Suggests an adapter from markers in the file. Returns null when unsure.
 * The UI should still let the student confirm the platform.
 */
export function detectAdapter(text: string): SchoolAdapter | null {
  if (looksLikeClassroom(text)) return googleClassroom;
  if (!looksLikeHtml(text)) return null;
  const doc = readHtml(text.slice(0, 512 * 1024));
  const hay = [...doc.hosts, doc.title].join(" ").toLowerCase();
  if (/infinite ?campus|campus (?:student|parent|portal)/.test(hay))
    return infiniteCampus;
  if (
    /jupitered|jupiter ed|jupiter grades/.test(hay) ||
    /^jupiter$/i.test(doc.title)
  )
    return jupiterEd;
  if (/classroom\.google\.com/.test(hay)) return googleClassroom;
  return null;
}
