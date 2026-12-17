import { accents } from "../model/theme.ts";
import { useSession } from "../session.tsx";
import { Button } from "../ui/primitives.tsx";

export function Onboarding() {
  const { shell, prefs, updatePrefs } = useSession();
  function choose(desk: "sample" | "saved") {
    updatePrefs({ onboarded: true, desk });
  }
  return (
    <main className="sheet stack" id="content">
      <p className="kicker">LockIn</p>
      <h1>Set up this desk</h1>
      <p>
        {shell === "desktop"
          ? "You are in the desktop app. Courses and keys stay on this device."
          : "This is the browser preview. Course saves, provider keys, and tutoring run in the desktop app."}
      </p>
      <ul>
        <li>
          The sample desk is fictional and is not written to the database.
        </li>
        <li>
          School sync is not running. You can preview a normalized JSON file you
          are allowed to import.
        </li>
        <li>
          Tutoring sends only text you approve. Active and uncertain assessments
          stay blocked.
        </li>
        <li>
          API keys, when you save them in the desktop app, go to the operating
          system credential store.
        </li>
      </ul>
      <div className="cluster">
        <span className="kicker">Appearance</span>
        <Button
          aria-label={`Switch appearance. Theme: ${prefs.theme}`}
          onClick={() => {
            const order = ["system", "light", "dark"] as const;
            const next = order[(order.indexOf(prefs.theme) + 1) % order.length];
            updatePrefs({ theme: next });
          }}
        >
          Theme: {prefs.theme}
        </Button>
        {Object.entries(accents)
          .slice(0, 4)
          .map(([name, hex]) => (
            <button
              key={name}
              type="button"
              className="icon-button"
              aria-label={`${name} accent`}
              aria-pressed={prefs.accent === name}
              style={{ background: hex }}
              onClick={() =>
                updatePrefs({ accent: name as keyof typeof accents })
              }
            />
          ))}
      </div>
      <div className="choice">
        <Button variant="primary" onClick={() => choose("sample")}>
          Use the sample desk
        </Button>
        <Button onClick={() => choose("saved")}>
          Start with an empty desk
        </Button>
      </div>
      <p className="muted">
        Press Ctrl+K or Command+K later to jump between screens.
      </p>
    </main>
  );
}
