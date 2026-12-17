import { useEffect, useMemo, useState } from "react";
import { Analytics } from "../screens/analytics.tsx";
import { Assignments } from "../screens/assignments.tsx";
import { Calendar } from "../screens/calendar.tsx";
import { Dashboard } from "../screens/dashboard.tsx";
import { Gradebook } from "../screens/gradebook.tsx";
import { Notices } from "../screens/notices.tsx";
import { Planner } from "../screens/planner.tsx";
import { Privacy } from "../screens/privacy.tsx";
import { Providers } from "../screens/providers.tsx";
import { Schools } from "../screens/schools.tsx";
import { Settings } from "../screens/settings.tsx";
import { Tutor } from "../screens/tutor.tsx";
import {
  navItems,
  parseScreen,
  screenHref,
  screenTitle,
  type Screen,
} from "../model/nav.ts";
import { useSession } from "../session.tsx";
import { CommandPalette, type Command } from "./command-palette.tsx";
import { Dialog } from "./dialog.tsx";
import { Icon } from "./icons.tsx";
import { Kbd } from "./primitives.tsx";

function useNarrow() {
  const query = "(max-width: 860px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setNarrow(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

export function Shell() {
  const session = useSession();
  const narrow = useNarrow();
  const [screen, setScreen] = useState<Screen>(() =>
    parseScreen(location.hash),
  );
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onHash = () => setScreen(parseScreen(location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    document.title = `${screenTitle(screen)} · LockIn`;
    document.getElementById("page-title")?.focus();
  }, [screen]);
  useEffect(() => {
    let armed = false;
    let timer = 0;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const typing = Boolean(
        target?.closest("input, textarea, select, [contenteditable='true']"),
      );
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPalette(true);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        if (narrow) setOpen((value) => !value);
        else session.updatePrefs({ navCollapsed: !session.prefs.navCollapsed });
        return;
      }
      if (
        typing ||
        palette ||
        help ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key === "?") {
        setHelp(true);
        return;
      }
      if (event.key.toLowerCase() === "g" && !armed) {
        armed = true;
        timer = window.setTimeout(() => {
          armed = false;
        }, 800);
        return;
      }
      if (armed) {
        armed = false;
        window.clearTimeout(timer);
        const item = navItems.find(
          (entry) => entry.sequence === event.key.toLowerCase(),
        );
        if (item) {
          event.preventDefault();
          location.hash = screenHref(item.id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help, narrow, palette, session]);
  const commands = useMemo<Command[]>(() => {
    const go = navItems.map((item) => ({
      id: item.id,
      label: item.label,
      detail: item.group,
      kind: "go" as const,
      run: () => {
        location.hash = screenHref(item.id);
      },
    }));
    const items = session.courses.flatMap((course) =>
      course.assignments.map((assignment) => ({
        id: `${course.id}-${assignment.id}`,
        label: assignment.title,
        detail: course.title,
        kind: "item" as const,
        run: () => {
          location.hash = `#/assignments?course=${encodeURIComponent(course.id)}&item=${encodeURIComponent(assignment.id)}`;
        },
      })),
    );
    return [
      ...go,
      {
        id: "theme",
        label: "Switch appearance",
        detail: "Theme",
        kind: "go",
        run: () => {
          const order = ["system", "light", "dark"] as const;
          const next =
            order[(order.indexOf(session.prefs.theme) + 1) % order.length];
          session.updatePrefs({ theme: next });
        },
      },
      ...items,
    ];
  }, [session.courses, session.prefs.theme, session]);
  const groups = ["Study", "Help", "Setup"] as const;
  return (
    <div className="app">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <nav
        className="nav"
        aria-label="Primary"
        data-collapsed={session.prefs.navCollapsed ? "true" : "false"}
        data-open={open ? "true" : "false"}
      >
        <div className="nav-scroll">
          <a className="brand" href="#/dashboard">
            <strong>LockIn</strong>
            <em>desk</em>
          </a>
          {groups.map((group) => (
            <div key={group} className="nav-group">
              <p>{group}</p>
              {navItems
                .filter((item) => item.group === group)
                .map((item) => (
                  <a
                    key={item.id}
                    className="nav-link"
                    href={screenHref(item.id)}
                    aria-current={screen === item.id ? "page" : undefined}
                    aria-label={item.label}
                    onClick={() => setOpen(false)}
                  >
                    <Icon name={item.id} />
                    <span className="label">{item.label}</span>
                  </a>
                ))}
            </div>
          ))}
        </div>
        <div className="nav-foot">
          <span>
            {session.prefs.desk === "sample" ? "Sample desk" : "Saved courses"}
          </span>
          <span>
            {session.shell === "desktop" ? "Desktop app" : "Browser preview"}
          </span>
        </div>
      </nav>
      {narrow && open ? (
        <button
          type="button"
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      ) : null}
      <div className="workspace">
        <header className="topbar">
          <button
            type="button"
            className="icon-button menu-button"
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            <Icon name="assignments" />
          </button>
          <button
            type="button"
            className="button quiet"
            aria-label={
              session.prefs.navCollapsed
                ? "Expand navigation"
                : "Collapse navigation"
            }
            aria-expanded={!session.prefs.navCollapsed}
            onClick={() =>
              session.updatePrefs({ navCollapsed: !session.prefs.navCollapsed })
            }
          >
            {session.prefs.navCollapsed ? "Expand" : "Collapse"}
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() => setPalette(true)}
          >
            Jump <Kbd>Ctrl K</Kbd>
          </button>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="button quiet"
            aria-label={`Switch appearance. Theme: ${session.prefs.theme}`}
            onClick={() => {
              const order = ["system", "light", "dark"] as const;
              const next =
                order[(order.indexOf(session.prefs.theme) + 1) % order.length];
              session.updatePrefs({ theme: next });
            }}
          >
            Theme: {session.prefs.theme}
          </button>
        </header>
        <main id="content" className="content">
          {session.prefs.desk === "sample" ? (
            <div className="banner">
              <strong>Sample desk.</strong> These courses are fictional and are
              not a school record. They are not written to the database.
            </div>
          ) : session.shell === "browser" ? (
            <div className="banner">
              Browser preview. Saves, keys, usage, and tutoring run in the
              desktop app.
            </div>
          ) : null}
          {screen === "dashboard" ? <Dashboard /> : null}
          {screen === "assignments" ? <Assignments /> : null}
          {screen === "gradebook" ? <Gradebook /> : null}
          {screen === "calendar" ? <Calendar /> : null}
          {screen === "planner" ? <Planner /> : null}
          {screen === "analytics" ? <Analytics /> : null}
          {screen === "tutor" ? <Tutor /> : null}
          {screen === "notices" ? <Notices /> : null}
          {screen === "schools" ? <Schools /> : null}
          {screen === "providers" ? <Providers /> : null}
          {screen === "settings" ? <Settings /> : null}
          {screen === "privacy" ? <Privacy /> : null}
        </main>
      </div>
      {palette ? (
        <CommandPalette commands={commands} onClose={() => setPalette(false)} />
      ) : null}
      {help ? (
        <Dialog title="Keyboard shortcuts" onClose={() => setHelp(false)}>
          <ul>
            <li>Ctrl or Command K opens the command palette.</li>
            <li>Ctrl or Command B collapses the navigation.</li>
            <li>
              G, then a letter, jumps to a screen. The letters are listed in
              Settings.
            </li>
            <li>Escape closes this dialog.</li>
          </ul>
        </Dialog>
      ) : null}
    </div>
  );
}
