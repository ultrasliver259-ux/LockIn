import { useMemo, useState } from "react";
import { grade, gpa } from "@lockin/core";
import {
  categoryLines,
  formatGpa,
  formatGrade,
  formatProjected,
  hypotheticalGpa,
  itemKey,
  scenarioGpa,
  scoreNeeded,
  thresholds,
} from "../model/academic.ts";
import { hashQuery } from "../model/nav.ts";
import { explain } from "../model/errors.ts";
import { useSession } from "../session.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Alert, Button, EmptyState, PageTitle } from "../ui/primitives.tsx";

export function Gradebook() {
  const { courses, prefs, shell, recordCourse, removeCourse } = useSession();
  const requested = hashQuery(location.hash).get("course");
  const [courseId, setCourseId] = useState(requested || courses[0]?.id || "");
  const [scores, setScores] = useState<Record<string, number>>({});
  const [target, setTarget] = useState(90);
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const course = courses.find((item) => item.id === courseId) ?? courses[0];
  const local = useMemo(() => {
    if (!course) return {};
    const next: Record<string, number> = {};
    for (const assignment of course.assignments) {
      const key = itemKey(course.id, assignment.id);
      if (key in scores) next[assignment.id] = scores[key];
    }
    return next;
  }, [course, scores]);
  if (!course) {
    return (
      <>
        <PageTitle
          title="Gradebook"
          lede="Weighted categories, scores, and what-if projections."
        />
        <EmptyState
          title="No courses to simulate"
          detail="The gradebook uses the courses on this desk. Open the sample desk or import a file."
          action={<a href="#/settings">Choose a desk</a>}
        />
      </>
    );
  }
  let current: number | null = null;
  let projected: number | null = null;
  let projectedCourse = course;
  try {
    current = grade(course);
    projectedCourse = Object.keys(local).length
      ? {
          ...course,
          assignments: course.assignments.map((assignment) =>
            assignment.id in local && assignment.status !== "bonus"
              ? {
                  ...assignment,
                  status: "graded" as const,
                  earned: local[assignment.id],
                }
              : assignment,
          ),
        }
      : course;
    projected = grade(projectedCourse);
  } catch {
    current = null;
    projected = null;
  }
  let semester: number | null = null;
  let ifZero: number | null = null;
  let ifFull: number | null = null;
  let ifHypo: number | null = null;
  try {
    semester = gpa([...courses]);
    ifZero = scenarioGpa(courses, "zero");
    ifFull = scenarioGpa(courses, "full");
    ifHypo = hypotheticalGpa(courses, scores);
  } catch {
    semester = null;
  }
  const lines = categoryLines(course);
  return (
    <>
      <PageTitle
        title="Gradebook"
        lede="Pending work stays out of the grade until you enter a hypothetical. Missing work counts as zero until then."
      />
      <div className="stack">
        {message ? <Alert>{message}</Alert> : null}
        <div className="spread">
          <label className="field">
            Course
            <select
              aria-label="Course"
              value={course.id}
              onChange={(event) => setCourseId(event.target.value)}
            >
              {courses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Target percent
            <select
              aria-label="Target percent"
              value={target}
              onChange={(event) => setTarget(Number(event.target.value))}
            >
              {thresholds.map((mark) => (
                <option key={mark} value={mark}>
                  {mark}%
                </option>
              ))}
            </select>
          </label>
        </div>
        <section className="panel">
          <h2>Weighted categories</h2>
          <div className="table-scroll">
            <table>
              <caption className="sr">{course.title} category weights</caption>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Weight</th>
                  <th>Earned</th>
                  <th>Possible</th>
                  <th>Percent</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.category}>
                    <td>{line.category}</td>
                    <td>{line.weight}</td>
                    <td>{line.earned}</td>
                    <td>{line.possible}</td>
                    <td>
                      {line.percent === null ? "—" : formatGrade(line.percent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel">
          <h2>Scores and hypotheticals</h2>
          <output>
            {course.title} · {formatGrade(current)} →{" "}
            {formatProjected(projected)}
          </output>
          <div className="table-scroll">
            <table>
              <caption className="sr">
                Assignment scores for {course.title}
              </caption>
              <thead>
                <tr>
                  <th>Assignment</th>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Hypothetical</th>
                  <th>Needed for {target}%</th>
                </tr>
              </thead>
              <tbody>
                {course.assignments.map((assignment) => {
                  const key = itemKey(course.id, assignment.id);
                  const needed =
                    assignment.status === "bonus"
                      ? null
                      : scoreNeeded(projectedCourse, assignment.id, target);
                  return (
                    <tr key={assignment.id}>
                      <td>{assignment.title}</td>
                      <td>{assignment.status}</td>
                      <td>
                        {"earned" in assignment ? assignment.earned : "—"} /{" "}
                        {assignment.possible}
                      </td>
                      <td>
                        {assignment.status === "bonus" ? (
                          "Extra credit is not projected as a required score."
                        ) : (
                          <>
                            <input
                              type="range"
                              aria-label={`Hypothetical score for ${assignment.title}`}
                              min={0}
                              max={assignment.possible}
                              step={assignment.possible >= 20 ? 1 : 0.1}
                              value={scores[key] ?? 0}
                              onChange={(event) =>
                                setScores({
                                  ...scores,
                                  [key]: Number(event.target.value),
                                })
                              }
                            />
                            <input
                              type="number"
                              aria-label={`Hypothetical points for ${assignment.title}`}
                              min={0}
                              max={assignment.possible}
                              step="0.01"
                              value={key in scores ? scores[key] : ""}
                              onChange={(event) => {
                                if (event.target.value === "") {
                                  setScores((currentScores) => {
                                    const next = { ...currentScores };
                                    delete next[key];
                                    return next;
                                  });
                                  return;
                                }
                                const value = Number(event.target.value);
                                if (!Number.isFinite(value)) return;
                                setScores({
                                  ...scores,
                                  [key]: Math.min(
                                    assignment.possible,
                                    Math.max(0, value),
                                  ),
                                });
                              }}
                            />
                          </>
                        )}
                      </td>
                      <td>
                        {assignment.status === "bonus"
                          ? "—"
                          : needed === null
                            ? "Not reachable"
                            : needed === 0
                              ? "Already met at 0"
                              : `${needed} of ${assignment.possible}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="cluster">
            <Button
              variant="primary"
              disabled={
                shell !== "desktop" ||
                prefs.desk === "sample" ||
                !Object.keys(local).length
              }
              onClick={() => setConfirm(true)}
            >
              Record hypotheticals
            </Button>
            <p className="muted">
              {prefs.desk === "sample"
                ? "The sample desk is not written to the database."
                : shell === "browser"
                  ? "Recording a score runs in the desktop app."
                  : "Recording replaces this course snapshot after you confirm."}
            </p>
          </div>
        </section>
        <section className="panel">
          <h2>Semester GPA</h2>
          <div className="stats">
            <article className="stat">
              <p className="kicker">Current</p>
              <strong>{formatGpa(semester)}</strong>
            </article>
            <article className="stat">
              <p className="kicker">Open work at zero</p>
              <strong>{formatGpa(ifZero)}</strong>
            </article>
            <article className="stat">
              <p className="kicker">Open work at full credit</p>
              <strong>{formatGpa(ifFull)}</strong>
            </article>
            <article className="stat">
              <p className="kicker">With these hypotheticals</p>
              <strong>{formatGpa(ifHypo)}</strong>
            </article>
          </div>
          <p className="muted" style={{ marginTop: 12 }}>
            Target on this desk: {prefs.targetGpa.toFixed(1)}. GPA points follow
            60, 70, 80 and 90 with no honors adjustment.
          </p>
          {shell === "desktop" && prefs.desk === "saved" ? (
            <Button variant="danger" onClick={() => setRemoving(true)}>
              Remove {course.title}
            </Button>
          ) : null}
        </section>
      </div>
      {confirm ? (
        <Dialog
          title="Replace this course snapshot?"
          onClose={() => setConfirm(false)}
        >
          <p>
            Hypothetical scores for {course.title} will be saved as graded work.
            Other courses stay as they are.
          </p>
          <div className="cluster">
            <Button
              variant="primary"
              onClick={async () => {
                const result = await recordCourse(projectedCourse);
                setConfirm(false);
                setMessage(
                  result.ok
                    ? "Saved on this device."
                    : explain(result.code).detail,
                );
              }}
            >
              Save snapshot
            </Button>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
          </div>
        </Dialog>
      ) : null}
      {removing ? (
        <Dialog
          title={`Remove ${course.title}?`}
          onClose={() => setRemoving(false)}
        >
          <p>
            This deletes the saved snapshot on this device. The sample desk is
            not affected.
          </p>
          <div className="cluster">
            <Button
              variant="danger"
              onClick={async () => {
                const result = await removeCourse(course.id);
                setRemoving(false);
                setMessage(
                  result.ok
                    ? result.value
                      ? `${course.title} was removed from this device.`
                      : "That course was not in the database."
                    : explain(result.code).detail,
                );
              }}
            >
              Remove course
            </Button>
            <Button onClick={() => setRemoving(false)}>Cancel</Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
