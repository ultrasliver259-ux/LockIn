import { accents, classPalette } from "../model/theme.ts";
import { navItems } from "../model/nav.ts";
import { useSession } from "../session.tsx";
import { Button, Kbd, PageTitle } from "../ui/primitives.tsx";

export function Settings() {
  const { prefs, updatePrefs, courses } = useSession();
  return (
    <>
      <PageTitle
        title="Settings"
        lede="Appearance and desk choices stay in local preferences. They are not provider credentials."
      />
      <div className="stack">
        {prefs.accent === "custom" &&
        document.documentElement.dataset.accentWeak === "true" ? (
          <p className="banner" role="status">
            This custom accent may be hard to read. The text on accent buttons
            uses the higher-contrast ink.
          </p>
        ) : null}
        <section className="panel stack">
          <h2>Appearance</h2>
          <fieldset>
            <legend>Theme</legend>
            <div className="cluster">
              {(["system", "light", "dark"] as const).map((theme) => (
                <Button
                  key={theme}
                  variant={prefs.theme === theme ? "primary" : "quiet"}
                  aria-pressed={prefs.theme === theme}
                  onClick={() => updatePrefs({ theme })}
                >
                  {theme}
                </Button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Accent</legend>
            <div className="cluster">
              {Object.entries(accents).map(([name, hex]) => (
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
              <label className="cluster">
                Custom accent
                <input
                  aria-label="Custom accent"
                  type="color"
                  value={prefs.customAccent}
                  onChange={(event) =>
                    updatePrefs({
                      accent: "custom",
                      customAccent: event.target.value,
                    })
                  }
                />
              </label>
            </div>
          </fieldset>
          <fieldset>
            <legend>Motion</legend>
            <div className="cluster">
              {(
                [
                  ["system", "Match this computer"],
                  ["reduce", "Reduce motion"],
                  ["allow", "Allow motion"],
                ] as const
              ).map(([motion, label]) => (
                <Button
                  key={motion}
                  variant={prefs.motion === motion ? "primary" : "quiet"}
                  aria-pressed={prefs.motion === motion}
                  onClick={() => updatePrefs({ motion })}
                >
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Density</legend>
            <div className="cluster">
              {(["comfortable", "compact"] as const).map((density) => (
                <Button
                  key={density}
                  variant={prefs.density === density ? "primary" : "quiet"}
                  aria-pressed={prefs.density === density}
                  onClick={() => updatePrefs({ density })}
                >
                  {density}
                </Button>
              ))}
            </div>
          </fieldset>
          <label className="cluster">
            <input
              type="checkbox"
              checked={prefs.navCollapsed}
              onChange={(event) =>
                updatePrefs({ navCollapsed: event.target.checked })
              }
            />
            Start with navigation collapsed
          </label>
        </section>
        <section className="panel stack">
          <h2>Academic target</h2>
          <label className="field">
            Target GPA
            <input
              aria-label="Target GPA"
              type="number"
              min={0}
              max={4}
              step={0.1}
              value={prefs.targetGpa}
              onChange={(event) =>
                updatePrefs({ targetGpa: Number(event.target.value) })
              }
            />
          </label>
          <p className="muted">
            This target is yours. It is not read from a school.
          </p>
        </section>
        <section className="panel stack">
          <h2>Desk</h2>
          <div className="cluster">
            <Button
              variant={prefs.desk === "saved" ? "primary" : "quiet"}
              aria-pressed={prefs.desk === "saved"}
              onClick={() => updatePrefs({ desk: "saved" })}
            >
              Saved courses
            </Button>
            <Button
              variant={prefs.desk === "sample" ? "primary" : "quiet"}
              aria-pressed={prefs.desk === "sample"}
              onClick={() => updatePrefs({ desk: "sample" })}
            >
              Sample desk
            </Button>
          </div>
          <p className="muted">
            The sample desk hides saved courses without deleting them. Switch
            back to Saved courses to see imports.
          </p>
        </section>
        <section className="panel stack">
          <h2>Class colors</h2>
          {courses.length ? (
            courses.map((course) => (
              <div key={course.id} className="spread">
                <span>{course.title}</span>
                <div className="cluster">
                  {classPalette.map((color) => (
                    <button
                      key={color.id}
                      type="button"
                      className="icon-button"
                      aria-label={`${color.id} for ${course.title}`}
                      aria-pressed={prefs.classColors[course.id] === color.id}
                      style={{ background: color.hex }}
                      onClick={() =>
                        updatePrefs((current) => ({
                          ...current,
                          classColors: {
                            ...current.classColors,
                            [course.id]: color.id,
                          },
                        }))
                      }
                    />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <p className="muted">
              Class colors appear when a course is loaded.
            </p>
          )}
        </section>
        <section className="panel stack">
          <h2>Keyboard shortcuts</h2>
          <ul>
            <li>
              <Kbd>Ctrl</Kbd> or <Kbd>⌘</Kbd> + <Kbd>K</Kbd> opens the command
              palette
            </li>
            <li>
              <Kbd>Ctrl</Kbd> or <Kbd>⌘</Kbd> + <Kbd>B</Kbd> collapses
              navigation
            </li>
            <li>
              <Kbd>?</Kbd> shows this list
            </li>
            {navItems.map((item) => (
              <li key={item.id}>
                <Kbd>G</Kbd> then <Kbd>{item.sequence}</Kbd> opens {item.label}
              </li>
            ))}
          </ul>
          <Button onClick={() => updatePrefs({ onboarded: false })}>
            Replay setup
          </Button>
        </section>
      </div>
    </>
  );
}
