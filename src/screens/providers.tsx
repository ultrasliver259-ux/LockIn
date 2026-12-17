import { useEffect, useState } from "react";
import { explain, type ProviderId } from "../model/errors.ts";
import {
  buildRoute,
  dollarsToMicros,
  microsToDollarInput,
  providerInfo,
  providerList,
  ratePerThousand,
  validateSettings,
} from "../model/providers.ts";
import { useSession } from "../session.tsx";
import { Alert, Button, Field, PageTitle, Pill } from "../ui/primitives.tsx";

function money(micros: number) {
  const sign = micros < 0 ? "-" : "";
  const abs = Math.abs(micros);
  const whole = Math.trunc(abs / 1_000_000);
  const fraction = String(abs % 1_000_000)
    .padStart(6, "0")
    .replace(/0+$/, "");
  return fraction ? `${sign}$${whole}.${fraction}` : `${sign}$${whole}`;
}

export function Providers() {
  const session = useSession();
  const [provider, setProvider] = useState<ProviderId>("openai");
  const [endpoint, setEndpoint] = useState("");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [rate, setRate] = useState("3");
  const [limit, setLimit] = useState("5");
  const [reminder, setReminder] = useState(
    session.prefs.monthlyReminderUsd === null
      ? ""
      : String(session.prefs.monthlyReminderUsd),
  );
  const [draft, setDraft] = useState("");
  const [presence, setPresence] = useState<string>(
    "Key status is available in the desktop app.",
  );
  const [alert, setAlert] = useState<string | null>(null);
  const [probe, setProbe] = useState<string | null>(null);
  const [releaseId, setReleaseId] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const info = providerInfo(provider);
  const route = buildRoute(provider, endpoint);

  useEffect(() => {
    const next = buildRoute(provider, endpoint);
    if (session.shell !== "desktop" || !next.ok) {
      setPresence(
        session.shell === "desktop"
          ? "Enter a valid route before checking for a key."
          : "Key status is available in the desktop app.",
      );
      return;
    }
    let live = true;
    void session.credential(next.route).then((result) => {
      if (!live) return;
      if (!result.ok) {
        setPresence(explain(result.code, provider).detail);
        return;
      }
      setPresence(
        provider === "ollama"
          ? "No key is stored. Ollama’s hasKey result stays false even when the local server is running."
          : result.value
            ? "A key is stored in the OS credential store. LockIn cannot display it."
            : "No key is stored.",
      );
    });
    return () => {
      live = false;
    };
  }, [session.shell, session.credential, provider, endpoint]);

  async function saveSettings() {
    setAlert(null);
    if (!route.ok) {
      setAlert(route.detail);
      return;
    }
    const parsedRate = Number(rate);
    const parsedLimit = dollarsToMicros(limit);
    const problem = validateSettings({
      provider,
      model,
      rate: Number.isInteger(parsedRate) ? parsedRate : null,
      limit: parsedLimit,
    });
    if (problem || session.shell !== "desktop") {
      setAlert(problem ?? explain("DESKTOP_ONLY").detail);
      return;
    }
    const result = await session.writeSettings(route.route, model.trim(), {
      limit_micros: parsedLimit ?? 0,
      micros_per_token: parsedRate,
    });
    setAlert(
      result.ok
        ? "Rate and lifetime ceiling saved on this device."
        : explain(result.code, provider).detail,
    );
  }

  async function saveKey() {
    if (!route.ok || provider === "ollama") return;
    const key = draft;
    const result = await session.storeKey(route.route, key.trim() ? key : null);
    if (result.ok) setDraft("");
    setAlert(
      result.ok
        ? "Credential store updated."
        : explain(result.code, provider).detail,
    );
    if (result.ok) {
      setPresence(
        key.trim()
          ? "A key is stored in the OS credential store. LockIn cannot display it."
          : "No key is stored.",
      );
    }
  }

  async function probeConnection() {
    setProbe(null);
    if (session.shell !== "desktop") {
      setProbe(explain("DESKTOP_ONLY").detail);
      return;
    }
    if (!route.ok) {
      setProbe(route.detail);
      return;
    }
    const settings = await session.readSettings(route.route, model.trim());
    if (!settings.ok) {
      setProbe(explain(settings.code, provider).detail);
      return;
    }
    const problem = validateSettings({
      provider,
      model,
      rate: settings.value.micros_per_token,
      limit: settings.value.limit_micros,
    });
    if (problem) {
      setProbe(problem);
      return;
    }
    if (provider !== "ollama") {
      const key = await session.credential(route.route);
      if (!key.ok || !key.value) {
        setProbe(explain("CREDENTIAL_UNAVAILABLE", provider).detail);
        return;
      }
    }
    const result = await session.ask({
      route: route.route,
      model: model.trim(),
      mode: "tutor",
      text: "Reply with the single word ready.",
      active_assessment: false,
    });
    setProbe(result.ok ? result.value : explain(result.code, provider).detail);
  }

  return (
    <>
      <PageTitle
        title="Providers"
        lede="Keys stay in the operating system credential store. The lifetime ceiling is shared by every provider. A monthly figure on this page is only a reminder."
      />
      <div className="split aside">
        <div className="stack">
          {providerList.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`button ${item.id === provider ? "primary" : "quiet"}`}
              aria-pressed={item.id === provider}
              onClick={() => {
                setProvider(item.id);
                setModel(item.examples[0] ?? "");
                setAlert(null);
                setProbe(null);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="stack">
          {alert ? <Alert>{alert}</Alert> : null}
          <section className="panel stack">
            <div className="spread">
              <h2>{info.label}</h2>
              <Pill tone="info">
                {info.auth.includes("official-account")
                  ? "API key available"
                  : "Configured here"}
              </Pill>
            </div>
            <p>{info.hint}</p>
            <h3>Authentication methods</h3>
            <ul>
              <li>
                API key:{" "}
                {info.auth.includes("api-key")
                  ? "available for this provider"
                  : "not used"}
              </li>
              <li>
                Official account authorization:{" "}
                {info.id === "openai"
                  ? "unavailable, under investigation"
                  : "not offered"}
              </li>
              <li>
                Local model endpoint:{" "}
                {info.id === "ollama"
                  ? "available at 127.0.0.1 port 11434"
                  : info.id === "custom"
                    ? "HTTPS endpoint only. Arbitrary HTTP loopback is not supported."
                    : "not offered"}
              </li>
            </ul>
            {info.id === "custom" ? (
              <Field id="endpoint" label="HTTPS endpoint">
                <input
                  id="endpoint"
                  type="url"
                  value={endpoint}
                  onChange={(event) => setEndpoint(event.target.value)}
                  autoComplete="off"
                />
              </Field>
            ) : null}
            <Field
              id="settings-model"
              label="Model"
              hint="Example names can be replaced. Availability depends on your account."
            >
              <input
                id="settings-model"
                aria-label="Settings model"
                value={model}
                onChange={(event) => setModel(event.target.value)}
              />
            </Field>
            <Field
              id="rate"
              label="Microdollars per token"
              hint={
                Number.isInteger(Number(rate))
                  ? `About $${ratePerThousand(Number(rate)).toFixed(6)} per 1,000 tokens. Round up to the higher of the input and output price.`
                  : "Use a whole number."
              }
            >
              <input
                id="rate"
                inputMode="numeric"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
              />
            </Field>
            <Field
              id="limit"
              label="Lifetime ceiling, in dollars"
              hint="Shared by every provider. Saving replaces the stored ceiling. This is not the provider’s invoice."
            >
              <input
                id="limit"
                inputMode="decimal"
                value={limit}
                onChange={(event) => setLimit(event.target.value)}
              />
            </Field>
            <div className="cluster">
              <Button
                variant="primary"
                onClick={() => void saveSettings()}
                disabled={session.shell !== "desktop"}
              >
                Save rate and ceiling
              </Button>
              <Button
                disabled={session.shell !== "desktop"}
                onClick={async () => {
                  if (!route.ok) {
                    setAlert(route.detail);
                    return;
                  }
                  const result = await session.readSettings(
                    route.route,
                    model.trim(),
                  );
                  if (!result.ok) {
                    setAlert(explain(result.code, provider).detail);
                    return;
                  }
                  setRate(String(result.value.micros_per_token));
                  setLimit(microsToDollarInput(result.value.limit_micros));
                }}
              >
                Load saved settings
              </Button>
            </div>
            {info.key ? (
              <Field
                id="api-key"
                label="API key"
                hint="Masked. Cleared from this form after a successful save. Never written to preferences."
              >
                <input
                  id="api-key"
                  aria-label="API key"
                  type="password"
                  name="lockin-provider-key"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </Field>
            ) : null}
            <p>{presence}</p>
            {info.key ? (
              <div className="cluster">
                <Button
                  onClick={() => void saveKey()}
                  disabled={session.shell !== "desktop" || !draft.trim()}
                >
                  Save key
                </Button>
                <Button
                  variant="danger"
                  onClick={async () => {
                    if (!route.ok) return;
                    setDraft("");
                    const result = await session.storeKey(route.route, null);
                    setAlert(
                      result.ok
                        ? "Key removed from the credential store."
                        : explain(result.code, provider).detail,
                    );
                    if (result.ok) setPresence("No key is stored.");
                  }}
                  disabled={session.shell !== "desktop"}
                >
                  Remove key
                </Button>
              </div>
            ) : null}
          </section>
          {provider === "openai" ? <ChatGptPanel /> : null}
          <section className="panel stack">
            <h2>Connection test</h2>
            <p>
              This sends the sentence “Reply with the single word ready.” It
              reserves budget at the saved rate. LockIn will not retry if the
              result is uncertain.
            </p>
            <Button
              onClick={() => void probeConnection()}
              disabled={session.shell !== "desktop"}
            >
              Send a connection probe
            </Button>
            {probe ? <p className="message">{probe}</p> : null}
          </section>
          <section className="panel stack">
            <h2>Usage</h2>
            {session.shell === "desktop" && session.usage ? (
              <>
                <p>Cumulative tokens: {session.usage.tokens}</p>
                <p>Estimated spend: {money(session.usage.micros)}</p>
                <p>Unconfirmed reservations: {session.usage.unconfirmed}</p>
              </>
            ) : (
              <p>
                Usage statistics are recorded in the desktop app. This preview
                has no ledger.
              </p>
            )}
            <p className="muted">
              usage() is global and cumulative. Per-provider and monthly totals
              are not available.
            </p>
            <Field
              id="monthly"
              label="Monthly spending reminder, in dollars"
              hint="Saved on this device only. It does not block requests and it is not compared with lifetime usage."
            >
              <input
                id="monthly"
                inputMode="decimal"
                value={reminder}
                onChange={(event) => setReminder(event.target.value)}
              />
            </Field>
            <Button
              onClick={() => {
                if (reminder.trim() === "") {
                  session.updatePrefs({ monthlyReminderUsd: null });
                  setAlert("Monthly reminder cleared. It was never a limit.");
                  return;
                }
                const value = Number(reminder);
                if (!Number.isFinite(value) || value < 0) {
                  setAlert("Enter a non-negative reminder amount.");
                  return;
                }
                session.updatePrefs({ monthlyReminderUsd: value });
                setAlert(
                  "Reminder saved on this device. Astra still needs a monthly ledger before it can be enforced.",
                );
              }}
            >
              Save reminder
            </Button>
            {session.pending.length ? (
              <div className="stack">
                <h3>Unconfirmed reservations</h3>
                {session.pending.map((row) => (
                  <article key={row.id} className="stack">
                    <p>
                      {row.provider} · {row.model} · {money(row.micros)} ·{" "}
                      {new Date(row.created * 1000).toLocaleString()}
                    </p>
                    <label className="cluster">
                      <input
                        type="checkbox"
                        checked={releaseId === row.id && confirmed}
                        onChange={(event) => {
                          setReleaseId(row.id);
                          setConfirmed(event.target.checked);
                        }}
                      />
                      I checked the provider and this reservation was not
                      billed.
                    </label>
                    <Button
                      disabled={
                        session.shell !== "desktop" ||
                        !(releaseId === row.id && confirmed)
                      }
                      onClick={async () => {
                        const result = await session.release(row.id);
                        setConfirmed(false);
                        setAlert(
                          !result.ok
                            ? explain(result.code).detail
                            : result.value
                              ? "Reservation released."
                              : "It was not released. It may be newer than two minutes or already settled.",
                        );
                      }}
                    >
                      Release reservation
                    </Button>
                  </article>
                ))}
              </div>
            ) : (
              <p className="muted">
                No reservations older than two minutes are waiting.
              </p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function ChatGptPanel() {
  return (
    <section
      className="panel stack"
      role="region"
      aria-label="Sign in with ChatGPT"
    >
      <div className="spread">
        <h2>Sign in with ChatGPT</h2>
        <Pill tone="warning">Under investigation</Pill>
      </div>
      <p>
        Official account authorization is unavailable. Claude is checking
        whether a ChatGPT subscription can be used without an API key. This
        panel does not start a login, and LockIn will not ask for a ChatGPT
        password.
      </p>
      <h3>What a confirmed connection would show</h3>
      <ul>
        <li>Account status, without a password field</li>
        <li>Models that account is allowed to use</li>
        <li>Usage reported for that authorization</li>
        <li>
          Permission to send the tutoring text you approve, and nothing else
        </li>
      </ul>
      <p className="muted">
        Current status: not connected. No account session is stored.
      </p>
      <Button disabled>Disconnect</Button>
    </section>
  );
}
