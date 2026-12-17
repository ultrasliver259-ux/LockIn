import { gpa, prioritize } from "@lockin/core";
import {
  dailyBriefing,
  dueToday,
  formatDuration,
  formatGpa,
  formatWhen,
  missingAssignments,
  upcomingAssessments,
  workload,
} from "../model/academic.ts";
import { useSession } from "../session.tsx";
import { CourseDot, PageTitle, Pill } from "../ui/primitives.tsx";

export function Dashboard() {
  const { courses, prefs, changes } = useSession();
  const now = Date.now();
  let current: number | null = null;
  try {
    current = courses.length ? gpa([...courses]) : null;
  } catch {
    current = null;
  }
  const today = dueToday(courses, now);
  const missing = missingAssignments(courses);
  const upcoming = upcomingAssessments(courses, now);
  const load = workload(courses, prefs.estimates);
  let ranked: ReturnType<typeof prioritize> = [];
  try {
    ranked = prioritize([...courses], now).slice(0, 4);
  } catch {
    ranked = [];
  }
  const briefing = dailyBriefing({
    courses,
    now,
    targetGpa: prefs.targetGpa,
    estimates: prefs.estimates,
  });
  const gap = current === null ? null : prefs.targetGpa - current;
  return (
    <>
      <PageTitle
        title="Overview"
        lede="A desk briefing from the courses loaded here. Thresholds are 60, 70, 80 and 90. Honors weights are not applied."
      />
      <div className="stack">
        <article className="panel">
          <p className="kicker">Daily academic briefing</p>
          <p className="briefing">{briefing}</p>
        </article>
        <section className="stats" aria-label="Academic summary">
          <article className="stat">
            <p className="kicker">Current GPA</p>
            <strong>{formatGpa(current)}</strong>
            <p className="muted">Credit-weighted, ungraded courses skipped</p>
          </article>
          <article className="stat">
            <p className="kicker">Target GPA</p>
            <strong>{prefs.targetGpa.toFixed(1)}</strong>
            <p className="muted">
              {gap === null
                ? "Set from graded courses"
                : gap > 0.05
                  ? `${gap.toFixed(2)} below target`
                  : "At or above target"}
            </p>
          </article>
          <article className="stat">
            <p className="kicker">Due today</p>
            <strong>{today.length}</strong>
            <p className="muted">{missing.length} missing</p>
          </article>
          <article className="stat">
            <p className="kicker">Open work</p>
            <strong>{formatDuration(load.minutes)}</strong>
            <p className="muted">Local estimate, not a school time</p>
          </article>
        </section>
        <div className="split">
          <section className="panel">
            <div className="spread">
              <h2>Today and next</h2>
              <a href="#/assignments">Assignment queue</a>
            </div>
            {today.length ? (
              <ul
                className="stack"
                style={{ listStyle: "none", padding: 0, marginTop: 12 }}
              >
                {today.map((item) => (
                  <li key={`${item.courseId}-${item.id}`} className="spread">
                    <span>
                      <CourseDot id={item.courseId} /> {item.title}
                      <small className="muted"> · {item.courseTitle}</small>
                    </span>
                    <Pill tone={item.status}>{item.status}</Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ marginTop: 12 }}>
                Nothing is due later today.
              </p>
            )}
            <h3 style={{ marginTop: 16 }}>Upcoming assessments</h3>
            {upcoming.length ? (
              <ul>
                {upcoming.slice(0, 4).map((item) => (
                  <li key={`${item.courseId}-${item.id}`}>
                    {item.title}
                    <span className="muted">
                      {" "}
                      · {item.courseTitle} · {formatWhen(item.due, now)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                No pending tests, quizzes, or exams are on the calendar.
              </p>
            )}
          </section>
          <section className="panel">
            <h2>Priority</h2>
            {ranked.length ? (
              <ol>
                {ranked.map((item) => (
                  <li key={`${item.courseId}-${item.id}`}>
                    {item.title}
                    <span className="muted">
                      {" "}
                      ·{" "}
                      {
                        courses.find((course) => course.id === item.courseId)
                          ?.title
                      }{" "}
                      · {item.status}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">The priority queue is clear.</p>
            )}
            <p className="muted">
              Rank uses potential grade impact, a missing-work weight, and due
              date. Daniel has not confirmed those weights.
            </p>
          </section>
        </div>
        <section className="panel">
          <h2>Recent grade changes</h2>
          {changes.length ? (
            <ul>
              {changes.map((change) => (
                <li
                  key={`${change.courseId}-${change.assignmentId}-${change.before}-${change.after}`}
                >
                  {change.title} in {change.courseTitle}:{" "}
                  {change.before ?? "none"} → {change.after ?? "none"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              No score changes have been observed this session. The database
              keeps the latest course snapshot, not a grade history.
              {prefs.rememberGrades && prefs.gradeObservations.length
                ? " Older notes kept on this device are listed in Privacy."
                : " Grade memory is off."}
            </p>
          )}
          {prefs.gradeObservations.length ? (
            <>
              <h3>Kept on this device</h3>
              <ul>
                {prefs.gradeObservations.slice(0, 6).map((change) => (
                  <li key={`${change.at}-${change.assignmentId}`}>
                    {change.title}: {change.before ?? "none"} →{" "}
                    {change.after ?? "none"}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      </div>
    </>
  );
}
