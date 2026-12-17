import assert from "node:assert/strict";
import { test } from "node:test";
import { explain } from "./errors.ts";

test("plan limit copy names the allowance and stays off the paid API", () => {
  const message = explain("PLAN_LIMIT");
  assert.match(message.title, /allowance is used up/i);
  assert.match(message.detail, /plan allowance is used up/);
  assert.match(message.detail, /ChatGPT Settings → Usage/);
  assert.match(message.detail, /will not send this request through a paid API/);
  assert.doesNotMatch(message.detail, /API key instead|switch provider/i);
});

test("an invalid account stream is not described as a used-up allowance", () => {
  const message = explain("INVALID_PROVIDER_STREAM");
  assert.match(
    message.detail,
    /did not return a text stream|no complete reply/i,
  );
  assert.match(message.detail, /paid API/);
  assert.doesNotMatch(message.detail, /allowance is used up/);
});

test("account and stream errors are distinct from a generic failure", () => {
  const generic = explain("IPC_FAILURE").title;
  for (const code of [
    "PLAN_RATE_LIMITED",
    "PLAN_USAGE_UNAVAILABLE",
    "PLAN_INELIGIBLE",
    "CHATGPT_REAUTH_REQUIRED",
    "PROVIDER_STREAM_FAILED",
    "INVALID_PROVIDER_STREAM",
    "PROVIDER_STREAM_INCOMPLETE",
    "PROVIDER_STREAM_TOO_LARGE",
  ]) {
    assert.notEqual(explain(code).title, generic, code);
  }
});
