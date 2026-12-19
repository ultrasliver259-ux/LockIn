import { useEffect, useRef, useState } from "react";
import { tutorMessage, TUTOR_MAX_BYTES } from "@lockin/integrations";
import { gateway } from "../data/gateway.ts";
import type { ChatGptModel, ChatGptStatus } from "../ipc.ts";
import {
  diagnosticText,
  diagnosticValue,
  planUseUnavailable,
  sanitizeDiagnostic,
  type SafeDiagnostic,
} from "../model/diagnostic.ts";
import { explain, type ProviderId } from "../model/errors.ts";
import {
  buildRoute,
  providerList,
  validateSettings,
} from "../model/providers.ts";
import { plainTextFile } from "../model/text.ts";
import {
  uid,
  useSession,
  type Thread,
  type TutorContext,
} from "../session.tsx";
import { MarkdownReply } from "../ui/markdown.tsx";
import {
  Alert,
  Button,
  EmptyState,
  Field,
  PageTitle,
  Pill,
} from "../ui/primitives.tsx";

type Assessment = "unsure" | "clear" | "active";
type TutorProvider = ProviderId | "chatgpt-account";

const disconnected: ChatGptStatus = {
  connected: false,
  planUsageGranted: false,
};

export function Tutor() {
  const session = useSession();
  const apiModel = useRef("gpt-4.1-mini");
  const [provider, setProvider] = useState<TutorProvider>("openai");
  const [endpoint, setEndpoint] = useState("");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [mode, setMode] = useState<"tutor" | "practice" | "review">("tutor");
  const [assessment, setAssessment] = useState<Assessment>("unsure");
  const [consent, setConsent] = useState(false);
  const [courseId, setCourseId] = useState<string>(
    session.courses[0]?.id ?? "",
  );
  const [assignmentId, setAssignmentId] = useState("");
  const [note, setNote] = useState("");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [included, setIncluded] = useState<string[]>([]);
  const [alert, setAlert] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [account, setAccount] = useState<ChatGptStatus | null>(null);
  const [accountModels, setAccountModels] = useState<ChatGptModel[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<SafeDiagnostic | null>(null);
  const [diagnosticState, setDiagnosticState] = useState<
    "idle" | "ready" | "missing" | "unavailable"
  >("idle");
  const [copied, setCopied] = useState(false);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const accountReady = account?.connected === true;
  const info =
    provider === "chatgpt-account"
      ? null
      : (providerList.find((item) => item.id === provider) ?? providerList[0]);
  const course = session.courses.find((item) => item.id === courseId) ?? null;
  const selectedAssignment =
    course?.assignments.find((item) => item.id === assignmentId)?.id ?? null;
  const threads = session.threads.filter(
    (thread) =>
      !courseId || thread.courseId === courseId || thread.courseId === null,
  );
  const thread = session.threads.find((item) => item.id === threadId) ?? null;
  const files = session.attachments.filter(
    (file) => file.courseId === null || file.courseId === courseId,
  );
  const chosen = files.filter((file) => included.includes(file.id));
  const activeAssessment =
    assessment === "unsure" ? null : assessment === "active";
  const outbound = describeOutbound({
    note,
    activeAssessment,
    course,
    assignmentId: selectedAssignment,
    attachments: chosen.map((file) => ({ name: file.name, text: file.text })),
  });

  useEffect(() => {
    if (session.shell !== "desktop") return;
    let live = true;
    void (async () => {
      const status = await gateway.chatGptStatus();
      if (!live) return;
      if (!status.ok || !status.value.connected) {
        setAccount(status.ok ? status.value : disconnected);
        setAccountModels([]);
        return;
      }
      setAccount(status.value);
      const models = await gateway.chatGptModels();
      if (!live) return;
      if (models.ok) {
        setAccountModels(models.value);
        setModelsError(null);
      } else {
        setAccountModels([]);
        setModelsError(explain(models.code).detail);
      }
    })();
    return () => {
      live = false;
    };
  }, [session.shell]);

  useEffect(() => {
    if (provider === "chatgpt-account" && account && !account.connected) {
      setProvider("openai");
      setModel(apiModel.current || "gpt-4.1-mini");
    }
  }, [account, provider]);

  useEffect(() => {
    setConsent(false);
  }, [note, courseId, assignmentId, included, assessment, provider, endpoint]);

  useEffect(() => {
    if (!session.tutorSeed) return;
    setCourseId(session.tutorSeed.courseId ?? "");
    setAssignmentId("");
    setNote(session.tutorSeed.text);
    setIncluded(session.tutorSeed.attachmentIds);
    setConsent(false);
    setAssessment("unsure");
    session.clearTutorSeed();
  }, [session.tutorSeed, session]);

  async function loadDiagnostic() {
    const result = await gateway.chatGptDiagnostic();
    setCopied(false);
    if (!result.ok) {
      setDiagnostic(null);
      setDiagnosticState("unavailable");
      return;
    }
    const clean = sanitizeDiagnostic(result.value);
    setDiagnostic(clean);
    setDiagnosticState(clean ? "ready" : "missing");
  }

  async function copyDiagnostic() {
    if (!diagnostic) return;
    try {
      await navigator.clipboard.writeText(diagnosticText(diagnostic));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function chooseProvider(next: TutorProvider) {
    if (next === provider) return;
    if (provider !== "chatgpt-account") apiModel.current = model;
    setProvider(next);
    if (next === "chatgpt-account") {
      setEndpoint("");
      setModel(accountModels[0]?.slug ?? "");
      return;
    }
    setDiagnostic(null);
    setDiagnosticState("idle");
    setCopied(false);
    if (provider === "chatgpt-account") {
      setModel(apiModel.current || "gpt-4.1-mini");
    }
  }

  async function send() {
    setAlert(null);
    if (activeAssessment === true) {
      setAlert(explain("ACTIVE_ASSESSMENT").detail);
      return;
    }
    if (activeAssessment !== false) {
      setAlert(
        "Choose “Not an active test or quiz” before sending. Uncertain requests stay on this device.",
      );
      return;
    }
    if (!consent) {
      setAlert(
        "Check the box to send this text. Course files are not attached unless you include them.",
      );
      return;
    }
    if (outbound.state === "empty") {
      setAlert("Write a question or paste the work you want reviewed.");
      return;
    }
    if (outbound.state === "error") {
      setAlert(explain(outbound.code).detail);
      return;
    }
    if (outbound.state !== "ready") return;
    if (outbound.tooLarge) {
      setAlert(
        `That text is ${outbound.bytes} bytes. The desktop limit is ${TUTOR_MAX_BYTES}.`,
      );
      return;
    }
    if (session.shell !== "desktop") {
      setAlert(explain("DESKTOP_ONLY").detail);
      return;
    }
    const id = threadId ?? uid();
    const user = {
      id: uid(),
      role: "user" as const,
      text: note.trim(),
      at: Date.now(),
      context: conversationContext(
        course?.title,
        course?.assignments.find((item) => item.id === selectedAssignment)
          ?.title,
        chosen.map((file) => file.name),
      ),
    };
    const base: Thread = thread ?? {
      id,
      courseId: course?.id ?? null,
      title: note.trim().slice(0, 80) || "Conversation",
      messages: [],
    };
    if (provider === "chatgpt-account") {
      if (!accountReady) {
        setAlert(explain("CHATGPT_REAUTH_REQUIRED").detail);
        return;
      }
      if (!accountModels.some((item) => item.slug === model)) {
        setAlert(
          modelsError ?? "Choose a model from the connected ChatGPT account.",
        );
        return;
      }
      const replyId = uid();
      session.setThreads((current) => {
        const next = current.filter((item) => item.id !== id);
        return [
          {
            ...base,
            messages: [
              ...base.messages,
              user,
              {
                id: replyId,
                role: "assistant",
                text: "",
                at: Date.now(),
                streaming: true,
              },
            ],
          },
          ...next,
        ];
      });
      setThreadId(id);
      setSending(true);
      setDiagnostic(null);
      setDiagnosticState("idle");
      setCopied(false);
      let received = "";
      const result = await gateway.chatGptAsk(
        {
          model,
          mode,
          text: outbound.text,
          active_assessment: outbound.activeAssessment,
          consent,
        },
        (delta) => {
          if (typeof delta !== "string" || delta.length === 0) return;
          received += delta;
          const text = received;
          session.setThreads((current) =>
            current.map((item) =>
              item.id === id
                ? {
                    ...item,
                    messages: item.messages.map((message) =>
                      message.id === replyId ? { ...message, text } : message,
                    ),
                  }
                : item,
            ),
          );
        },
      );
      setSending(false);
      await session.refreshUsage();
      if (!result.ok) {
        await loadDiagnostic();
        session.setThreads((current) =>
          current.map((item) => {
            if (item.id !== id) return item;
            if (!received) {
              return {
                ...item,
                messages: item.messages.filter(
                  (message) => message.id !== replyId,
                ),
              };
            }
            return {
              ...item,
              messages: item.messages.map((message) =>
                message.id === replyId
                  ? { ...message, unfinished: true, streaming: false }
                  : message,
              ),
            };
          }),
        );
        setAlert(explain(result.code).detail);
        return;
      }
      if (!received) {
        session.setThreads((current) =>
          current.map((item) =>
            item.id === id
              ? {
                  ...item,
                  messages: item.messages.filter(
                    (message) => message.id !== replyId,
                  ),
                }
              : item,
          ),
        );
        setAlert(explain("EMPTY_RESPONSE").detail);
        return;
      }
      session.setThreads((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                messages: item.messages.map((message) =>
                  message.id === replyId
                    ? { ...message, streaming: false }
                    : message,
                ),
              }
            : item,
        ),
      );
      setNote("");
      setConsent(false);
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
      text: outbound.text,
      active_assessment: outbound.activeAssessment,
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
      .find((message) => message.role === "assistant" && message.text);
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
              {course && course.assignments.length ? (
                <label className="field">
                  Assignment
                  <select
                    aria-label="Assignment"
                    value={selectedAssignment ?? ""}
                    onChange={(event) => setAssignmentId(event.target.value)}
                  >
                    <option value="">No assignment</option>
                    {course.assignments.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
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
              aria-busy={sending}
            >
              {thread ? (
                thread.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`message ${message.role}${
                      message.unfinished ? " unfinished" : ""
                    }${message.streaming ? " streaming" : ""}`}
                  >
                    <span className="kicker">
                      {message.role === "user"
                        ? "You"
                        : message.unfinished
                          ? "Unfinished reply"
                          : message.streaming
                            ? "Receiving reply"
                            : "Reply"}
                    </span>
                    <br />
                    {message.text ? (
                      message.role === "assistant" ? (
                        <MarkdownReply
                          text={message.text}
                          streaming={Boolean(message.streaming)}
                        />
                      ) : (
                        message.text
                      )
                    ) : message.streaming ? (
                      "Waiting for the first words."
                    ) : (
                      ""
                    )}
                    {message.context ? (
                      <details className="message-context">
                        <summary>Included context</summary>
                        {message.context.course ? (
                          <div>Class: {message.context.course}</div>
                        ) : null}
                        {message.context.assignment ? (
                          <div>Assignment: {message.context.assignment}</div>
                        ) : null}
                        {message.context.files.length ? (
                          <div>Files: {message.context.files.join(", ")}</div>
                        ) : null}
                      </details>
                    ) : null}
                  </div>
                ))
              ) : (
                <p className="muted">No messages in this conversation yet.</p>
              )}
            </div>
          </section>
          <section className="panel">
            {alert ? <Alert>{alert}</Alert> : null}
            {provider === "chatgpt-account" &&
            planUseUnavailable(diagnostic) ? (
              <p>
                ChatGPT plan use isn’t available for this app or account. LockIn
                will not send this request through a paid API.
              </p>
            ) : null}
            {provider === "chatgpt-account" && diagnosticState !== "idle" ? (
              <section className="diagnostic" aria-label="Reply diagnostics">
                <details>
                  <summary>Reply diagnostics</summary>
                  <p className="muted">
                    Known labels and counts from the last ChatGPT reply. The
                    question, the reply, the model, the request id, and account
                    credentials are not included.
                  </p>
                  {diagnosticState === "ready" && diagnostic ? (
                    <dl>
                      <div>
                        <dt>HTTP status</dt>
                        <dd>{diagnosticValue(diagnostic.http_status)}</dd>
                      </div>
                      <div>
                        <dt>Content type</dt>
                        <dd>{diagnosticValue(diagnostic.content_type)}</dd>
                      </div>
                      <div>
                        <dt>Bytes</dt>
                        <dd>{diagnostic.bytes}</dd>
                      </div>
                      <div>
                        <dt>Completed</dt>
                        <dd>{diagnostic.completed ? "Yes" : "No"}</dd>
                      </div>
                      <div>
                        <dt>Provider code</dt>
                        <dd>{diagnosticValue(diagnostic.provider_code)}</dd>
                      </div>
                      <div>
                        <dt>LockIn code</dt>
                        <dd>{diagnosticValue(diagnostic.code)}</dd>
                      </div>
                      <div>
                        <dt>Events</dt>
                        <dd>
                          {Object.keys(diagnostic.events).length
                            ? Object.entries(diagnostic.events)
                                .map(([name, count]) => `${name}: ${count}`)
                                .join(", ")
                            : "None recorded"}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p>
                      {diagnosticState === "unavailable"
                        ? "The diagnostic could not be read."
                        : "No diagnostic is available for this reply."}
                    </p>
                  )}
                </details>
                {diagnostic ? (
                  <Button onClick={() => void copyDiagnostic()}>
                    Copy Diagnostics
                  </Button>
                ) : null}
                {copied ? (
                  <p role="status">Copied sanitized diagnostics.</p>
                ) : null}
              </section>
            ) : null}
            <div className="cluster">
              <label className="field">
                Provider
                <select
                  aria-label="Provider"
                  value={provider}
                  onChange={(event) =>
                    chooseProvider(event.target.value as TutorProvider)
                  }
                >
                  {accountReady ? (
                    <option value="chatgpt-account">ChatGPT Account</option>
                  ) : null}
                  {providerList.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              {provider === "chatgpt-account" ? (
                <label className="field">
                  Model
                  <select
                    aria-label="Model"
                    value={
                      accountModels.some((item) => item.slug === model)
                        ? model
                        : ""
                    }
                    onChange={(event) => setModel(event.target.value)}
                  >
                    {accountModels.length ? null : (
                      <option value="">No models returned</option>
                    )}
                    {accountModels.map((item) => (
                      <option key={item.slug} value={item.slug}>
                        {item.display_name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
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
                    {info?.examples.map((example) => (
                      <option key={example} value={example} />
                    ))}
                  </datalist>
                </Field>
              )}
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
                hint={info?.hint}
              >
                <input
                  id="tutor-endpoint"
                  type="url"
                  value={endpoint}
                  onChange={(event) => setEndpoint(event.target.value)}
                />
              </Field>
            ) : (
              <p className="muted">
                {provider === "chatgpt-account"
                  ? "Uses the connected ChatGPT account. No API key, rate, or spending limit applies. A plan limit stays on this account."
                  : info?.hint}
              </p>
            )}
            {provider === "chatgpt-account" && modelsError ? (
              <Alert>{modelsError}</Alert>
            ) : null}
            <fieldset>
              <legend>Assessment status</legend>
              {(
                [
                  ["unsure", "I’m not sure"],
                  ["clear", "Not an active test or quiz"],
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
                disabled={sending}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <section aria-label="Text that will be sent">
              <h3>Text that will be sent</h3>
              {outbound.state === "ready" ? (
                <>
                  <div className="message">{outbound.text}</div>
                  <p className="muted">
                    {outbound.bytes} / {TUTOR_MAX_BYTES} bytes.
                    {outbound.tooLarge
                      ? " This is over the desktop limit, so Send will not deliver it."
                      : ""}
                  </p>
                </>
              ) : outbound.state === "empty" ? (
                <p className="muted">
                  Write a question or attach a file to build the text.
                </p>
              ) : (
                <p className="muted">
                  The exact text appears here after you choose “Not an active
                  test or quiz”. It includes your request and any class,
                  assignment, or files you selected. Read it before checking the
                  box.
                </p>
              )}
            </section>
            <label className="cluster">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              Send only the text shown under “Text that will be sent”, including
              attachments I checked.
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

function conversationContext(
  course: string | undefined,
  assignment: string | undefined,
  files: string[],
): TutorContext | undefined {
  if (!course && !assignment && files.length === 0) return undefined;
  return {
    ...(course ? { course } : {}),
    ...(assignment ? { assignment } : {}),
    files,
  };
}

function describeOutbound(input: {
  note: string;
  activeAssessment: boolean | null;
  course: Parameters<typeof tutorMessage>[0]["course"];
  assignmentId: string | null;
  attachments: { name: string; text: string }[];
}) {
  if (input.activeAssessment !== false) {
    return { state: "hidden" as const };
  }
  try {
    const message = tutorMessage({
      note: input.note,
      consent: true,
      activeAssessment: input.activeAssessment,
      course: input.course,
      assignmentId: input.assignmentId,
      attachments: input.attachments,
    });
    return {
      state: "ready" as const,
      text: message.text,
      bytes: message.bytes,
      tooLarge: message.tooLarge,
      activeAssessment: input.activeAssessment,
    };
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "EMPTY_MESSAGE") return { state: "empty" as const };
    if (
      code === "ACTIVE_ASSESSMENT" ||
      code === "CONSENT_REQUIRED" ||
      code === "INVALID_COURSE"
    ) {
      return { state: "error" as const, code };
    }
    return { state: "error" as const, code: "IPC_FAILURE" };
  }
}
