export const screens = [
  "dashboard",
  "assignments",
  "gradebook",
  "calendar",
  "planner",
  "analytics",
  "tutor",
  "notices",
  "schools",
  "providers",
  "settings",
  "privacy",
] as const;

export type Screen = (typeof screens)[number];

export type NavItem = {
  id: Screen;
  label: string;
  group: "Study" | "Help" | "Setup";
  sequence: string;
};

export const navItems: readonly NavItem[] = [
  { id: "dashboard", label: "Overview", group: "Study", sequence: "d" },
  { id: "assignments", label: "Assignments", group: "Study", sequence: "a" },
  { id: "gradebook", label: "Gradebook", group: "Study", sequence: "g" },
  { id: "calendar", label: "Calendar", group: "Study", sequence: "c" },
  { id: "planner", label: "Study planner", group: "Study", sequence: "p" },
  { id: "analytics", label: "Analytics", group: "Study", sequence: "y" },
  { id: "tutor", label: "Tutor", group: "Help", sequence: "t" },
  { id: "notices", label: "Notices", group: "Help", sequence: "n" },
  { id: "schools", label: "Schools", group: "Setup", sequence: "s" },
  { id: "providers", label: "Providers", group: "Setup", sequence: "v" },
  { id: "settings", label: "Settings", group: "Setup", sequence: "," },
  { id: "privacy", label: "Privacy", group: "Setup", sequence: "r" },
];

export function screenHref(id: Screen) {
  return `#/${id}`;
}

export function parseScreen(hash: string): Screen {
  const path = hash.replace(/^#/, "").split("?")[0]?.replace(/^\//, "") ?? "";
  if (path === "" || path === "dashboard") return "dashboard";
  return screens.find((screen) => screen === path) ?? "dashboard";
}

export function screenTitle(id: Screen) {
  return navItems.find((item) => item.id === id)?.label ?? "Overview";
}

export function hashQuery(hash: string) {
  const query = hash.split("?")[1] ?? "";
  return new URLSearchParams(query);
}
