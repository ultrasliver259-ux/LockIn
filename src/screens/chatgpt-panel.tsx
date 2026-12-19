import { useEffect, useState } from "react";
import { gateway, shellKind } from "../data/gateway.ts";
import type { ChatGptModel, ChatGptStatus } from "../ipc.ts";
import { Dialog } from "../ui/dialog.tsx";
import { Alert, Button, Pill } from "../ui/primitives.tsx";

const disconnected: ChatGptStatus = {
  connected: false,
  planUsageGranted: false,
};

const corruptRegistration = "CHATGPT_REGISTRATION_CORRUPT";

const messages: Partial<Record<string, string>> = {
  [corruptRegistration]: "LockIn could not read the saved ChatGPT connection.",
  CHATGPT_RECOVERY_NOT_NEEDED:
    "The saved ChatGPT connection changed. Check its status before trying again.",
  CREDENTIAL_UNAVAILABLE:
    "LockIn could not access the operating system’s credential store.",
  CHATGPT_AUTH_FAILED:
    "ChatGPT sign-in could not be completed. Try again from LockIn.",
  CHATGPT_AUTH_TIMEOUT: "Sign-in timed out. Start again when you are ready.",
  CHATGPT_BROWSER_FAILED: "LockIn could not open your system browser.",
  CHATGPT_REAUTH_REQUIRED:
    "Your session expired or was revoked. Sign in again.",
  CHATGPT_CONSENT_DECLINED:
    "ChatGPT plan access was declined. You can try again if you want to grant access.",
  CHATGPT_SESSION_BUSY:
    "Another LockIn instance is using this ChatGPT connection. Close that instance and check again.",
  PLAN_INELIGIBLE:
    "This ChatGPT account or workspace is ineligible for plan usage.",
  PLAN_LIMIT:
    "This app reached a ChatGPT plan limit. Check Settings → Usage in ChatGPT.",
  PLAN_RATE_LIMITED:
    "ChatGPT is limiting requests. Wait before checking again.",
  PLAN_USAGE_UNAVAILABLE:
    "ChatGPT could not check your plan usage. Try again later.",
};

function describe(code: string) {
  return (
    messages[code] ?? "The connection request failed. Try again from LockIn."
  );
}

export function ChatGptPanel() {
  const desktop = shellKind() === "desktop";
  const [status, setStatus] = useState<ChatGptStatus | null>(null);
  const [eligible, setEligible] = useState(false);
  const [consent, setConsent] = useState(false);
  const [models, setModels] = useState<ChatGptModel[] | null>(null);
  const [action, setAction] = useState<
    "checking" | "connecting" | "models" | "disconnecting" | null
  >(desktop ? "checking" : null);
  const [error, setError] = useState<string | null>(null);
  const [canRecover, setCanRecover] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let current = true;
    void gateway.chatGptStatus().then((result) => {
      if (!current) return;
      setCanRecover(!result.ok && result.code === corruptRegistration);
      if (result.ok) setStatus(result.value);
      else setError(describe(result.code));
      setAction(null);
    });
    return () => {
      current = false;
    };
  }, [desktop]);

  async function refreshStatus() {
    setAction("checking");
    setError(null);
    setNotice(null);
    const result = await gateway.chatGptStatus();
    setCanRecover(!result.ok && result.code === corruptRegistration);
    if (result.ok) setStatus(result.value);
    else {
      setStatus(null);
      setError(describe(result.code));
    }
    setAction(null);
  }

  async function connect() {
    if (!eligible || !consent || action) return;
    setAction("connecting");
    setError(null);
    setNotice(null);
    const result = await gateway.connectChatGpt(eligible && consent);
    setError(null);
    setEligible(false);
    setConsent(false);
    if (result.ok) setStatus(result.value);
    else if (result.code === "CHATGPT_AUTH_CANCELLED")
      setNotice("Sign-in canceled. You can close the browser tab.");
    else {
      if (result.code === corruptRegistration) {
        setCanRecover(true);
        setStatus(null);
      }
      setError(describe(result.code));
    }
    setAction(null);
  }

  async function cancelConnect() {
    const result = await gateway.cancelChatGptConnect();
    if (!result.ok) setError(describe(result.code));
    else if (!result.value)
      setError(
        "There is no pending browser callback to cancel. Check the sign-in status before retrying.",
      );
  }

  async function disconnect(clearCorrupt = false) {
    setConfirmClear(false);
    setAction("disconnecting");
    setError(null);
    setNotice(null);
    const result = await gateway.disconnectChatGpt(clearCorrupt);
    if (result.ok) {
      setCanRecover(false);
      setStatus(disconnected);
      setModels(null);
      if (clearCorrupt) {
        setNotice(
          "Local access was cleared. To remove access in ChatGPT, go to Settings → Security.",
        );
      } else {
        setNotice(
          result.value
            ? "Disconnected from ChatGPT."
            : "Local access was cleared. Check Settings → Security in ChatGPT to confirm remote disconnection.",
        );
      }
    } else {
      if (result.code === corruptRegistration) {
        setCanRecover(true);
        setStatus(null);
      } else if (result.code === "CHATGPT_RECOVERY_NOT_NEEDED") {
        setCanRecover(false);
      }
      setError(describe(result.code));
    }
    setAction(null);
  }

  async function loadModels() {
    setAction("models");
    setError(null);
    setNotice(null);
    setModels(null);
    const result = await gateway.chatGptModels();
    if (result.ok) setModels(result.value);
    else {
      if (result.code === "CHATGPT_REAUTH_REQUIRED") setStatus(disconnected);
      setError(describe(result.code));
    }
    setAction(null);
  }

  const connected = status?.connected === true;
  const planReady = connected && status.planUsageGranted;
  return (
    <section
      className="panel stack"
      role="region"
      aria-label="Sign in with ChatGPT"
      aria-busy={action !== null}
    >
      <div className="spread">
        <h2>Sign in with ChatGPT</h2>
        <Pill tone={connected ? "ok" : "warning"}>
          {!desktop
            ? "Desktop only"
            : connected
              ? "Connected"
              : status
                ? "Disconnected"
                : "Status unavailable"}
        </Pill>
      </div>
      <p>
        Sign in through OpenAI in your system browser. LockIn will not ask for a
        ChatGPT password.
      </p>
      {!desktop ? (
        <p>Open the LockIn desktop app to connect an account.</p>
      ) : (
        <>
          <p>
            OpenAI shares your account identity and grants access to eligible
            plan usage. LockIn keeps the connection on this device and stores
            the refresh token in your operating system’s credential store. Plan
            requests use your ChatGPT allowance or credits. Connecting sends no
            coursework. When this account is connected, Tutor lists it as
            ChatGPT Account and streams that route. A used-up plan allowance
            stays on the account.
          </p>
          {status && !connected ? (
            <fieldset className="stack" disabled={action !== null}>
              <legend>Before connecting</legend>
              <label className="cluster">
                <input
                  type="checkbox"
                  checked={eligible}
                  onChange={(event) => setEligible(event.target.checked)}
                />
                I am at least 13 and meet the applicable age and digital consent
                requirements in my country. If I’m under 18, I have permission
                from a parent or legal guardian.
              </label>
              <label className="cluster">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                I agree to connect my ChatGPT account and authorize eligible
                plan usage in LockIn.
              </label>
              <Button
                onClick={() => void connect()}
                disabled={!eligible || !consent || action !== null}
              >
                Continue with ChatGPT
              </Button>
            </fieldset>
          ) : null}
          {connected ? (
            <div className="cluster">
              {planReady ? (
                <Button
                  onClick={() => void loadModels()}
                  disabled={action !== null}
                >
                  Check available models
                </Button>
              ) : (
                <p>Plan usage is unavailable for this connection.</p>
              )}
              <Button
                onClick={() => void disconnect()}
                disabled={action !== null}
              >
                Disconnect
              </Button>
            </div>
          ) : null}
          {canRecover && action === null ? (
            <Button variant="danger" onClick={() => setConfirmClear(true)}>
              Clear saved ChatGPT connection
            </Button>
          ) : null}
          {status === null && action === null ? (
            <Button onClick={() => void refreshStatus()}>
              Check connection status
            </Button>
          ) : null}
          {models ? (
            models.length ? (
              <div>
                <h3>Available ChatGPT models</h3>
                <ul>
                  {models.map((model) => (
                    <li key={model.slug}>{model.display_name}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>ChatGPT returned no available models for this account.</p>
            )
          ) : null}
        </>
      )}
      {action === "connecting" ? (
        <Button onClick={() => void cancelConnect()}>Cancel sign-in</Button>
      ) : null}
      <p role="status">
        {action === "connecting"
          ? "Complete sign-in in your system browser."
          : action === "checking"
            ? "Checking the local connection."
            : action === "models"
              ? "Checking model availability."
              : action === "disconnecting"
                ? "Disconnecting from ChatGPT."
                : notice}
      </p>
      {error ? <Alert>{error}</Alert> : null}
      {confirmClear ? (
        <Dialog
          title="Clear saved ChatGPT connection?"
          onClose={() => setConfirmClear(false)}
        >
          <p>
            This removes the unreadable connection from this device. Check
            Settings → Security in ChatGPT to remove access there.
          </p>
          <div className="cluster">
            <Button onClick={() => setConfirmClear(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void disconnect(true)}>
              Clear connection
            </Button>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}
