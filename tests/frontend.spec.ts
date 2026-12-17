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
  await page.getByRole("radio", { name: "Not an active assessment" }).check();
  await page.getByRole("checkbox", { name: /Send only the text/ }).check();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("desktop app");
  await page.getByLabel("Front").fill("What is a slope?");
  await page.getByLabel("Back").fill("Rise over run.");
  await page.getByRole("button", { name: "Add flashcard" }).click();
  await expect(page.getByText("What is a slope?")).toBeVisible();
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
