import { useRef, useState } from "react";
import { normalizedJson, type Course } from "@lockin/core";
import { explain } from "../model/errors.ts";
import {
  beginImportRead,
  checkParsed,
  coursesForConfirmedSave,
  publishImportRead,
  sampleExport,
  schoolSources,
  writableCourses,
  type ImportTicket,
  type RemovedAssignment,
} from "../model/schools.ts";
import { useSession } from "../session.tsx";
import { Alert, Button, PageTitle, Pill } from "../ui/primitives.tsx";

type Preview =
  | { state: "idle" }
  | { state: "reading" }
  | { state: "error"; code: string }
  | {
      state: "ready";
      courses: Course[];
      titles: { id: string; title: string; count: number }[];
      duplicates: string[];
      removed: RemovedAssignment[];
    };

export function Schools() {
  const { saved, prefs, updatePrefs, shell, saveConfirmed } = useSession();
  const [authorized, setAuthorized] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [preview, setPreview] = useState<Preview>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const read = useRef<ImportTicket>({ generation: 0, courses: null });

  function currentTicket() {
    return read.current.generation;
  }

  async function inspect(file: File) {
    const ticket = beginImportRead(read.current.generation);
    read.current = ticket;
    setMessage(null);
    setConfirmRemoval(false);
    setPreview({ state: "reading" });
    if (file.size > 5 * 1024 * 1024) {
      if (currentTicket() !== ticket.generation) return;
      setPreview({ state: "error", code: "EXPORT_TOO_LARGE" });
      return;
    }
    try {
      const text = await file.text();
      if (currentTicket() !== ticket.generation) return;
      const parsed = await normalizedJson.parse(
        text,
        new AbortController().signal,
      );
      if (currentTicket() !== ticket.generation) return;
      const checked = checkParsed(parsed, "json", saved);
      if (currentTicket() !== ticket.generation) return;
      if (!checked.ok) {
        read.current = publishImportRead(read.current, ticket.generation, null);
        setPreview({ state: "error", code: checked.code });
        return;
      }
      read.current = publishImportRead(
        read.current,
        ticket.generation,
        checked.courses,
      );
      setPreview({
        state: "ready",
        courses: checked.courses,
        duplicates: checked.duplicates,
        removed: checked.removed,
        titles: checked.courses.map((course) => ({
          id: course.id,
          title: course.title,
          count: course.assignments.length,
        })),
      });
    } catch (error) {
      if (currentTicket() !== ticket.generation) return;
      read.current = publishImportRead(read.current, ticket.generation, null);
      const code =
        error instanceof Error && error.message === "INVALID_EXPORT"
          ? "INVALID_EXPORT"
          : "INVALID_EXPORT";
      setPreview({ state: "error", code });
    }
  }

  return (
    <>
      <PageTitle
        title="School connections"
        lede="Automatic synchronization is not available. This screen imports a normalized JSON file you choose. Offline Jupiter and Campus parsers are not connected here yet."
      />
      <div className="stack">
        {message ? <Alert>{message}</Alert> : null}
        {schoolSources.map((source) => {
          const noted = prefs.lastImportAt[source.id];
          return (
            <article
              key={source.id}
              className="panel stack"
              aria-labelledby={`school-${source.id}`}
            >
              <div className="spread">
                <h2 id={`school-${source.id}`}>{source.title}</h2>
                <Pill tone={source.parser ? "ok" : "warning"}>
                  {source.parser
                    ? "File import ready"
                    : "Parser not in this build"}
                </Pill>
              </div>
              <p>{source.detail}</p>
              <p className="muted">Source id: {source.id}</p>
              <p className="muted">
                Transport: authorized file only. No school login and no
                background sync.
              </p>
              <p className="muted">
                Last successful save noted by this app:{" "}
                {noted ? new Date(noted).toLocaleString() : "None"}. The
                database does not store an import log.
              </p>
              {source.parser ? (
                <div className="stack">
                  <label className="cluster">
                    <input
                      type="checkbox"
                      checked={authorized}
                      onChange={(event) => setAuthorized(event.target.checked)}
                    />
                    I am allowed to import this export, and it contains only
                    data I intend to store on this device.
                  </label>
                  <label className="field">
                    Normalized JSON file
                    <input
                      aria-label="Normalized JSON file"
                      type="file"
                      accept="application/json,.json"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void inspect(file);
                      }}
                    />
                  </label>
                  <Button
                    onClick={() => {
                      const blob = new Blob(
                        [JSON.stringify(sampleExport, null, 2)],
                        {
                          type: "application/json",
                        },
                      );
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = "lockin-sample.json";
                      link.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    Download a synthetic example
                  </Button>
                  {preview.state === "reading" ? (
                    <p className="muted">Reading the selected file.</p>
                  ) : null}
                  {preview.state === "error" ? (
                    <Alert>
                      <strong>{explain(preview.code).title}.</strong>{" "}
                      {explain(preview.code).detail}
                    </Alert>
                  ) : null}
                  {preview.state === "ready" ? (
                    <div className="stack">
                      <h3>Import preview</h3>
                      <ul>
                        {preview.titles.map((course) => (
                          <li key={course.id}>
                            {course.title} · {course.id} · {course.count}{" "}
                            assignments
                          </li>
                        ))}
                      </ul>
                      <p>
                        {preview.duplicates.length
                          ? `These saved ids will be replaced: ${preview.duplicates.join(", ")}.`
                          : "No saved course uses these ids."}
                      </p>
                      <p>
                        Compared with courses saved on this device, not the
                        sample desk.
                      </p>
                      <p>
                        Saving writes these courses and leaves other courses in
                        place. A matching course id replaces that course's
                        assignments.
                      </p>
                      {preview.removed.length ? (
                        <>
                          <h3>Assignments that would disappear</h3>
                          <ul>
                            {preview.removed.map((item) => (
                              <li key={`${item.courseId}:${item.id}`}>
                                {item.courseId} · {item.title}
                              </li>
                            ))}
                          </ul>
                          <label className="cluster">
                            <input
                              type="checkbox"
                              checked={confirmRemoval}
                              onChange={(event) =>
                                setConfirmRemoval(event.target.checked)
                              }
                            />
                            Replace the saved assignments that are not in this
                            file.
                          </label>
                        </>
                      ) : null}
                      <Button
                        variant="primary"
                        disabled={
                          !authorized ||
                          shell !== "desktop" ||
                          busy ||
                          (preview.removed.length > 0 && !confirmRemoval)
                        }
                        onClick={async () => {
                          const courses = writableCourses(read.current);
                          const ticket = read.current.generation;
                          if (!courses) return;
                          if (shell !== "desktop") {
                            setMessage(explain("DESKTOP_ONLY").detail);
                            return;
                          }
                          const confirmed = coursesForConfirmedSave(
                            {
                              ok: true,
                              courses: [...courses],
                              duplicates: preview.duplicates,
                              removed: preview.removed,
                            },
                            confirmRemoval,
                          );
                          if (read.current.generation !== ticket) return;
                          if (!confirmed.ok) {
                            setMessage(
                              "Confirm the assignments that would disappear before saving.",
                            );
                            return;
                          }
                          setBusy(true);
                          const result = await saveConfirmed(confirmed.courses);
                          setBusy(false);
                          if (read.current.generation !== ticket) return;
                          if (!result.ok) {
                            setMessage(explain(result.code).detail);
                            return;
                          }
                          read.current = publishImportRead(
                            read.current,
                            ticket,
                            null,
                          );
                          const at = new Date().toISOString();
                          updatePrefs((current) => ({
                            ...current,
                            desk: "saved",
                            lastImportAt: { ...current.lastImportAt, json: at },
                          }));
                          setMessage(
                            `Saved ${confirmed.courses.length} course${confirmed.courses.length === 1 ? "" : "s"}.`,
                          );
                          setPreview({ state: "idle" });
                        }}
                      >
                        Save import
                      </Button>
                      {shell !== "desktop" ? (
                        <p className="muted">
                          Saving is part of the desktop app. This preview was
                          not stored.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : (
                <Button disabled>Import file</Button>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
