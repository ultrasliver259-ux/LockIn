import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnosticText, sanitizeDiagnostic } from "./diagnostic.ts";

const leaked = {
  model: "plan-a",
  http_status: 200,
  content_type: "application/json",
  request_id: "req_abc123",
  events: {
    "response.created": 1,
    "secret reply text": 2,
    done: 1,
  },
  bytes: 128,
  completed: false,
  provider_code: "subscription_sharing_usage_limit_exceeded",
  code: "INVALID_PROVIDER_STREAM",
  prompt: "Explain slope with a hint.",
  reply: "private answer",
  token: "secret-token",
  student: "Real Student",
  message: "There is no complete reply to show.",
};

test("diagnostic sanitizer keeps identifiers and drops private text", () => {
  const safe = sanitizeDiagnostic(leaked);
  assert.ok(safe);
  assert.equal(safe.model, "plan-a");
  assert.equal(safe.http_status, 200);
  assert.equal(safe.content_type, "application/json");
  assert.equal(safe.request_id, "req_abc123");
  assert.deepEqual(safe.events, { "response.created": 1, done: 1 });
  assert.equal(safe.bytes, 128);
  assert.equal(safe.completed, false);
  assert.equal(safe.provider_code, "subscription_sharing_usage_limit_exceeded");
  assert.equal(safe.code, "INVALID_PROVIDER_STREAM");
  const text = diagnosticText(safe);
  assert.doesNotMatch(
    text,
    /Explain slope|private answer|secret-token|Real Student|secret reply|no complete reply/,
  );
  assert.deepEqual(Object.keys(safe).sort(), [
    "bytes",
    "code",
    "completed",
    "content_type",
    "events",
    "http_status",
    "model",
    "provider_code",
    "request_id",
  ]);
});

test("diagnostic sanitizer rejects free text and missing records", () => {
  assert.equal(sanitizeDiagnostic(null), null);
  assert.equal(sanitizeDiagnostic("private answer"), null);
  const safe = sanitizeDiagnostic({
    model: "bad model name",
    http_status: 9999,
    content_type: "text/plain; note=private",
    request_id: "req id with spaces",
    events: ["response.created"],
    bytes: -4,
    completed: "yes",
    provider_code: "a b",
    code: "INVALID PROVIDER",
  });
  assert.deepEqual(safe, {
    model: null,
    http_status: null,
    content_type: null,
    request_id: null,
    events: {},
    bytes: 0,
    completed: false,
    provider_code: null,
    code: null,
  });
});
