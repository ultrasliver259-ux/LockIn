export function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    dashboard: "M4 10.5 12 4l8 6.5V20H4Z M9 20v-6h6v6",
    assignments: "M8 6h11M8 12h11M8 18h11M4.5 6h.5M4.5 12h.5M4.5 18h.5",
    gradebook: "M5 19V9M12 19V5M19 19v-7",
    calendar: "M5 6h14v14H5Z M5 10h14M8 4v4M16 4v4",
    planner: "M12 7v6l4 2 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18",
    analytics: "M4 19h16 M7 16V9 M12 16V5 M17 16v-4",
    tutor: "M5 6h14v9H8l-3 3Z",
    notices: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2H4.5Z M10 19a2 2 0 0 0 4 0",
    schools: "M4 12h6M14 12h6 M12 8v8",
    providers: "M5 8h14M5 16h14 M8 8v.5M15 16v.5",
    settings:
      "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7 M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21",
    privacy: "M12 3 5 6v6c0 4 3 6.5 7 8 4-1.5 7-4 7-8V6Z",
  };
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
    >
      <path
        d={paths[name] ?? paths.dashboard}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
