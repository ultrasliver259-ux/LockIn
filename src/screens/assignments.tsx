import { useMemo, useState } from "react";
import { prioritize, type Assignment } from "@lockin/core";
import {
  estimateMinutes,
  formatDuration,
  formatWhen,
  itemKey,
} from "../model/academic.ts";
import { hashQuery } from "../model/nav.ts";
import { plainTextFile } from "../model/text.ts";
import { uid, useSession } from "../session.tsx";
import { Drawer } from "../ui/dialog.tsx";
import {
  Button,
  CourseDot,
  EmptyState,
  Field,
  PageTitle,
  Pill,
} from "../ui/primitives.tsx";

type Filter = "all" | "open" | "missing" | "makeup" | "bonus";

export function Assignments() {
  const { courses, prefs, updatePrefs, seedTutor, setAttachments } =
    useSession();
  const params = hashQuery(location.hash);
  const initialCourse = params.get("course") ?? "all";
  const initialStatus = params.get("status");
  const [courseId, setCourseId] = useState(initialCourse);
  const [filter, setFilter] = useState<Filter>(
    initialStatus === "missing" ? "missing" : "all",
  );
  const [openId, setOpenId] = useState<string | null>(params.get("item"));
  const ranked = useMemo(() => {
    try {
      return prioritize([...courses]);
    } catch {
      return [];
    }
  }, [courses]);
  const bonus = courses.flatMap((course) =>
    course.assignments
      .filter((assignment) => assignment.status === "bonus")
      .map((assignment) => ({
        ...assignment,
        courseId: course.id,
        courseTitle: course.title,
      })),
  );
  const turnedIn = courses.flatMap((course) =>
    course.assignments
      .filter((assignment) => assignment.status === "submitted")
      .map((assignment) => ({
        ...assignment,
        courseId: course.id,
        courseTitle: course.title,
      })),
  );
  const titled = ranked.map((item) => ({
    ...item,
    courseTitle:
      courses.find((course) => course.id === item.courseId)?.title ??
      item.courseId,
  }));
  const queue = titled.filter((item) => {
    if (courseId !== "all" && item.courseId !== courseId) return false;
    if (filter === "missing" || filter === "makeup")
      return item.status === "missing";
    if (filter === "open")
      return item.status === "pending" || item.status === "missing";
    return true;
  });
  const extra = bonus.filter(
    (item) => courseId === "all" || item.courseId === courseId,
  );
  const handedIn = turnedIn.filter(
    (item) => courseId === "all" || item.courseId === courseId,
  );
  const showQueue = filter !== "bonus";
  const showExtra = filter === "all" || filter === "bonus";
  const showTurnedIn = filter === "all";
  const selected =
    [...titled, ...bonus, ...turnedIn].find(
      (item) =>
        item.id === openId &&
        (courseId === "all" || item.courseId === courseId),
    ) ?? null;
  return (
    <>
      <PageTitle
        title="Assignments"
        lede="The queue is ordered by grade impact, missing work, and due date. Times are estimates you can edit."
      />
      <div className="cluster" style={{ marginBottom: 14 }}>
        <label>
          Class
          <select
            aria-label="Class"
            value={courseId}
            onChange={(event) => setCourseId(event.target.value)}
          >
            <option value="all">All classes</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>
        </label>
        {(
          [
            ["all", "All"],
            ["open", "Open"],
            ["missing", "Missing"],
            ["makeup", "Makeup"],
            ["bonus", "Extra credit"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            variant={filter === id ? "primary" : "quiet"}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      {filter === "makeup" ? (
        <p className="muted" style={{ marginBottom: 12 }}>
          Makeup shows missing work that might still be accepted. LockIn does
          not know the teacher’s policy.
        </p>
      ) : null}
      {!courses.length ? (
        <EmptyState
          title="No assignments on this desk"
          detail="Import an authorized export or open the sample desk in Settings."
          action={<a href="#/settings">Open settings</a>}
        />
      ) : null}
      {showQueue && courses.length ? (
        <section className="panel">
          <h2>Priority queue</h2>
          {queue.length ? (
            queue.map((item) => (
              <TaskRow
                key={`${item.courseId}-${item.id}`}
                item={item}
                minutes={estimateMinutes(
                  item,
                  prefs.estimates[itemKey(item.courseId, item.id)],
                )}
                onOpen={() => {
                  setCourseId(item.courseId);
                  setOpenId(item.id);
                }}
              />
            ))
          ) : (
            <p className="muted">Nothing in this filter is waiting.</p>
          )}
        </section>
      ) : null}
      {showTurnedIn && courses.length ? (
        <section className="panel" style={{ marginTop: 14 }}>
          <h2>Turned in</h2>
          {handedIn.length ? (
            handedIn.map((item) => (
              <TaskRow
                key={`${item.courseId}-${item.id}`}
                item={item}
                minutes={0}
                onOpen={() => {
                  setCourseId(item.courseId);
                  setOpenId(item.id);
                }}
              />
            ))
          ) : (
            <p className="muted">
              Nothing is marked turned in. Submitted work stays out of the grade
              and out of the priority queue.
            </p>
          )}
        </section>
      ) : null}
      {showExtra && courses.length ? (
        <section className="panel" style={{ marginTop: 14 }}>
          <h2>Extra credit</h2>
          {extra.length ? (
            extra.map((item) => (
              <TaskRow
                key={`${item.courseId}-${item.id}`}
                item={item}
                minutes={0}
                onOpen={() => {
                  setCourseId(item.courseId);
                  setOpenId(item.id);
                }}
              />
            ))
          ) : (
            <p className="muted">
              No bonus items are in the loaded courses. Bonus points use zero
              possible points.
            </p>
          )}
        </section>
      ) : null}
      {selected ? (
        <Details
          item={selected}
          onClose={() => setOpenId(null)}
          onDiscuss={(text, ids) => {
            seedTutor({
              courseId: selected.courseId,
              text,
              attachmentIds: ids,
            });
            location.hash = "#/tutor";
          }}
          onEstimate={(minutes) =>
            updatePrefs((current) => ({
              ...current,
              estimates: {
                ...current.estimates,
                [itemKey(selected.courseId, selected.id)]: minutes,
              },
            }))
          }
          onAttach={async (file) => {
            const text = await file.text();
            const problem = plainTextFile(file, text);
            if (problem) return problem;
            const id = uid();
            setAttachments((current) => [
              ...current,
              { id, name: file.name, text, courseId: selected.courseId },
            ]);
            return null;
          }}
        />
      ) : null}
    </>
  );
}

function TaskRow({
  item,
  minutes,
  onOpen,
}: {
  item: Assignment & { courseId: string; courseTitle: string };
  minutes: number;
  onOpen: () => void;
}) {
  return (
    <article className="task">
      <CourseDot id={item.courseId} />
      <div>
        <p className="kicker">{item.courseTitle}</p>
        <h3>{item.title}</h3>
        <p className="muted">
          {formatWhen(item.due)} · {item.category} · {item.possible} pts
          {minutes ? ` · ${formatDuration(minutes)} estimate` : ""}
        </p>
      </div>
      <Pill tone={item.status}>
        {item.status === "submitted" ? "Turned in" : item.status}
      </Pill>
      <Button onClick={onOpen}>Details</Button>
    </article>
  );
}

function Details({
  item,
  onClose,
  onDiscuss,
  onEstimate,
  onAttach,
}: {
  item: Assignment & { courseId: string; courseTitle: string };
  onClose: () => void;
  onDiscuss: (text: string, attachmentIds: string[]) => void;
  onEstimate: (minutes: number) => void;
  onAttach: (file: File) => Promise<string | null>;
}) {
  const { attachments, prefs } = useSession();
  const [note, setNote] = useState<string | null>(null);
  const mine = attachments.filter((file) => file.courseId === item.courseId);
  const key = itemKey(item.courseId, item.id);
  return (
    <Drawer title={item.title} onClose={onClose}>
      <p>
        <CourseDot id={item.courseId} /> {item.courseTitle}
      </p>
      <p className="muted">
        {item.category} · {item.status} · {formatWhen(item.due)} ·{" "}
        {item.possible} possible
        {"earned" in item ? ` · ${item.earned} earned` : ""}
      </p>
      <Field
        id="estimate"
        label="Estimated completion time, in minutes"
        hint="Stored on this device only. The course snapshot has no duration field."
      >
        <input
          id="estimate"
          type="number"
          min={1}
          max={1440}
          defaultValue={prefs.estimates[key] ?? estimateMinutes(item)}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value) && value > 0) onEstimate(value);
          }}
        />
      </Field>
      <section>
        <h3>Attachments</h3>
        <p className="muted">
          This assignment has no attachment metadata in the saved snapshot. A
          text file added here stays in memory for tutoring and is not uploaded
          by itself.
        </p>
        {mine.length ? (
          <ul>
            {mine.map((file) => (
              <li key={file.id}>{file.name}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No session files yet.</p>
        )}
        <input
          aria-label={`Attach a text file to ${item.title}`}
          type="file"
          accept=".txt,.md,.csv,text/plain"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setNote(await onAttach(file));
          }}
        />
        {note ? <p role="alert">{note}</p> : null}
      </section>
      <Button
        variant="primary"
        onClick={() =>
          onDiscuss(
            `I want to understand ${item.title} in ${item.courseTitle}.`,
            mine.map((file) => file.id),
          )
        }
      >
        Discuss in tutor
      </Button>
    </Drawer>
  );
}
