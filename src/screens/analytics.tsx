import { gpa, grade } from "@lockin/core";
import {
  categoryLines,
  formatGpa,
  formatGrade,
  pointsFor,
  scenarioGpa,
  workload,
} from "../model/academic.ts";
import { useSession } from "../session.tsx";
import { CourseDot, EmptyState, PageTitle } from "../ui/primitives.tsx";

export function Analytics() {
  const { courses, prefs } = useSession();
  let current: number | null = null;
  let low: number | null = null;
  let high: number | null = null;
  try {
    current = courses.length ? gpa([...courses]) : null;
    low = scenarioGpa(courses, "zero");
    high = scenarioGpa(courses, "full");
  } catch {
    current = null;
  }
  const load = workload(courses, prefs.estimates);
  return (
    <>
      <PageTitle
        title="Analytics"
        lede="Figures are recomputed from the current snapshot. They are not a transcript."
      />
      {!courses.length ? (
        <EmptyState
          title="No grades to chart"
          detail="Analytics appears when a course with scores is on the desk."
        />
      ) : (
        <div className="stack">
          <section className="stats">
            <article className="stat">
              <p className="kicker">GPA</p>
              <strong>{formatGpa(current)}</strong>
            </article>
            <article className="stat">
              <p className="kicker">If open work scores zero</p>
              <strong>{formatGpa(low)}</strong>
            </article>
            <article className="stat">
              <p className="kicker">If open work is perfect</p>
              <strong>{formatGpa(high)}</strong>
            </article>
            <article className="stat">
              <p className="kicker">Estimated open minutes</p>
              <strong>{load.minutes}</strong>
            </article>
          </section>
          {courses.map((course) => {
            let percent: number | null = null;
            try {
              percent = grade(course);
            } catch {
              percent = null;
            }
            const courseMinutes = load.items
              .filter((item) => item.courseId === course.id)
              .reduce((sum, item) => sum + item.minutes, 0);
            const width =
              percent === null ? 0 : Math.max(0, Math.min(100, percent));
            return (
              <article key={course.id} className="panel">
                <div className="spread">
                  <h2>
                    <CourseDot id={course.id} /> {course.title}
                  </h2>
                  <p>
                    {formatGrade(percent)}
                    {percent !== null
                      ? ` · ${pointsFor(percent)} GPA points`
                      : ""}
                  </p>
                </div>
                <div className="meter" aria-hidden="true">
                  <span style={{ width: `${width}%` }} />
                </div>
                <p className="muted">
                  {course.credits} credit · about {courseMinutes} open minutes
                </p>
                <div className="table-scroll">
                  <table>
                    <caption className="sr">{course.title} categories</caption>
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Weight</th>
                        <th>Percent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categoryLines(course).map((line) => (
                        <tr key={line.category}>
                          <td>{line.category}</td>
                          <td>{line.weight}</td>
                          <td>
                            {line.percent === null
                              ? "No graded work"
                              : formatGrade(line.percent)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
