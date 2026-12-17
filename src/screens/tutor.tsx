import { useEffect, useState } from "react";
import { explain, type ProviderId } from "../model/errors.ts";
import {
  buildRoute,
  providerList,
  validateSettings,
} from "../model/providers.ts";
import {
  composeTutorText,
  plainTextFile,
  tutorByteLimit,
} from "../model/text.ts";
import { uid, useSession, type Thread } from "../session.tsx";
import {
  Alert,
  Button,
  EmptyState,
  Field,
  PageTitle,
  Pill,
} from "../ui/primitives.tsx";

type Assessment = "unsure" | "clear" | "active";

export function Tutor() {
  const session = useSession();
  const [provider, setProvider] = useState<ProviderId>("openai");
  const [endpoint, setEndpoint] = useState("");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [mode, setMode] = useState<"tutor" | "practice" | "review">("tutor");
  const [assessment, setAssessment] = useState<Assessment>("unsure");
  const [consent, setConsent] = useState(false);
  const [courseId, setCourseId] = useState<string>(
    session.courses[0]?.id ?? "",
  );
  const [note, setNote] = useState("");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [included, setIncluded] = useState<string[]>([]);
  const [alert, setAlert] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const info =
    providerList.find((item) => item.id === provider) ?? providerList[0];
  const course = session.courses.find((item) => item.id === courseId) ?? null;
  const threads = session.threads.filter(
    (thread) =>
      !courseId || thread.courseId === courseId || thread.courseId === null,
  );
  const thread = session.threads.find((item) => item.id === threadId) ?? null;
  const files = session.attachments.filter(
    (file) => file.courseId === null || file.courseId === courseId,
  );
  const composed = composeTutorText({
    courseTitle: course?.title,
    note,
    attachments: files.filter((file) => included.includes(file.id)),
  });

  useEffect(() => {
    if (!session.tutorSeed) return;
    setCourseId(session.tutorSeed.courseId ?? "");
    setNote(session.tutorSeed.text);
    setIncluded(session.tutorSeed.attachmentIds);
    setConsent(false);
    setAssessment("unsure");
    session.clearTutorSeed();
  }, [session.tutorSeed, session]);

  async function send() {
    setAlert(null);
    if (assessment === "active") {
      setAlert(explain("ACTIVE_ASSESSMENT").detail);
      return;
    }
    if (assessment !== "clear") {
      setAlert(
        "Choose “Not an active assessment” before sending. Uncertain requests stay on this device.",
      );
      return;
    }
    if (!consent) {
      setAlert(
        "Check the box to send this text. Course files are not attached unless you include them.",
      );
      return;
    }
    if (!composed.text.trim()) {
      setAlert("Write a question or paste the work you want reviewed.");
      return;
    }
    if (composed.bytes > tutorByteLimit) {
      setAlert(
        `That text is ${composed.bytes} bytes. The desktop limit is ${tutorByteLimit}.`,
      );
      return;
    }
    if (session.shell !== "desktop") {
      setAlert(explain("DESKTOP_ONLY").detail);
      return;
    }
    const route = buildRoute(provider, endpoint);
    if (!route.ok) {
      setAlert(route.detail);
      return;
    }
    const settings = await session.readSettings(route.route, model.trim());
    if (!settings.ok) {
      setAlert(explain(settings.code, provider).detail);
      return;
    }
    const problem = validateSettings({
      provider,
      model,
      rate: settings.value.micros_per_token,
      limit: settings.value.limit_micros,
    });
    if (problem) {
      setAlert(`${problem} Save them on the Providers screen first.`);
      return;
    }
    const id = threadId ?? uid();
    const user = {
      id: uid(),
      role: "user" as const,
      text: composed.text,
      at: Date.now(),
    };
    const base: Thread = thread ?? {
      id,
      courseId: course?.id ?? null,
      title: note.trim().slice(0, 80) || "Conversation",
      messages: [],
    };
    session.setThreads((current) => {
      const next = current.filter((item) => item.id !== id);
      return [{ ...base, messages: [...base.messages, user] }, ...next];
    });
    setThreadId(id);
    setSending(true);
    const result = await session.ask({
      route: route.route,
      model: model.trim(),
      mode,
      text: composed.text,
      active_assessment: false,
    });
    setSending(false);
    if (!result.ok) {
      setAlert(explain(result.code, provider).detail);
      return;
    }
    const reply = {
      id: uid(),
      role: "assistant" as const,
      text: result.value,
      at: Date.now(),
    };
    session.setThreads((current) =>
      current.map((item) =>
        item.id === id
          ? { ...item, messages: [...item.messages, reply] }
          : item,
      ),
    );
    setNote("");
    setConsent(false);
  }

  function savePracticeLines() {
    const last = [...(thread?.messages ?? [])]
      .reverse()
      .find((message) => message.role === "assistant");
    if (!last) {
      setAlert("There is no practice reply to read yet.");
      return;
    }
    const found: { front: string; back: string }[] = [];
    const lines = last.text.split(/\n+/);
    for (let index = 0; index < lines.length; index += 1) {
      const question = /^Q:\s*(.+)/.exec(lines[index] ?? "");
      const answer = /^A:\s*(.+)/.exec(lines[index + 1] ?? "");
      if (question && answer)
        found.push({ front: question[1], back: answer[1] });
    }
    if (!found.length) {
      setAlert(
        "No Q: and A: lines were found. Add a flashcard yourself, or ask for that format.",
      );
      return;
    }
    session.setCards((current) => [
      ...found.map((card) => ({
        ...card,
        id: uid(),
        courseId: course?.id ?? null,
      })),
      ...current,
    ]);
    setAlert(null);
  }

  return (
    <>
      <PageTitle
        title="Tutor"
        lede="Conversations stay in memory until you close LockIn. Replies are untrusted plain text. Active assessments are blocked."
      />
      <div className="split">
        <div className="stack">
          <section className="panel">
            <div className="spread">
              <h2>Conversation</h2>
              <Pill tone="info">
                {session.shell === "desktop" && session.usage
                  ? `${session.usage.tokens} tokens · ${session.usage.unconfirmed} unconfirmed`
                  : "Usage is recorded in the desktop app"}
              </Pill>
            </div>
            <div className="cluster">
              <label className="field">
                Class
                <select
                  aria-label="Class"
                  value={courseId}
                  onChange={(event) => setCourseId(event.target.value)}
                >
                  <option value="">No class</option>
                  {session.courses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                onClick={() => {
                  setThreadId(null);
                  setNote("");
                }}
              >
                New conversation
              </Button>
            </div>
            <div
              className="transcript"
              role="log"
              aria-label="Conversation history"
            >
              {thread ? (
                thread.messages.map((message) => (
                  <p key={message.id} className={`message ${message.role}`}>
                    <span className="kicker">
                      {message.role === "user" ? "You" : "Reply"}
                    </span>
                    <br />
                    {message.text}
                  </p>
                ))
              ) : (
                <p className="muted">No messages in this conversation yet.</p>
              )}
            </div>
          </section>
          <section className="panel">
            {alert ? <Alert>{alert}</Alert> : null}
            <div className="cluster">
              <label className="field">
                Provider
                <select
                  aria-label="Provider"
                  value={provider}
                  onChange={(event) =>
                    setProvider(event.target.value as ProviderId)
                  }
                >
                  {providerList.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                id="model"
                label="Model"
                hint="Examples are not a live catalog."
              >
                <input
                  id="model"
                  aria-label="Model"
                  list="model-examples"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                />
                <datalist id="model-examples">
                  {info.examples.map((example) => (
                    <option key={example} value={example} />
                  ))}
                </datalist>
              </Field>
              <label className="field">
                Mode
                <select
                  aria-label="Mode"
                  value={mode}
                  onChange={(event) =>
                    setMode(event.target.value as typeof mode)
                  }
                >
                  <option value="tutor">Explain</option>
                  <option value="practice">Practice</option>
                  <option value="review">Review my work</option>
                </select>
              </label>
            </div>
            {provider === "custom" ? (
              <Field
                id="tutor-endpoint"
                label="HTTPS endpoint"
                hint={info.hint}
              >
                <input
                  id="tutor-endpoint"
                  type="url"
                  value={endpoint}
                  onChange={(event) => setEndpoint(event.target.value)}
                />
              </Field>
            ) : (
              <p className="muted">{info.hint}</p>
            )}
            <fieldset>
              <legend>Assessment status</legend>
              {(
                [
                  ["unsure", "I’m not sure"],
                  ["clear", "Not an active assessment"],
                  ["active", "This is an active assessment"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="cluster">
                  <input
                    type="radio"
                    name="assessment"
                    checked={assessment === value}
                    onChange={() => setAssessment(value)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <Field id="request" label="Request">
              <textarea
                id="request"
                aria-label="Request"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <p className="muted">
              {composed.bytes} / {tutorByteLimit} bytes. Only the text below is
              eligible to send.
            </p>
            <label className="cluster">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              Send only the text in this box, including attachments I checked.
            </label>
            <div className="cluster">
              <Button
                variant="primary"
                onClick={() => void send()}
                disabled={sending}
              >
                {sending ? "Sending" : "Send"}
              </Button>
              <Button onClick={savePracticeLines}>
                Save Q and A lines as flashcards
              </Button>
              <a href="#/providers">Provider settings</a>
            </div>
            <section>
              <h3>Document attachments</h3>
              {files.length ? (
                files.map((file) => (
                  <label key={file.id} className="cluster">
                    <input
                      type="checkbox"
                      checked={included.includes(file.id)}
                      onChange={(event) =>
                        setIncluded((current) =>
                          event.target.checked
                            ? [...current, file.id]
                            : current.filter((id) => id !== file.id),
                        )
                      }
                    />
                    {file.name}
                  </label>
                ))
              ) : (
                <p className="muted">No text files in this session.</p>
              )}
              <input
                aria-label="Attach a text file"
                type="file"
                accept=".txt,.md,.csv,text/plain"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  const text = await file.text();
                  const problem = plainTextFile(file, text);
                  if (problem) {
                    setAlert(problem);
                    return;
                  }
                  const id = uid();
                  session.setAttachments((current) => [
                    ...current,
                    { id, name: file.name, text, courseId: course?.id ?? null },
                  ]);
                }}
              />
            </section>
          </section>
          <section className="panel">
            <h2>History</h2>
            {threads.length ? (
              <ul>
                {threads.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="button quiet"
                      onClick={() => setThreadId(item.id)}
                    >
                      {item.title}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">History for this class is empty.</p>
            )}
          </section>
        </div>
        <aside className="panel stack">
          <h2>Flashcards</h2>
          <Field id="front" label="Front">
            <input
              id="front"
              aria-label="Front"
              value={front}
              onChange={(event) => setFront(event.target.value)}
            />
          </Field>
          <Field id="back" label="Back">
            <input
              id="back"
              aria-label="Back"
              value={back}
              onChange={(event) => setBack(event.target.value)}
            />
          </Field>
          <Button
            onClick={() => {
              if (!front.trim() || !back.trim()) return;
              session.setCards((current) => [
                {
                  id: uid(),
                  courseId: course?.id ?? null,
                  front: front.trim(),
                  back: back.trim(),
                },
                ...current,
              ]);
              setFront("");
              setBack("");
            }}
          >
            Add flashcard
          </Button>
          {session.cards.filter(
            (card) => !courseId || card.courseId === courseId,
          ).length ? (
            session.cards
              .filter((card) => !courseId || card.courseId === courseId)
              .map((card) => (
                <article key={card.id} className="panel flashcard">
                  <p>{shown === card.id ? card.back : card.front}</p>
                  <Button
                    aria-pressed={shown === card.id}
                    onClick={() => setShown(shown === card.id ? null : card.id)}
                  >
                    {shown === card.id ? "Show prompt" : "Show answer"}
                  </Button>
                </article>
              ))
          ) : (
            <EmptyState
              title="No cards yet"
              detail="Add one yourself, or save Q: and A: lines from a practice reply."
            />
          )}
        </aside>
      </div>
    </>
  );
}
