import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function useSample(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Use the sample desk" }).click();
}

test("appearance, palette, and navigation stay reachable", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Switch appearance" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Use the sample desk" }).click();
  await page.getByRole("button", { name: "Collapse navigation" }).click();
  await expect(
    page.getByRole("navigation", { name: "Primary" }),
  ).toHaveAttribute("data-collapsed", "true");
  await expect(page.getByRole("link", { name: "Assignments" })).toBeVisible();
  await page.keyboard.press("Control+K");
  await page.getByLabel("Search commands").fill("grade");
  await page.getByRole("option", { name: /Gradebook/ }).click();
  await expect(
    page.getByRole("heading", { name: "Gradebook", level: 1 }),
  ).toBeVisible();
});

test("assignment filters separate missing work and extra credit", async ({
  page,
}) => {
  await useSample(page);
  await page.goto("/#/assignments");
  await page.getByRole("button", { name: "Missing", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Graphing lines" }),
  ).toBeVisible();
  await page.getByLabel("Class").selectOption({ label: "Biology" });
  await expect(
    page.getByRole("heading", { name: "Enzyme worksheet" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Graphing lines" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Extra credit" }).click();
  await expect(
    page.getByRole("heading", { name: "Science fair reflection" }),
  ).toBeVisible();
});

test("school sync stays unavailable and JSON can be previewed", async ({
  page,
}) => {
  await useSample(page);
  await page.goto("/#/schools");
  await expect(
    page.getByText("Automatic synchronization is not available"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Import file" }).first(),
  ).toBeDisabled();
  await page.getByLabel("Normalized JSON file").setInputFiles({
    name: "courses.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        {
          id: "json:sample",
          title: "Sample course",
          credits: 1,
          weights: { work: 1 },
          assignments: [
            {
              id: "task",
              title: "Sample task",
              category: "work",
              due: null,
              possible: 10,
              status: "pending",
            },
          ],
        },
      ]),
    ),
  });
  await expect(page.getByText("No saved course uses these ids.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save import" }),
  ).toBeDisabled();
  await page.getByLabel("Normalized JSON file").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await expect(page.getByRole("alert").last()).toContainText(
    "could not be parsed",
  );
});

test("a second file clears the previous preview before it is read", async ({
  page,
}) => {
  await useSample(page);
  await page.goto("/#/schools");
  const file = {
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify([
        {
          id: "json:old",
          title: "Old course",
          credits: 1,
          weights: { work: 1 },
          assignments: [
            {
              id: "task",
              title: "Old task",
              category: "work",
              due: null,
              possible: 10,
              status: "pending",
            },
          ],
        },
      ]),
    ),
  };
  await page.getByLabel("Normalized JSON file").setInputFiles({
    ...file,
    name: "old.json",
  });
  await expect(page.getByText("Old course")).toBeVisible();
  await page.evaluate(() => {
    const original = File.prototype.text;
    let release: (() => void) | undefined;
    (
      window as Window & { __releaseImportRead?: () => void }
    ).__releaseImportRead = () => release?.();
    File.prototype.text = function () {
      const pending = original.call(this);
      return new Promise((resolve, reject) => {
        release = () => {
          pending.then(resolve, reject);
        };
      });
    };
  });
  await page.getByLabel("Normalized JSON file").setInputFiles({
    ...file,
    name: "new.json",
    buffer: Buffer.from(
      JSON.stringify([
        {
          id: "json:new",
          title: "New course",
          credits: 1,
          weights: { work: 1 },
          assignments: [
            {
              id: "task",
              title: "New task",
              category: "work",
              due: null,
              possible: 10,
              status: "pending",
            },
          ],
        },
      ]),
    ),
  });
  await expect(page.getByText("Old course")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save import" })).toHaveCount(
    0,
  );
  await expect(page.getByText("Reading the selected file.")).toBeVisible();
  await page.evaluate(() => {
    (
      window as Window & { __releaseImportRead?: () => void }
    ).__releaseImportRead?.();
  });
  await expect(page.getByText("New course")).toBeVisible();
  await expect(page.getByText("Old course")).toHaveCount(0);
});

test("browser preview cannot connect ChatGPT or collect a password", async ({
  page,
}) => {
  await useSample(page);
  await page.goto("/#/providers");
  const panel = page.getByRole("region", { name: "Sign in with ChatGPT" });
  await expect(panel).toContainText("Desktop only");
  await expect(panel).toContainText("will not ask for a ChatGPT password");
  await expect(panel.locator("input[type=password]")).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Continue with ChatGPT" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("API key")).toHaveAttribute("type", "password");
  await expect(page.getByLabel("API key")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Send a connection probe" }),
  ).toBeDisabled();
});

test("desktop ChatGPT connection requires consent and supports cancellation and disconnect", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    let cancelSignIn: (() => void) | undefined;
    const app = window as unknown as {
      isTauri: boolean;
      chatGptCalls: typeof calls;
      finishChatGptSignIn: () => void;
      __TAURI_INTERNALS__: {
        invoke: (
          command: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      };
    };
    app.isTauri = true;
    app.chatGptCalls = calls;
    localStorage.setItem(
      "lockin.preferences.v1",
      JSON.stringify({ onboarded: true, desk: "saved" }),
    );
    app.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        calls.push({ command, args });
        switch (command) {
          case "chatgpt_status":
            return { connected: false, planUsageGranted: false };
          case "chatgpt_connect":
            return new Promise((resolve, reject) => {
              cancelSignIn = () => reject("CHATGPT_AUTH_CANCELLED");
              app.finishChatGptSignIn = () =>
                resolve({ connected: true, planUsageGranted: true });
            });
          case "chatgpt_cancel_connect":
            cancelSignIn?.();
            return true;
          case "chatgpt_models":
            return [{ slug: "mock-model", display_name: "Fixture model" }];
          case "chatgpt_disconnect":
            return false;
          case "has_key":
            return false;
          case "usage":
            return { tokens: 0, micros: 0, unconfirmed: 0 };
          default:
            return [];
        }
      },
    };
  });
  await page.goto("/#/providers");
  const panel = page.getByRole("region", { name: "Sign in with ChatGPT" });
  const connect = panel.getByRole("button", { name: "Continue with ChatGPT" });
  await expect(connect).toBeDisabled();
  await panel.getByRole("checkbox", { name: /at least 13/ }).check();
  await expect(connect).toBeDisabled();
  await panel
    .getByRole("checkbox", { name: /authorize eligible plan usage/ })
    .check();
  await connect.click();
  await expect(panel.getByRole("status")).toHaveText(
    "Complete sign-in in your system browser.",
  );
  await panel.getByRole("button", { name: "Cancel sign-in" }).click();
  await expect(panel.getByRole("status")).toContainText("Sign-in canceled");
  await expect(connect).toBeDisabled();
  await panel.getByRole("checkbox", { name: /at least 13/ }).check();
  await panel
    .getByRole("checkbox", { name: /authorize eligible plan usage/ })
    .check();
  await connect.click();
  await expect(panel.getByRole("status")).toHaveText(
    "Complete sign-in in your system browser.",
  );
  await page.evaluate(() =>
    (
      window as unknown as { finishChatGptSignIn: () => void }
    ).finishChatGptSignIn(),
  );
  await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Check available models" }).click();
  await expect(panel.getByText("Fixture model")).toBeVisible();
  await panel.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Local access was cleared",
  );
  await expect(panel.getByText("Fixture model")).toHaveCount(0);
  await expect(connect).toBeDisabled();
  const calls = await page.evaluate(
    () =>
      (
        window as unknown as {
          chatGptCalls: { command: string; args: unknown }[];
        }
      ).chatGptCalls,
  );
  expect(calls.filter((call) => call.command.startsWith("chatgpt_"))).toEqual([
    { command: "chatgpt_status", args: {} },
    { command: "chatgpt_connect", args: { eligibleAndConsented: true } },
    { command: "chatgpt_cancel_connect", args: {} },
    { command: "chatgpt_connect", args: { eligibleAndConsented: true } },
    { command: "chatgpt_models", args: {} },
    { command: "chatgpt_disconnect", args: {} },
  ]);
});

test("an unreadable ChatGPT connection requires confirmation before local recovery", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    let registration = "corrupt";
    let clears = 0;
    const app = window as unknown as {
      isTauri: boolean;
      recoveryCalls: typeof calls;
      __TAURI_INTERNALS__: {
        invoke: (
          command: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      };
    };
    app.isTauri = true;
    app.recoveryCalls = calls;
    localStorage.setItem(
      "lockin.preferences.v1",
      JSON.stringify({ onboarded: true, desk: "saved" }),
    );
    app.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        calls.push({ command, args });
        switch (command) {
          case "chatgpt_status":
            if (registration === "corrupt")
              throw "CHATGPT_REGISTRATION_CORRUPT";
            return { connected: false, planUsageGranted: false };
          case "chatgpt_disconnect":
            if (args.clearCorruptRegistration !== true)
              throw "CHATGPT_REGISTRATION_CORRUPT";
            clears += 1;
            if (clears === 1) throw "CREDENTIAL_UNAVAILABLE";
            registration = "missing";
            return false;
          case "has_key":
            return false;
          case "usage":
            return { tokens: 0, micros: 0, unconfirmed: 0 };
          default:
            return [];
        }
      },
    };
  });
  await page.goto("/#/providers");
  const panel = page.getByRole("region", { name: "Sign in with ChatGPT" });
  const recover = panel.getByRole("button", {
    name: "Clear saved ChatGPT connection",
  });
  const dialog = page.getByRole("dialog", {
    name: "Clear saved ChatGPT connection?",
  });
  await expect(panel.getByRole("alert")).toContainText(
    "could not read the saved",
  );
  await recover.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await panel.getByRole("button", { name: "Check connection status" }).click();
  await expect(recover).toBeEnabled();

  await recover.click();
  await dialog.getByRole("button", { name: "Clear connection" }).click();
  await expect(panel.getByRole("alert")).toContainText("credential store");
  await expect(panel.getByRole("status")).not.toContainText(
    "Local access was cleared",
  );

  await recover.click();
  await dialog.getByRole("button", { name: "Clear connection" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Local access was cleared. To remove access in ChatGPT, go to Settings → Security.",
  );
  await expect(panel.getByText("Disconnected", { exact: true })).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Continue with ChatGPT" }),
  ).toBeDisabled();
  const calls = await page.evaluate(
    () =>
      (
        window as unknown as {
          recoveryCalls: { command: string; args: unknown }[];
        }
      ).recoveryCalls,
  );
  expect(calls.filter((call) => call.command.startsWith("chatgpt_"))).toEqual([
    { command: "chatgpt_status", args: {} },
    { command: "chatgpt_status", args: {} },
    { command: "chatgpt_disconnect", args: { clearCorruptRegistration: true } },
    { command: "chatgpt_disconnect", args: { clearCorruptRegistration: true } },
  ]);
});

test("corruption found during sign-in can be recovered only while it remains corrupt", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let repaired = false;
    const app = window as unknown as {
      isTauri: boolean;
      __TAURI_INTERNALS__: {
        invoke: (
          command: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      };
    };
    app.isTauri = true;
    localStorage.setItem(
      "lockin.preferences.v1",
      JSON.stringify({ onboarded: true, desk: "saved" }),
    );
    app.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        switch (command) {
          case "chatgpt_status":
            return { connected: repaired, planUsageGranted: repaired };
          case "chatgpt_connect":
            throw "CHATGPT_REGISTRATION_CORRUPT";
          case "chatgpt_disconnect":
            if (args.clearCorruptRegistration !== true)
              throw "UNEXPECTED_DISCONNECT";
            repaired = true;
            throw "CHATGPT_RECOVERY_NOT_NEEDED";
          case "has_key":
            return false;
          case "usage":
            return { tokens: 0, micros: 0, unconfirmed: 0 };
          default:
            return [];
        }
      },
    };
  });
  await page.goto("/#/providers");
  const panel = page.getByRole("region", { name: "Sign in with ChatGPT" });
  await panel.getByRole("checkbox", { name: /at least 13/ }).check();
  await panel
    .getByRole("checkbox", { name: /authorize eligible plan usage/ })
    .check();
  await panel.getByRole("button", { name: "Continue with ChatGPT" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "could not read the saved",
  );
  const recover = panel.getByRole("button", {
    name: "Clear saved ChatGPT connection",
  });
  await recover.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Clear connection" })
    .click();
  await expect(panel.getByRole("alert")).toContainText("connection changed");
  await expect(panel.getByRole("status")).not.toContainText(
    "Local access was cleared",
  );
  await expect(recover).toHaveCount(0);
  await panel.getByRole("button", { name: "Check connection status" }).click();
  await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
});

test("tutor blocks uncertain requests and keeps flashcards local", async ({
  page,
}) => {
  await useSample(page);
  await page.goto("/#/tutor");
  await expect(
    page.getByText("Usage is recorded in the desktop app"),
  ).toBeVisible();
  await page.getByLabel("Request").fill("Explain slope with a hint.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Uncertain");
  await page.getByRole("radio", { name: "Not an active test or quiz" }).check();
  await page.getByRole("checkbox", { name: /Send only the text/ }).check();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("desktop app");
  await page.getByLabel("Front").fill("What is a slope?");
  await page.getByLabel("Back").fill("Rise over run.");
  await page.getByRole("button", { name: "Add flashcard" }).click();
  await expect(page.getByText("What is a slope?")).toBeVisible();
});

type DesktopMode =
  | "account-stream"
  | "account-limit"
  | "account-incomplete"
  | "account-invalid"
  | "account-invalid-partial"
  | "account-unsupported"
  | "account-markdown"
  | "api";

async function bootDesktopTutor(page: Page, mode: DesktopMode) {
  await page.addInitScript((mode: DesktopMode) => {
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    const app = window as unknown as {
      isTauri: boolean;
      desktopCalls: typeof calls;
      releaseChatGptDelta: () => void;
      __TAURI_INTERNALS__: {
        transformCallback: (callback: (value: unknown) => void) => number;
        unregisterCallback: (id: number) => void;
        invoke: (
          command: string,
          args?: Record<string, unknown>,
        ) => Promise<unknown>;
      };
    };
    app.isTauri = true;
    app.desktopCalls = calls;
    app.releaseChatGptDelta = () => {};
    localStorage.setItem(
      "lockin.preferences.v1",
      JSON.stringify({ onboarded: true, desk: "saved" }),
    );
    const course = {
      id: "json:algebra",
      title: "Algebra II",
      credits: 1,
      weights: { Homework: 1 },
      assignments: [
        {
          id: "hw",
          title: "Graphing lines",
          category: "Homework",
          due: null,
          possible: 10,
          status: "pending",
        },
      ],
    };
    app.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      unregisterCallback: () => {},
      invoke: async (command, args = {}) => {
        const safe: Record<string, unknown> = {};
        for (const key of Object.keys(args)) {
          safe[key] = key === "onText" ? "channel" : args[key];
        }
        calls.push({ command, args: safe });
        switch (command) {
          case "list_courses":
            return [course];
          case "usage":
            return { tokens: 0, micros: 0, unconfirmed: 0 };
          case "pending":
            return [];
          case "chatgpt_status":
            return mode.startsWith("account")
              ? { connected: true, planUsageGranted: true }
              : { connected: false, planUsageGranted: false };
          case "chatgpt_models":
            return [
              { slug: "plan-a", display_name: "Plan A" },
              { slug: "plan-b", display_name: "Plan B" },
            ];
          case "chatgpt_diagnostic":
            return {
              http_status: mode === "account-unsupported" ? 403 : 200,
              content_type:
                mode === "account-invalid" ||
                mode === "account-invalid-partial" ||
                mode === "account-unsupported"
                  ? "application/json"
                  : "text/event-stream",
              events: { "secret reply text": 1, other: 0 },
              bytes: 128,
              completed: false,
              provider_code:
                mode === "account-limit"
                  ? "subscription_sharing_usage_limit_exceeded"
                  : mode === "account-unsupported"
                    ? "subscription_sharing_v2_client_not_enabled"
                    : mode === "account-invalid"
                      ? "sk-proj-abc123"
                      : null,
              code:
                mode === "account-limit"
                  ? "PLAN_LIMIT"
                  : mode === "account-incomplete"
                    ? "PROVIDER_STREAM_INCOMPLETE"
                    : mode === "account-unsupported"
                      ? "PROVIDER_REJECTED"
                      : "INVALID_PROVIDER_STREAM",
              model: "plan-a",
              request_id: "req_abc123",
              prompt: "Explain slope with a hint.",
              reply: "private answer",
              token: "secret-token",
              student: "Real Student",
            };
          case "chatgpt_ask": {
            const deliver = (
              args.onText as { onmessage?: (delta: string) => void } | undefined
            )?.onmessage;
            if (typeof deliver !== "function")
              throw new Error("missing text channel");
            if (mode === "account-limit") throw "PLAN_LIMIT";
            if (mode === "account-unsupported") throw "PROVIDER_REJECTED";
            if (mode === "account-incomplete") {
              deliver("Partial reply");
              throw "PROVIDER_STREAM_INCOMPLETE";
            }
            if (mode === "account-markdown") {
              deliver("## Slope\n\nThe **slope** is \\(m = \\frac{");
              await new Promise<void>((resolve) => {
                app.releaseChatGptDelta = () => resolve();
              });
              deliver(
                [
                  "\\Delta y}{\\Delta x}\\) and *rise over run*.",
                  "",
                  "\\[",
                  "y = mx + b",
                  "\\]",
                  "",
                  "> \\[",
                  "> a^2 + b^2",
                  "> \\]",
                  "",
                  "Indented code:",
                  "",
                  '    print("\\(x\\)")',
                  "",
                  "1. Pick two points",
                  "2. Divide",
                  "",
                  "| x | y |",
                  "| - | - |",
                  "| 1 | 3 |",
                  "",
                  "```python",
                  'print("<b>code</b>")',
                  "```",
                  "",
                  '<img src="x" onerror="window.pwned=1"><script>window.pwned=2</script>',
                  "",
                  "[click me](javascript:window.pwned=3) ![tracker](https://example.com/t.png)",
                  "",
                  "$\\href{javascript:window.pwned=4}{link}$$ and $$\\href{javascript:window.pwned=5}{x}$$ cost $5 and $10.",
                ].join("\n"),
              );
              return null;
            }
            if (mode === "account-invalid") throw "INVALID_PROVIDER_STREAM";
            if (mode === "account-invalid-partial") {
              deliver("Kept words");
              throw "INVALID_PROVIDER_STREAM";
            }
            deliver("Alpha ");
            await new Promise<void>((resolve) => {
              app.releaseChatGptDelta = () => resolve();
            });
            deliver("beta.");
            return null;
          }
          case "settings":
            return {
              limit_micros: 1000,
              micros_per_token:
                (args.route as { provider?: string } | undefined)?.provider ===
                "ollama"
                  ? 0
                  : 2,
            };
          case "ask":
            return `Reply from ${(args.request as { route: { provider: string } }).route.provider}`;
          default:
            return [];
        }
      },
    };
  }, mode);
  await page.goto("/#/tutor");
  await expect(
    page.getByRole("heading", { name: "Tutor", level: 1 }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          window as unknown as { desktopCalls: { command: string }[] }
        ).desktopCalls.some((call) => call.command === "chatgpt_status"),
      ),
    )
    .toBe(true);
}

async function approveTutor(page: Page) {
  await page
    .getByLabel("Assignment", { exact: true })
    .selectOption({ label: "Graphing lines" });
  await page.getByLabel("Request").fill("Explain slope with a hint.");
  await page.getByRole("radio", { name: "Not an active test or quiz" }).check();
  const preview = page.getByRole("region", { name: "Text that will be sent" });
  const consent = page.getByRole("checkbox", { name: /Send only the text/ });
  await expect(consent).not.toBeChecked();
  await expect(preview).toContainText("Explain slope with a hint.");
  await expect(preview).toContainText("LOCKIN_IMPORTED_DATA");
  await expect(preview).toContainText("assignment: Graphing lines");
  await expect(preview).not.toContainText("possible");
  await consent.check();
}

async function recordedCalls(page: Page) {
  return page.evaluate(
    () =>
      (
        window as unknown as {
          desktopCalls: { command: string; args: Record<string, unknown> }[];
        }
      ).desktopCalls,
  );
}

test("ChatGPT account streams discovered models without an API key", async ({
  page,
}) => {
  await bootDesktopTutor(page, "account-stream");
  await expect(
    page.getByRole("option", { name: "ChatGPT Account" }),
  ).toHaveCount(1);
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await expect(page.getByLabel("Model", { exact: true })).toHaveValue("plan-a");
  await expect(page.getByRole("option", { name: "Plan B" })).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Model" })).toHaveCount(0);
  await expect(page.getByLabel("API key")).toHaveCount(0);
  await approveTutor(page);
  const log = page.getByRole("log", { name: "Conversation history" });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log).toContainText("Alpha");
  await expect(log).not.toContainText("beta");
  await expect(log).toContainText("Receiving reply");
  await expect(log).toContainText("Explain slope with a hint.");
  await expect(log).not.toContainText("LOCKIN_");
  await page.evaluate(() =>
    (
      window as unknown as { releaseChatGptDelta: () => void }
    ).releaseChatGptDelta(),
  );
  await expect(log).toContainText("Alpha beta.");
  await expect(log).not.toContainText("Unfinished reply");
  await expect(log).not.toContainText("Receiving reply");
  await expect(log).not.toContainText("LOCKIN_");
  await expect(log.getByText("Included context")).toBeVisible();
  const calls = await recordedCalls(page);
  const ask = calls.filter((call) => call.command === "chatgpt_ask");
  expect(ask).toHaveLength(1);
  const request = ask[0]?.args.request as {
    model: string;
    consent: boolean;
    active_assessment: boolean;
    text: string;
  };
  expect(request.model).toBe("plan-a");
  expect(request.consent).toBe(true);
  expect(request.active_assessment).toBe(false);
  expect(request.text).toContain("Explain slope with a hint.");
  expect(request.text).toContain("assignment: Graphing lines");
  expect(request.text).not.toContain("possible");
  expect(Object.keys(request).sort()).toEqual([
    "active_assessment",
    "consent",
    "mode",
    "model",
    "text",
  ]);
  for (const command of [
    "ask",
    "has_key",
    "set_key",
    "settings",
    "save_settings",
  ]) {
    expect(calls.map((call) => call.command)).not.toContain(command);
  }
  expect(JSON.stringify(calls)).not.toMatch(/sk-|api[_-]?key|bearer|refresh/i);
  expect(calls.map((call) => call.command)).not.toContain("chatgpt_diagnostic");
  await expect(
    page.getByRole("region", { name: "Reply diagnostics" }),
  ).toHaveCount(0);
});

test("an exhausted ChatGPT allowance does not call the paid API", async ({
  page,
}) => {
  await bootDesktopTutor(page, "account-limit");
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await approveTutor(page);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "plan allowance is used up",
  );
  await expect(page.getByRole("alert")).toContainText(
    "will not send this request through a paid API",
  );
  await expect(page.getByLabel("Provider", { exact: true })).toHaveValue(
    "chatgpt-account",
  );
  await expect(page.getByLabel("API key")).toHaveCount(0);
  await expect(page.getByText("Unfinished reply")).toHaveCount(0);
  const calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).toContain("chatgpt_ask");
  for (const command of [
    "ask",
    "has_key",
    "set_key",
    "settings",
    "save_settings",
  ]) {
    expect(calls.map((call) => call.command)).not.toContain(command);
  }
});

test("an incomplete ChatGPT stream stays unfinished", async ({ page }) => {
  await bootDesktopTutor(page, "account-incomplete");
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await approveTutor(page);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation history" });
  await expect(log).toContainText("Partial reply");
  await expect(log).toContainText("Unfinished reply");
  await expect(page.getByRole("alert")).toContainText(
    "ended before the reply was finished",
  );
  await expect(page.getByLabel("Provider", { exact: true })).toHaveValue(
    "chatgpt-account",
  );
  const calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).not.toContain("ask");
});

test("an invalid account stream is not treated as a used-up allowance", async ({
  page,
}) => {
  await bootDesktopTutor(page, "account-invalid");
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await approveTutor(page);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation history" });
  await expect(log).toContainText("Explain slope with a hint.");
  await expect(log).not.toContainText("LOCKIN_");
  await expect(log).not.toContainText("Unfinished reply");
  await expect(log).not.toContainText("Receiving reply");
  await expect(page.getByRole("alert")).toContainText("no complete reply");
  await expect(page.getByRole("alert")).toContainText("paid API");
  await expect(page.getByRole("alert")).not.toContainText(
    "allowance is used up",
  );
  await expect(page.getByLabel("Provider", { exact: true })).toHaveValue(
    "chatgpt-account",
  );
  const calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).toContain("chatgpt_ask");
  expect(calls.map((call) => call.command)).not.toContain("ask");
});

test("an invalid account stream keeps the partial reply unfinished", async ({
  page,
}) => {
  await bootDesktopTutor(page, "account-invalid-partial");
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await approveTutor(page);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation history" });
  await log.getByText("Included context").click();
  await expect(log).toContainText("Assignment: Graphing lines");
  await expect(log).toContainText("Kept words");
  await expect(log).toContainText("Unfinished reply");
  await expect(log).not.toContainText("LOCKIN_");
  await expect(page.getByRole("alert")).toContainText("paid API");
  await expect(page.getByLabel("Provider", { exact: true })).toHaveValue(
    "chatgpt-account",
  );
  const calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).not.toContain("ask");
});

test("API-key and Ollama tutors still use ask", async ({ page }) => {
  await bootDesktopTutor(page, "api");
  await expect(
    page.getByRole("option", { name: "ChatGPT Account" }),
  ).toHaveCount(0);
  await approveTutor(page);
  const consent = page.getByRole("checkbox", { name: /Send only the text/ });
  await page.getByLabel("Provider", { exact: true }).selectOption("ollama");
  await expect(consent).not.toBeChecked();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Check the box");
  expect((await recordedCalls(page)).map((call) => call.command)).not.toContain(
    "ask",
  );
  await consent.check();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation history" });
  await expect(log).toContainText("Reply from ollama");
  await page.getByLabel("Provider", { exact: true }).selectOption("openai");
  await expect(consent).not.toBeChecked();
  await page.getByLabel("Request").fill("Explain slope with a hint.");
  await page.getByRole("radio", { name: "Not an active test or quiz" }).check();
  await consent.check();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log).toContainText("Reply from openai");
  await page.getByLabel("Provider", { exact: true }).selectOption("custom");
  await consent.check();
  await page
    .getByLabel("HTTPS endpoint")
    .fill("https://example.com/v1/chat/completions");
  await expect(consent).not.toBeChecked();
  const calls = await recordedCalls(page);
  const asks = calls.filter((call) => call.command === "ask");
  expect(
    asks.map(
      (call) =>
        (call.args.request as { route: { provider: string } }).route.provider,
    ),
  ).toEqual(["ollama", "openai"]);
  const settings = calls.filter((call) => call.command === "settings");
  expect(
    settings.map((call) => (call.args.route as { provider: string }).provider),
  ).toEqual(["ollama", "openai"]);
  expect(calls.map((call) => call.command)).not.toContain("chatgpt_ask");
  expect(calls.map((call) => call.command)).not.toContain("has_key");
  expect(calls.map((call) => call.command)).not.toContain("set_key");
});

test("Tutor diagnostics stay collapsed and copy only sanitized metadata", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await bootDesktopTutor(page, "account-invalid");
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await approveTutor(page);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("no complete reply");
  const panel = page.getByRole("region", { name: "Reply diagnostics" });
  await expect(panel.getByText("Reply diagnostics")).toBeVisible();
  await expect(panel.getByText("HTTP status")).toBeHidden();
  await panel.getByText("Reply diagnostics").click();
  await expect(panel.getByText("HTTP status")).toBeVisible();
  await expect(panel).toContainText("200");
  await expect(panel).toContainText("application/json");
  await expect(panel).toContainText("INVALID_PROVIDER_STREAM");
  await expect(panel).toContainText("other");
  await expect(panel).not.toContainText("req_abc123");
  await expect(panel).not.toContainText("plan-a");
  await expect(panel).not.toContainText("sk-proj-abc123");
  await expect(panel).not.toContainText("Explain slope");
  await expect(panel).not.toContainText("private answer");
  await expect(panel).not.toContainText("secret-token");
  await expect(panel).not.toContainText("Real Student");
  await expect(panel).not.toContainText("secret reply");
  await page.getByRole("button", { name: "Copy Diagnostics" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Copied sanitized diagnostics",
  );
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const parsed = JSON.parse(copied) as Record<string, unknown>;
  expect(Object.keys(parsed).sort()).toEqual([
    "bytes",
    "code",
    "completed",
    "content_type",
    "events",
    "http_status",
    "provider_code",
  ]);
  expect(parsed.provider_code).toBe("other");
  expect(copied).toContain("INVALID_PROVIDER_STREAM");
  expect(copied).not.toMatch(
    /Explain slope|private answer|secret-token|Real Student|secret reply|req_abc123|plan-a|sk-proj/,
  );
  const calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).toContain("chatgpt_diagnostic");
  expect(calls.map((call) => call.command)).not.toContain("ask");
  expect(JSON.stringify(calls)).not.toMatch(/sk-|api[_-]?key|bearer|refresh/i);
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage })),
  ).not.toMatch(/INVALID_PROVIDER_STREAM|chatgpt_diagnostic/);
});

test("an unsupported ChatGPT client says plan use is unavailable", async ({
  page,
}) => {
  await bootDesktopTutor(page, "account-unsupported");
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await approveTutor(page);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "provider returned a refusal",
  );
  await expect(
    page.getByText(
      "ChatGPT plan use isn’t available for this app or account. LockIn will not send this request through a paid API.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel("Provider", { exact: true })).toHaveValue(
    "chatgpt-account",
  );
  await expect(page.getByLabel("API key")).toHaveCount(0);
  const calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).toContain("chatgpt_diagnostic");
  for (const command of ["ask", "has_key", "set_key", "settings"]) {
    expect(calls.map((call) => call.command)).not.toContain(command);
  }
});

test("a paid tutor route does not read the ChatGPT diagnostic", async ({
  page,
}) => {
  await bootDesktopTutor(page, "api");
  await approveTutor(page);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByRole("log", { name: "Conversation history" }),
  ).toContainText("Reply from openai");
  await expect(
    page.getByRole("region", { name: "Reply diagnostics" }),
  ).toHaveCount(0);
  const calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).not.toContain("chatgpt_diagnostic");
  expect(calls.map((call) => call.command)).not.toContain("chatgpt_ask");
});

test("a pasted API key is stored without surrounding whitespace", async ({
  page,
}) => {
  await bootDesktopTutor(page, "api");
  await page.goto("/#/providers");
  const key = page.getByLabel("API key");
  await key.fill("sk test");
  await page.getByRole("button", { name: "Save key" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "spaces or characters a provider key cannot contain",
  );
  let calls = await recordedCalls(page);
  expect(calls.map((call) => call.command)).not.toContain("set_key");
  await key.fill("  sk-test_123\n");
  await page.getByRole("button", { name: "Save key" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Credential store updated",
  );
  await expect(key).toHaveValue("");
  calls = await recordedCalls(page);
  const stored = calls.filter((call) => call.command === "set_key");
  expect(stored).toHaveLength(1);
  expect(stored[0]?.args.key).toBe("sk-test_123");
});

test("empty desk and reduced motion are explicit", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect
    .poll(() =>
      page
        .locator("html")
        .evaluate((element) =>
          getComputedStyle(element).getPropertyValue("--motion").trim(),
        ),
    )
    .toBe("0ms");
  await page.getByRole("button", { name: "Start with an empty desk" }).click();
  await expect(page.getByText("No courses are loaded")).toBeVisible();
});

test("main screens meet serious accessibility checks", async ({ page }) => {
  await useSample(page);
  for (const hash of [
    "#/dashboard",
    "#/assignments",
    "#/gradebook",
    "#/tutor",
    "#/providers",
    "#/schools",
  ]) {
    await page.goto(`/${hash}`);
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical",
    );
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
  }
});

test("ChatGPT replies render sanitized Markdown and math while streaming", async ({
  page,
}) => {
  await bootDesktopTutor(page, "account-markdown");
  await page
    .getByLabel("Provider", { exact: true })
    .selectOption("chatgpt-account");
  await approveTutor(page);
  const log = page.getByRole("log", { name: "Conversation history" });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log).toContainText("Receiving reply");
  await expect(
    log.getByRole("heading", { name: "Slope", level: 4 }),
  ).toBeVisible();
  await expect(log.locator("strong")).toHaveText("slope");
  await expect(log.locator(".katex")).toHaveCount(0);
  await expect(log).toContainText("m = \\frac{");
  await page.evaluate(() =>
    (
      window as unknown as { releaseChatGptDelta: () => void }
    ).releaseChatGptDelta(),
  );
  await expect(log).not.toContainText("Receiving reply");
  await expect(log.locator("em")).toHaveText("rise over run");
  await expect(log.locator(".katex-display")).toHaveCount(2);
  await expect(log.locator(".markdown > .katex-display annotation")).toHaveText(
    "y = mx + b",
  );
  await expect(log.locator("blockquote")).toHaveCount(1);
  await expect(log.locator("blockquote blockquote")).toHaveCount(0);
  await expect(log.locator("blockquote .katex-display annotation")).toHaveText(
    "a^2 + b^2",
  );
  await expect(log.locator("blockquote")).not.toContainText(">");
  await expect(log.locator("pre code").first()).toHaveText('print("\\(x\\)")');
  await expect(log.locator(".katex annotation").first()).toHaveText(
    "m = \\frac{\\Delta y}{\\Delta x}",
  );
  await expect(log.locator("ol > li")).toHaveCount(2);
  await expect(log.getByRole("table")).toContainText("3");
  await expect(log.locator("pre code")).toHaveCount(2);
  await expect(log.locator("pre code").last()).toHaveText(
    'print("<b>code</b>")',
  );
  await expect(log).not.toContainText("\\[");
  await expect(log).not.toContainText("**");
  await expect(log).toContainText("cost $5 and $10.");
  await expect(log).toContainText("click me");
  await expect(log.locator("a, img, script, iframe, b")).toHaveCount(0);
  await expect(log.locator("[onerror], [href], [src]")).toHaveCount(0);
  await log.getByText("click me").click();
  await expect(page).toHaveURL(/#\/tutor/);
  expect(
    await page.evaluate(() => (window as unknown as { pwned?: number }).pwned),
  ).toBeUndefined();
  await expect(log.getByText("Explain slope with a hint.")).toBeVisible();
  await expect(log.locator(".message.user .markdown")).toHaveCount(0);
});

test("number fields keep typed values until they are in range", async ({
  page,
}) => {
  await useSample(page);
  await page.goto("/#/planner");
  const budget = page.getByLabel("Budget today, in minutes");
  await budget.click();
  await budget.press("Control+A");
  await budget.pressSequentially("300");
  await expect(budget).toHaveValue("300");
  await expect(page.getByRole("heading", { name: /planned$/ })).toBeVisible();
  await budget.press("Control+A");
  await budget.press("Backspace");
  await expect(budget).toHaveValue("");
  await budget.blur();
  await expect(budget).toHaveValue("300");
  await page.goto("/#/settings");
  const target = page.getByLabel("Target GPA");
  await target.click();
  await target.press("Control+A");
  await target.pressSequentially("3.5");
  await expect(target).toHaveValue("3.5");
  await page.reload();
  await expect(page.getByLabel("Target GPA")).toHaveValue("3.5");
});
