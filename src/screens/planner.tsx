import { formatDuration, planBlocks } from "../model/academic.ts";
import { useSession } from "../session.tsx";
import { Button, EmptyState, PageTitle } from "../ui/primitives.tsx";

export function Planner() {
  const { courses, prefs, updatePrefs } = useSession();
  const blocks = (() => {
    try {
      return planBlocks(
        courses,
        prefs.estimates,
        prefs.sessionMinutes,
        prefs.planBudget,
      );
    } catch {
      return [];
    }
  })();
  const total = blocks.reduce((sum, block) => sum + block.minutes, 0);
  return (
    <>
      <PageTitle
        title="Study planner"
        lede="Blocks come from the priority queue and your local time estimates. Nothing is sent to a provider."
      />
      {!courses.length ? (
        <EmptyState
          title="Nothing to plan"
          detail="The planner needs open assignments before it can fill a study block."
        />
      ) : (
        <div className="stack">
          <div className="cluster">
            <span className="kicker">Session length</span>
            {[25, 45, 90].map((minutes) => (
              <Button
                key={minutes}
                variant={prefs.sessionMinutes === minutes ? "primary" : "quiet"}
                aria-pressed={prefs.sessionMinutes === minutes}
                onClick={() => updatePrefs({ sessionMinutes: minutes })}
              >
                {minutes} min
              </Button>
            ))}
            <label className="field">
              Budget today, in minutes
              <input
                aria-label="Budget today, in minutes"
                type="number"
                min={15}
                max={720}
                value={prefs.planBudget}
                onChange={(event) =>
                  updatePrefs({ planBudget: Number(event.target.value) })
                }
              />
            </label>
          </div>
          <section className="panel">
            <h2>{formatDuration(total)} planned</h2>
            {blocks.length ? (
              <ol>
                {blocks.map((block, index) => (
                  <li key={`${block.courseId}-${block.assignmentId}-${index}`}>
                    {formatDuration(block.minutes)} · {block.title}
                    <span className="muted"> · {block.courseTitle}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">Open work has no remaining estimate.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
