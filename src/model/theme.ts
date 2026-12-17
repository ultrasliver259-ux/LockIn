export const accents = {
  teal: "#0e6b62",
  copper: "#9a5420",
  blue: "#1d4e89",
  plum: "#6d3a6a",
  olive: "#4f6120",
  brick: "#8e2f2f",
} as const;

export const classPalette = [
  { id: "teal", hex: "#0e6b62" },
  { id: "copper", hex: "#9a5420" },
  { id: "blue", hex: "#1d4e89" },
  { id: "plum", hex: "#6d3a6a" },
  { id: "olive", hex: "#4f6120" },
  { id: "brick", hex: "#8e2f2f" },
  { id: "navy", hex: "#243056" },
  { id: "pine", hex: "#1e4d3a" },
] as const;

export const surfaces = {
  light: {
    bg: "#e6e0d4",
    surface: "#f7f4ee",
    ink: "#1d1a16",
    muted: "#5a5348",
  },
  dark: {
    bg: "#12110f",
    surface: "#1c1a17",
    ink: "#f3efe6",
    muted: "#c9c0b3",
  },
} as const;

export type AccentName = keyof typeof accents | "custom";
export type ThemeChoice = "system" | "light" | "dark";
export type MotionChoice = "system" | "reduce" | "allow";

function channel(hex: string, index: number) {
  const value =
    Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string) {
  const r = channel(hex, 0);
  const g = channel(hex, 1);
  const b = channel(hex, 2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const left = luminance(a);
  const right = luminance(b);
  const [hi, lo] = left > right ? [left, right] : [right, left];
  return (hi + 0.05) / (lo + 0.05);
}

export function inkFor(background: string) {
  const paper = "#f7f4ee";
  const ink = "#1d1a16";
  return contrast(background, paper) >= contrast(background, ink) ? paper : ink;
}

export function classColor(
  courseId: string,
  chosen: Readonly<Record<string, string>>,
) {
  const picked = classPalette.find((item) => item.id === chosen[courseId]);
  if (picked) return picked.hex;
  let hash = 0;
  for (const char of courseId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return classPalette[hash % classPalette.length].hex;
}

export function accentHex(name: AccentName, custom: string) {
  if (name === "custom" && /^#[0-9a-fA-F]{6}$/.test(custom)) return custom;
  if (name === "custom") return accents.teal;
  return accents[name];
}

export function applyAppearance(prefs: {
  theme: ThemeChoice;
  accent: AccentName;
  customAccent: string;
  motion: MotionChoice;
  density: "comfortable" | "compact";
}) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const accent = accentHex(prefs.accent, prefs.customAccent);
  root.dataset.theme = prefs.theme;
  root.dataset.motion = prefs.motion;
  root.dataset.density = prefs.density;
  root.dataset.accent = prefs.accent;
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-ink", inkFor(accent));
  const weak = contrast(accent, inkFor(accent)) < 4.5;
  if (weak) root.dataset.accentWeak = "true";
  else delete root.dataset.accentWeak;
}
