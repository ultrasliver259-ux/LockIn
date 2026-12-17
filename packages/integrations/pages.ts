// Recognizes saved portal pages that hold no importable grades, so the app
// can tell the student which page to save instead. Only fixed page names
// are returned; no text from the page is.

import { decodeEntities } from "./html.ts";
import { cleanText } from "./normalize.ts";

export type PageKind =
  /** Infinite Campus navigation frame. The content was in an inner frame. */
  | "campus-frame"
  /** Jupiter Ed To Do page: due dates and flags, no point values. */
  | "jupiter-todo";

export interface PageInfo {
  kind: PageKind;
  /** The portal tool that was open, from a fixed list, or null. */
  tool: string | null;
  /** What the student should save instead. Plain text, no page content. */
  advice: string;
}

const CAMPUS_TOOLS = [
  "Home",
  "Today",
  "Calendar",
  "Assignments",
  "Grades",
  "Grade Book Updates",
  "Attendance",
  "Schedule",
  "Fees",
  "Documents",
  "Message Center",
];

const ADVICE: Record<PageKind, string> = {
  "campus-frame":
    'This file is the Infinite Campus page frame; the grades were inside an inner frame. Open Grades in Campus, then save the page as "Webpage, complete" and choose the .html file inside the folder whose name ends in _files.',
  "jupiter-todo":
    "This is the Jupiter To Do page. It lists due dates and missing work but no point values, so it cannot be imported as grades. Open a class, choose Grades, and save that page.",
};

/** A class Grades page saved from Jupiter Ed. */
export function isJupiterGradesPage(text: string): boolean {
  const head = text.slice(0, 2 * 1024 * 1024);
  return (
    /<input\b[^>]*name="from"[^>]*value="grades"/i.test(head) &&
    /jupitered|<title>\s*jupiter\b/i.test(head)
  );
}

/** Jupiter's number for the class on a saved Grades page (the class1
 * form field). It stays the same when the class is renamed. */
export function jupiterClassId(text: string): string | null {
  if (!isJupiterGradesPage(text)) return null;
  const head = text.slice(0, 2 * 1024 * 1024);
  const m = /<input\b[^>]*\bname="class1"[^>]*\bvalue="(\d{1,12})"/i.exec(head);
  return m && m[1] !== "0" ? m[1] : null;
}

/** The class name on a saved Jupiter Grades page. It sits in the class
 * header box, not in a heading. The student's name is in other boxes
 * (top tab, print-only cell) and is never read. */
export function jupiterCourseTitle(text: string): string | null {
  if (!isJupiterGradesPage(text)) return null;
  const head = text.slice(0, 2 * 1024 * 1024);
  const m =
    /<td\b[^>]*\bclass="wide"[^>]*>\s*<div class="big">([^<]{1,200})<\/div>/i.exec(
      head,
    );
  return m ? cleanText(decodeEntities(m[1]), 120) || null : null;
}

export function identifyPage(text: string): PageInfo | null {
  const head = text.slice(0, 2 * 1024 * 1024);
  if (
    /<ic-nav-wrapper-app\b/i.test(head) &&
    /<iframe\b[^>]*\b(?:id="main-workspace"|data-cy="workspace-frame")/i.test(
      head,
    )
  ) {
    const active = /class="tool tool--active"[^>]*>\s*([^<]{1,40}?)\s*</i.exec(
      head,
    );
    const tool = active && CAMPUS_TOOLS.includes(active[1]) ? active[1] : null;
    return { kind: "campus-frame", tool, advice: ADVICE["campus-frame"] };
  }
  if (
    /<input\b[^>]*name="from"[^>]*value="todo"/i.test(head) &&
    /jupitered|<title>\s*jupiter\b/i.test(head)
  )
    return {
      kind: "jupiter-todo",
      tool: "To Do",
      advice: ADVICE["jupiter-todo"],
    };
  return null;
}
