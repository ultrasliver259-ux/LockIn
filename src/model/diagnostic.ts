/** Sanitized view of the last ChatGPT reply. Holds no prompt, reply, or credential. */
export type SafeDiagnostic = {
  model: string | null;
  http_status: number | null;
  content_type: string | null;
  request_id: string | null;
  events: Record<string, number>;
  bytes: number;
  completed: boolean;
  provider_code: string | null;
  code: string | null;
};

const IDENTIFIER = /^[A-Za-z0-9_.:-]{1,100}$/;
const MEDIA = /^[A-Za-z0-9/+.-]{1,100}$/;
const MAX_EVENTS = 24;

function identifier(value: unknown): string | null {
  return typeof value === "string" && IDENTIFIER.test(value) ? value : null;
}

function mediaType(value: unknown): string | null {
  return typeof value === "string" && MEDIA.test(value) ? value : null;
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
    value <= 2_000_000
    ? value
    : 0;
}

function eventCount(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 1_000_000
    ? value
    : null;
}

function events(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const recorded: Record<string, number> = {};
  for (const [name, count] of Object.entries(value)) {
    if (Object.keys(recorded).length >= MAX_EVENTS) break;
    const safeName = identifier(name);
    const safeCount = eventCount(count);
    if (!safeName || safeCount === null) continue;
    recorded[safeName] = safeCount;
  }
  return recorded;
}

/** Keep only the diagnostic fields the desktop contract allows. */
export function sanitizeDiagnostic(value: unknown): SafeDiagnostic | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return {
    model: identifier(record.model),
    http_status: status(record.http_status),
    content_type: mediaType(record.content_type),
    request_id: identifier(record.request_id),
    events: events(record.events),
    bytes: byteCount(record.bytes),
    completed: record.completed === true,
    provider_code: identifier(record.provider_code),
    code: identifier(record.code),
  };
}

export function diagnosticText(value: SafeDiagnostic): string {
  return JSON.stringify(value, null, 2);
}

export function diagnosticValue(value: string | number | null): string {
  return value === null || value === "" ? "Not recorded" : String(value);
}
