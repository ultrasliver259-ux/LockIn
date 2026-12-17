// Parsing of the date, score and status text found in gradebook exports.
// US school platforms render dates month-first; that order is assumed.

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

function local(y: number, m: number, d: number, hh = 23, mm = 59) {
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mm > 59) return null;
  const date = new Date(y, m - 1, d, hh, mm);
  // Reject rollovers such as 2/30.
  if (date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  const t = date.getTime();
  return Number.isSafeInteger(t) ? t : null;
}

function clock(text: string | undefined) {
  if (!text) return { hh: 23, mm: 59 };
  const m = /^(\d{1,2}):(\d{2})\s*([ap])\.?m?\.?$/i.exec(text.trim());
  const h24 = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (m) {
    let hh = +m[1] % 12;
    if (m[3].toLowerCase() === "p") hh += 12;
    return { hh, mm: +m[2] };
  }
  if (h24) return { hh: +h24[1], mm: +h24[2] };
  return null;
}

/** Year for a month/day shown without one: the closest to now. */
function nearestYear(
  m: number,
  d: number,
  now: number,
  time: { hh: number; mm: number },
) {
  const y = new Date(now).getFullYear();
  let best: number | null = null;
  for (const cand of [y - 1, y, y + 1]) {
    const t = local(cand, m, d, time.hh, time.mm);
    if (
      t !== null &&
      (best === null || Math.abs(t - now) < Math.abs(best - now))
    )
      best = t;
  }
  return best;
}

/**
 * Returns Unix ms, null for an empty value, or undefined when the text is
 * present but not a recognized date. Date-only values mean 11:59 PM local time.
 */
export function parseDate(
  raw: unknown,
  now: number,
): number | null | undefined {
  const text = String(raw ?? "")
    .trim()
    .replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, "")
    .replace(/^due:?\s*/i, "");
  if (!text || /^(?:-+|—|n\/a|none|no due date)$/i.test(text)) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const t = Date.parse(text);
    return Number.isSafeInteger(t) ? t : undefined;
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (m) return local(+m[1], +m[2], +m[3]) ?? undefined;
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?:\s+(.+))?$/.exec(text);
  if (m) {
    const time = clock(m[4]);
    if (!time) return undefined;
    if (!m[3]) return nearestYear(+m[1], +m[2], now, time) ?? undefined;
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return local(y, +m[1], +m[2], time.hh, time.mm) ?? undefined;
  }
  m =
    /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?(?:,?\s+(?:at\s+)?(.+))?$/i.exec(
      text,
    );
  if (m) {
    const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    const time = clock(m[4]);
    if (!month || !time) return undefined;
    if (!m[3]) return nearestYear(month, +m[2], now, time) ?? undefined;
    return local(+m[3], month, +m[2], time.hh, time.mm) ?? undefined;
  }
  return undefined;
}

export type Score =
  | { kind: "points"; earned: number; possible: number | null }
  | { kind: "percent"; value: number }
  | { kind: "missing"; possible?: number }
  | { kind: "excused" }
  | { kind: "incomplete"; possible?: number }
  | { kind: "blank"; possible?: number }
  | { kind: "other" };

const NUM = String.raw`(\d+(?:\.\d+)?|\.\d+)`;

export function parseScore(raw: unknown): Score {
  const text = String(raw ?? "")
    .trim()
    .replace(/,/g, "");
  // Marker over points, such as "-/10" or "M/20".
  const over = new RegExp(`^(\\S*?)\\s*/\\s*${NUM}$`).exec(text);
  if (over && !/^\d|^\./.test(over[1])) {
    const left = parseScore(over[1]);
    if (
      left.kind === "blank" ||
      left.kind === "missing" ||
      left.kind === "incomplete"
    )
      return { ...left, possible: +over[2] };
    if (left.kind === "excused") return left;
  }
  if (/^(?:|-+|—|–|\*|n\/?a|ng|not graded|ungraded|pending)$/i.test(text))
    return { kind: "blank" };
  if (/^(?:m|mi|ms|msg|missing|not turned in|z)$/i.test(text))
    return { kind: "missing" };
  if (/^(?:ex|exc|excused|exempt|x)$/i.test(text)) return { kind: "excused" };
  if (/^(?:i|inc|incomplete)$/i.test(text)) return { kind: "incomplete" };
  let m = new RegExp(`^${NUM}\\s*(?:/|out of|of)\\s*${NUM}`, "i").exec(text);
  if (m) return { kind: "points", earned: +m[1], possible: +m[2] };
  m = new RegExp(`^${NUM}\\s*%$`).exec(text);
  if (m) return { kind: "percent", value: +m[1] };
  m = new RegExp(`^${NUM}(?:\\s*(?:pts?|points))?$`, "i").exec(text);
  if (m) return { kind: "points", earned: +m[1], possible: null };
  return { kind: "other" };
}

export function parseNumber(raw: unknown): number | null {
  const m = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(?:%|pts?|points)?\s*$/i.exec(
    String(raw ?? "").replace(/,/g, ""),
  );
  return m ? +m[1] : null;
}

export function truthy(raw: unknown) {
  return /^(?:y|yes|true|1|x|✓|✔)$/i.test(String(raw ?? "").trim());
}

export function isExtraCredit(...texts: unknown[]) {
  return texts.some((t) =>
    /\b(?:extra credit|bonus|ec)\b/i.test(String(t ?? "")),
  );
}
