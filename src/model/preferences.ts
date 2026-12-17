import {
  accents,
  type AccentName,
  type MotionChoice,
  type ThemeChoice,
} from "./theme.ts";

export type Preferences = {
  version: 1;
  onboarded: boolean;
  theme: ThemeChoice;
  accent: AccentName;
  customAccent: string;
  motion: MotionChoice;
  density: "comfortable" | "compact";
  navCollapsed: boolean;
  targetGpa: number;
  desk: "saved" | "sample";
  classColors: Record<string, string>;
  estimates: Record<string, number>;
  sessionMinutes: number;
  planBudget: number;
  monthlyReminderUsd: number | null;
  lastImportAt: Record<string, string>;
  rememberGrades: boolean;
  gradeObservations: GradeMemory[];
};

export type GradeMemory = {
  courseId: string;
  courseTitle: string;
  assignmentId: string;
  title: string;
  before: number | null;
  after: number | null;
  at: string;
};

export const preferenceKey = "lockin.preferences.v1";

export const defaultPreferences: Preferences = {
  version: 1,
  onboarded: false,
  theme: "system",
  accent: "teal",
  customAccent: accents.teal,
  motion: "system",
  density: "comfortable",
  navCollapsed: false,
  targetGpa: 3,
  desk: "saved",
  classColors: {},
  estimates: {},
  sessionMinutes: 25,
  planBudget: 120,
  monthlyReminderUsd: null,
  lastImportAt: {},
  rememberGrades: false,
  gradeObservations: [],
};

const accentNames = new Set<string>([...Object.keys(accents), "custom"]);
const classIds = new Set([
  "teal",
  "copper",
  "blue",
  "plum",
  "olive",
  "brick",
  "navy",
  "pine",
]);

function clamp(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function stringMap(
  value: unknown,
  accept: (key: string, item: unknown) => string | null,
) {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return {};
  const next: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key.length > 200) continue;
    const stored = accept(key, item);
    if (stored) next[key] = stored;
  }
  return next;
}

export function normalizePreferences(value: unknown): Preferences {
  const raw =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const theme =
    raw.theme === "light" || raw.theme === "dark" ? raw.theme : "system";
  const accent =
    typeof raw.accent === "string" && accentNames.has(raw.accent)
      ? (raw.accent as AccentName)
      : "teal";
  const motion =
    raw.motion === "reduce" || raw.motion === "allow" ? raw.motion : "system";
  const estimates: Record<string, number> = {};
  if (
    typeof raw.estimates === "object" &&
    raw.estimates !== null &&
    !Array.isArray(raw.estimates)
  ) {
    for (const [key, item] of Object.entries(raw.estimates)) {
      if (key.length > 240) continue;
      if (
        typeof item === "number" &&
        Number.isFinite(item) &&
        item > 0 &&
        item <= 24 * 60
      ) {
        estimates[key] = Math.round(item);
      }
    }
  }
  const lastImportAt = stringMap(raw.lastImportAt, (_key, item) =>
    typeof item === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(item) &&
    item.length < 40
      ? item
      : null,
  );
  const observations: GradeMemory[] = [];
  if (Array.isArray(raw.gradeObservations)) {
    for (const item of raw.gradeObservations.slice(0, 40)) {
      if (typeof item !== "object" || item === null) continue;
      const row = item as Record<string, unknown>;
      if (
        typeof row.courseId !== "string" ||
        typeof row.courseTitle !== "string" ||
        typeof row.assignmentId !== "string" ||
        typeof row.title !== "string" ||
        typeof row.at !== "string"
      ) {
        continue;
      }
      const score = (entry: unknown) =>
        typeof entry === "number" && Number.isFinite(entry) ? entry : null;
      observations.push({
        courseId: row.courseId.slice(0, 120),
        courseTitle: row.courseTitle.slice(0, 160),
        assignmentId: row.assignmentId.slice(0, 120),
        title: row.title.slice(0, 160),
        before: score(row.before),
        after: score(row.after),
        at: row.at.slice(0, 40),
      });
    }
  }
  const monthly =
    typeof raw.monthlyReminderUsd === "number" &&
    Number.isFinite(raw.monthlyReminderUsd) &&
    raw.monthlyReminderUsd >= 0 &&
    raw.monthlyReminderUsd <= 1_000_000
      ? raw.monthlyReminderUsd
      : null;
  return {
    version: 1,
    onboarded: raw.onboarded === true,
    theme,
    accent,
    customAccent:
      typeof raw.customAccent === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(raw.customAccent)
        ? raw.customAccent
        : accents.teal,
    motion,
    density: raw.density === "compact" ? "compact" : "comfortable",
    navCollapsed: raw.navCollapsed === true,
    targetGpa: clamp(raw.targetGpa, 0, 4, 3),
    desk: raw.desk === "sample" ? "sample" : "saved",
    classColors: stringMap(raw.classColors, (_key, item) =>
      typeof item === "string" && classIds.has(item) ? item : null,
    ),
    estimates,
    sessionMinutes: clamp(raw.sessionMinutes, 10, 180, 25),
    planBudget: clamp(raw.planBudget, 15, 12 * 60, 120),
    monthlyReminderUsd: monthly,
    lastImportAt,
    rememberGrades: raw.rememberGrades === true,
    gradeObservations: raw.rememberGrades === true ? observations : [],
  };
}

export function loadPreferences(): Preferences {
  try {
    if (typeof localStorage === "undefined") return defaultPreferences;
    const stored = localStorage.getItem(preferenceKey);
    if (!stored) return defaultPreferences;
    return normalizePreferences(JSON.parse(stored));
  } catch {
    return defaultPreferences;
  }
}

export function savePreferences(prefs: Preferences) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(
    preferenceKey,
    JSON.stringify(normalizePreferences(prefs)),
  );
}
