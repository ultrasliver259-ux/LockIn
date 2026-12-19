import assert from "node:assert/strict";
import { test } from "node:test";
import {
  diagnosticText,
  planUseUnavailable,
  sanitizeDiagnostic,
} from "./diagnostic.ts";

const leaked = {
  http_status: 200,
  content_type: "application/json",
  events: {
    "response.created": 1,
    "secret reply text": 2,
    done: 1,
  },
  bytes: 128,
  completed: false,
  provider_code: "subscription_sharing_usage_limit_exceeded",
  code: "INVALID_PROVIDER_STREAM",
  model: "plan-a",
  request_id: "req_abc123",
  prompt: "Explain slope with a hint.",
  reply: "private answer",
  token: "secret-token",
  student: "Real Student",
  message: "There is no complete reply to show.",
};

test("diagnostic sanitizer keeps allowlisted fields and drops private text", () => {
  const safe = sanitizeDiagnostic(leaked);
  assert.ok(safe);
  assert.equal(safe.http_status, 200);
  assert.equal(safe.content_type, "application/json");
  assert.deepEqual(safe.events, {
    "response.created": 1,
    other: 2,
    done: 1,
  });
  assert.equal(safe.bytes, 128);
  assert.equal(safe.completed, false);
  assert.equal(safe.provider_code, "subscription_sharing_usage_limit_exceeded");
  assert.equal(safe.code, "INVALID_PROVIDER_STREAM");
  const text = diagnosticText(safe);
  assert.doesNotMatch(
    text,
    /Explain slope|private answer|secret-token|Real Student|secret reply|no complete reply|plan-a|req_abc123/,
  );
  assert.deepEqual(Object.keys(safe).sort(), [
    "bytes",
    "code",
    "completed",
    "content_type",
    "events",
    "http_status",
    "provider_code",
  ]);
});

test("diagnostic sanitizer maps unknown strings to other", () => {
  assert.equal(sanitizeDiagnostic(null), null);
  assert.equal(sanitizeDiagnostic("private answer"), null);
  const safe = sanitizeDiagnostic({
    http_status: 9999,
    content_type: "text/student-12345",
    events: ["response.created"],
    bytes: -4,
    completed: "yes",
    provider_code: "sk-proj-abc123",
    code: "student-12345",
    model: "plan-a",
    request_id: "req_student-12345",
  });
  assert.deepEqual(safe, {
    http_status: null,
    content_type: "other",
    events: {},
    bytes: 0,
    completed: false,
    provider_code: "other",
    code: null,
  });
});

test("unsupported plan client is reported without a workaround", () => {
  const safe = sanitizeDiagnostic({
    http_status: 403,
    content_type: "application/json",
    events: {},
    bytes: 64,
    completed: false,
    provider_code: "subscription_sharing_v2_client_not_enabled",
    code: "PROVIDER_REJECTED",
  });
  assert.equal(planUseUnavailable(safe), true);
  assert.equal(
    planUseUnavailable(
      sanitizeDiagnostic({
        http_status: 429,
        content_type: "application/json",
        events: {},
        bytes: 64,
        completed: false,
        provider_code: "subscription_sharing_usage_limit_exceeded",
        code: "PLAN_LIMIT",
      }),
    ),
    false,
  );
});
