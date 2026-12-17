import { useMemo, useState } from "react";
import { formatWhen } from "../model/academic.ts";
import { useSession } from "../session.tsx";
import { CourseDot, EmptyState, PageTitle } from "../ui/primitives.tsx";

function monthLabel(date: Date) {
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function grid(anchor: Date) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function keyOf(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function Calendar() {
  const { courses } = useSession();
  const [anchor, setAnchor] = useState(() => new Date());
  const [selected, setSelected] = useState(() => keyOf(new Date()));
  const days = useMemo(() => grid(anchor), [anchor]);
  const items = courses.flatMap((course) =>
    course.assignments
      .filter((assignment) => assignment.due !== null)
      .map((assignment) => ({
        ...assignment,
        courseId: course.id,
        courseTitle: course.title,
      })),
  );
  const selectedItems = items.filter(
    (item) => item.due !== null && keyOf(new Date(item.due)) === selected,
  );
  return (
    <>
      <PageTitle
        title="Calendar"
        lede="Due dates from the loaded courses, using this computer’s time zone. Undated work stays off the grid."
      />
      {!courses.length ? (
        <EmptyState
          title="No dates to show"
          detail="Add courses and the calendar will place anything with a due date."
        />
      ) : (
        <div className="stack">
          <div className="spread">
            <h2>{monthLabel(anchor)}</h2>
            <div className="cluster">
              <button
                type="button"
                className="button quiet"
                onClick={() =>
                  setAnchor(
                    new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1),
                  )
                }
              >
                Previous month
              </button>
              <button
                type="button"
                className="button quiet"
                onClick={() => {
                  const today = new Date();
                  setAnchor(today);
                  setSelected(keyOf(today));
                }}
              >
                Today
              </button>
              <button
                type="button"
                className="button quiet"
                onClick={() =>
                  setAnchor(
                    new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1),
                  )
                }
              >
                Next month
              </button>
            </div>
          </div>
          <div className="calendar" aria-hidden="true">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} className="kicker">
                {day}
              </div>
            ))}
          </div>
          <div
            className="calendar"
            role="group"
            aria-label={monthLabel(anchor)}
          >
            {days.map((day) => {
              const count = items.filter(
                (item) =>
                  item.due !== null && keyOf(new Date(item.due)) === keyOf(day),
              ).length;
              const today = keyOf(day) === keyOf(new Date());
              return (
                <button
                  key={keyOf(day)}
                  type="button"
                  className="day"
                  data-outside={day.getMonth() !== anchor.getMonth()}
                  data-today={today}
                  aria-pressed={keyOf(day) === selected}
                  aria-label={`${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${count} assignments`}
                  onClick={() => setSelected(keyOf(day))}
                >
                  <span>{day.getDate()}</span>
                  <span className="marks">
                    {items
                      .filter(
                        (item) =>
                          item.due !== null &&
                          keyOf(new Date(item.due)) === keyOf(day),
                      )
                      .slice(0, 3)
                      .map((item) => (
                        <CourseDot
                          key={`${item.courseId}-${item.id}`}
                          id={item.courseId}
                        />
                      ))}
                  </span>
                </button>
              );
            })}
          </div>
          <section className="panel">
            <h2>Selected day</h2>
            {selectedItems.length ? (
              <ul>
                {selectedItems.map((item) => (
                  <li key={`${item.courseId}-${item.id}`}>
                    {item.title} · {item.courseTitle} · {item.status} ·{" "}
                    {formatWhen(item.due)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Nothing is due on that day.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
