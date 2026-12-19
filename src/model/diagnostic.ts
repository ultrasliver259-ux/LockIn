/** Sanitized view of the last ChatGPT reply. Holds no prompt, reply, or credential. */
export type SafeDiagnostic = {
  http_status: number | null;
  content_type: string | null;
  events: Record<string, number>;
  bytes: number;
  completed: boolean;
  provider_code: string | null;
  code: string | null;
};

const CONTENT_TYPES = [
  "text/event-stream",
  "application/json",
  "text/plain",
  "text/html",
  "other",
] as const;

const EVENT_NAMES = [
  "response.created",
  "response.in_progress",
  "response.queued",
  "response.output_item.added",
  "response.output_item.done",
  "response.content_part.added",
  "response.content_part.done",
  "response.output_text.delta",
  "response.output_text.done",
  "response.refusal.delta",
  "response.refusal.done",
  "response.reasoning_summary_part.added",
  "response.reasoning_summary_part.done",
  "response.reasoning_summary_text.delta",
  "response.reasoning_summary_text.done",
  "response.completed",
  "response.incomplete",
  "response.failed",
  "error",
  "done",
  "untyped",
  "unparseable",
  "other",
] as const;

const PROVIDER_CODES = [
  "subscription_sharing_usage_limit_exceeded",
  "subscription_sharing_usage_unavailable",
  "subscription_sharing_user_not_eligible",
  "subscription_sharing_v2_client_not_enabled",
  "invalid_request_error",
  "invalid_request",
  "unsupported_parameter",
  "model_not_found",
  "invalid_api_key",
  "insufficient_quota",
  "rate_limit_exceeded",
  "server_error",
  "invalid_grant",
  "invalid_token",
  "token_expired",
  "other",
] as const;

const LOCKIN_CODES = [
  "DATABASE",
  "ABORTED",
  "CONSENT_REQUIRED",
  "INVALID_IMPORT",
  "ACCESS_DENIED",
  "CHATGPT_AUTH_FAILED",
  "CHATGPT_AUTH_TIMEOUT",
  "CHATGPT_AUTH_CANCELLED",
  "CHATGPT_BROWSER_FAILED",
  "CHATGPT_REAUTH_REQUIRED",
  "CHATGPT_CONSENT_DECLINED",
  "CHATGPT_SESSION_BUSY",
  "PLAN_LIMIT",
  "PLAN_USAGE_UNAVAILABLE",
  "PLAN_INELIGIBLE",
  "PLAN_RATE_LIMITED",
  "PROVIDER_STREAM_FAILED",
  "INVALID_PROVIDER_STREAM",
  "PROVIDER_STREAM_INCOMPLETE",
  "PROVIDER_STREAM_TOO_LARGE",
  "INVALID_COURSE",
  "INVALID_SETTINGS",
  "BUDGET_EXCEEDED",
  "INVALID_PROVIDER",
  "CREDENTIAL_UNAVAILABLE",
  "CHATGPT_REGISTRATION_CORRUPT",
  "ACTIVE_ASSESSMENT",
  "PROVIDER_REJECTED",
  "PROVIDER_UNCONFIRMED",
  "EMPTY_RESPONSE",
  "INVALID_SOURCE",
  "EXPORT_TOO_LARGE",
  "INVALID_EXPORT",
  "IPC_FAILURE",
  "DESKTOP_ONLY",
] as const;

const MAX_BYTES = 1_048_576;
const MAX_EVENTS = 1_000_000;

function allowed(
  value: unknown,
  list: readonly string[],
  fallback: string | null,
): string | null {
  if (typeof value !== "string") return null;
  return list.includes(value) ? value : fallback;
}

function status(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 100 &&
    value <= 599
    ? value
    : null;
}

function byteCount(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_BYTES
    ? value
    : 0;
}

function eventCount(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_EVENTS
    ? value
    : null;
}

function events(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const recorded: Record<string, number> = {};
  for (const [name, count] of Object.entries(value)) {
    const safeCount = eventCount(count);
    if (safeCount === null) continue;
    const safeName = allowed(name, EVENT_NAMES, "other");
    if (!safeName) continue;
    recorded[safeName] = (recorded[safeName] ?? 0) + safeCount;
    if (recorded[safeName] > MAX_EVENTS) recorded[safeName] = MAX_EVENTS;
  }
  return recorded;
}

/** Keep only allowlisted diagnostic fields. Unknown strings become "other". */
export function sanitizeDiagnostic(value: unknown): SafeDiagnostic | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return {
    http_status: status(record.http_status),
    content_type: allowed(record.content_type, CONTENT_TYPES, "other"),
    events: events(record.events),
    bytes: byteCount(record.bytes),
    completed: record.completed === true,
    provider_code: allowed(record.provider_code, PROVIDER_CODES, "other"),
    code: allowed(record.code, LOCKIN_CODES, null),
  };
}

/** The provider named an app or account that cannot use ChatGPT plan usage. */
export function planUseUnavailable(value: SafeDiagnostic | null): boolean {
  return (
    value?.code === "PROVIDER_REJECTED" &&
    value.provider_code === "subscription_sharing_v2_client_not_enabled"
  );
}

export function diagnosticText(value: SafeDiagnostic): string {
  return JSON.stringify(value, null, 2);
}

export function diagnosticValue(value: string | number | null): string {
  return value === null || value === "" ? "Not recorded" : String(value);
}
