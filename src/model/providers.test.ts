import assert from "node:assert/strict";
import { test } from "node:test";
import { explain, explainExport } from "./errors.ts";
import {
  buildRoute,
  cleanKey,
  dollarsToMicros,
  endpointProblem,
  microsToDollarInput,
  validateSettings,
} from "./providers.ts";

test("custom endpoints reject secrets in the URL", () => {
  assert.equal(
    endpointProblem("custom", "https://example.com/v1/chat/completions"),
    null,
  );
  assert.match(
    endpointProblem("custom", "http://127.0.0.1:11434/v1/chat/completions") ??
      "",
    /HTTPS/,
  );
  assert.match(
    endpointProblem("custom", "https://user:secret@example.com/chat") ?? "",
    /password/,
  );
  assert.match(
    endpointProblem("custom", "https://example.com/chat?key=sk-test") ?? "",
    /query/,
  );
  assert.match(
    endpointProblem("openai", "https://example.com") ?? "",
    /custom/,
  );
  const route = buildRoute("ollama", "");
  assert.equal(route.ok && route.route.provider, "ollama");
  assert.equal(buildRoute("custom", "https://example.com/chat?x=1").ok, false);
});

test("money conversion stays in integer microdollars", () => {
  assert.equal(dollarsToMicros("1.5"), 1_500_000);
  assert.equal(dollarsToMicros("0.000003"), 3);
  assert.equal(dollarsToMicros("1.2345678"), null);
  assert.equal(dollarsToMicros("sk-1"), null);
  assert.equal(microsToDollarInput(1_500_000), "1.5");
  assert.match(
    validateSettings({
      provider: "openai",
      model: "gpt",
      rate: 0,
      limit: 10,
    }) ?? "",
    /zero/,
  );
  assert.equal(
    validateSettings({ provider: "ollama", model: "llama", rate: 0, limit: 0 }),
    null,
  );
});

test("provider errors stay generic and do not echo keys", () => {
  const uncertain = explain("PROVIDER_UNCONFIRMED", "openai");
  assert.match(uncertain.detail, /reservation/i);
  assert.match(explain("PROVIDER_REJECTED", "anthropic").detail, /x-api-key/);
  assert.match(explain("DESKTOP_ONLY").detail, /desktop/i);
  assert.match(explain("PROVIDER_UNREACHABLE").detail, /released/);
  assert.match(explain("PROVIDER_UNREACHABLE", "ollama").detail, /11434/);
  assert.equal(JSON.stringify(explain("IPC_FAILURE")).includes("sk-"), false);
  assert.match(
    explainExport("INVALID_EXPORT", "MULTIPLE_STUDENTS").detail,
    /more than one student/,
  );
  assert.match(explain("ABORTED").detail, /Nothing was saved/);
  assert.equal(
    explainExport("INVALID_EXPORT", "NOT_A_REASON").detail,
    explain("INVALID_EXPORT").detail,
  );
});

test("every desktop error code has its own explanation", async () => {
  const { desktopErrors } = await import("../ipc.ts");
  const generic = explain("IPC_FAILURE");
  for (const code of desktopErrors) {
    assert.notDeepEqual(explain(code), generic, code);
  }
});

test("pasted API keys are trimmed and unsendable keys are refused", () => {
  assert.equal(cleanKey("  sk-test_123\r\n"), "sk-test_123");
  assert.equal(cleanKey("sk-ant-api03-AbC"), "sk-ant-api03-AbC");
  for (const bad of [
    "",
    " \n",
    "sk test",
    "sk-\ntest",
    "sk-tést",
    "sk-\u007f",
  ]) {
    assert.equal(cleanKey(bad), null, JSON.stringify(bad));
  }
});
