import { Channel, invoke } from "@tauri-apps/api/core";
import {
  importPayload,
  validateSource,
  type ImportMetadata,
  type ImportSnapshot,
  importExport,
  type ExportParser,
  type Course,
} from "@lockin/core";
export type Route =
  | {
      provider:
        "openai" | "anthropic" | "gemini" | "xai" | "openrouter" | "ollama";
    }
  | { provider: "custom"; endpoint: string };
export interface TutorRequest {
  route: Route;
  model: string;
  mode: "tutor" | "review" | "practice";
  text: string;
  active_assessment: boolean;
  limit_micros?: number;
  micros_per_token?: number;
}
export interface Settings {
  limit_micros: number;
  micros_per_token: number;
}
export interface Pending {
  id: number;
  created: number;
  provider: string;
  model: string;
  micros: number;
}
export type ChatGptRequest = Pick<
  TutorRequest,
  "model" | "mode" | "text" | "active_assessment"
> & { consent: boolean };
export interface ChatGptStatus {
  connected: boolean;
  planUsageGranted: boolean;
}
export interface ChatGptModel {
  slug: string;
  display_name: string;
}
/**
 * What the last ChatGPT reply looked like on the wire. Every string is a fixed
 * known value or "other"; it holds no prompt, reply, model or request ID.
 */
export interface ChatGptDiagnostic {
  http_status: number | null;
  content_type: string | null;
  events: Record<string, number>;
  bytes: number;
  completed: boolean;
  provider_code: string | null;
  code: string | null;
}
export const desktop = {
  chatgptConnect: (eligibleAndConsented: boolean) =>
    invoke<ChatGptStatus>("chatgpt_connect", { eligibleAndConsented }),
  chatgptCancelConnect: () => invoke<boolean>("chatgpt_cancel_connect"),
  chatgptStatus: () => invoke<ChatGptStatus>("chatgpt_status"),
  chatgptDisconnect: (clearCorruptRegistration?: boolean) =>
    invoke<boolean>(
      "chatgpt_disconnect",
      clearCorruptRegistration ? { clearCorruptRegistration } : {},
    ),
  chatgptModels: () => invoke<ChatGptModel[]>("chatgpt_models"),
  chatgptDiagnostic: () =>
    invoke<ChatGptDiagnostic | null>("chatgpt_diagnostic"),
  chatgptAsk: (
    request: ChatGptRequest,
    receiveText: (delta: string) => void,
  ) => {
    const onText = new Channel<string>(receiveText);
    return invoke<void>("chatgpt_ask", { request, onText });
  },
  importFile: (
    file: File,
    parser: ExportParser,
    signal: AbortSignal,
    options?: { replaceAllForSource: string },
  ): Promise<number> =>
    importExport(file, parser, signal, async (courses) => {
      if (options) {
        if (options.replaceAllForSource !== parser.source)
          throw Error("INVALID_SOURCE");
        return desktop.replaceSource(parser.source, courses, undefined, signal);
      }
      return desktop.save(courses);
    }),
  saveImport: async (
    report: ImportSnapshot,
    signal?: AbortSignal,
  ): Promise<void> => {
    signal?.throwIfAborted();
    const payload = importPayload(report);
    signal?.throwIfAborted();
    return invoke<void>("save_import", payload);
  },
  importMetadata: (source: string) =>
    invoke<ImportMetadata>("import_metadata", { source }),
  replaceSource: async (
    source: string,
    courses: readonly Course[],
    report?: ImportSnapshot,
    signal?: AbortSignal,
  ): Promise<void> => {
    signal?.throwIfAborted();
    if (report && (report.source !== source || report.courses !== courses))
      throw Error("INVALID_SOURCE");
    if (!report) validateSource(source, courses);
    const payload = report ? importPayload(report) : { courses };
    signal?.throwIfAborted();
    return invoke<void>("replace_source", { source, ...payload });
  },
  deleteCourse: (id: string) => invoke<boolean>("delete_course", { id }),
  hasKey: (route: Route) => invoke<boolean>("has_key", { route }),
  settings: (route: Route, model: string) =>
    invoke<Settings>("settings", { route, model }),
  saveSettings: (route: Route, model: string, settings: Settings) =>
    invoke<void>("save_settings", { route, model, settings }),
  pending: () => invoke<Pending[]>("pending"),
  releaseUnbilled: (id: number) => invoke<boolean>("release_unbilled", { id }),
  list: () => invoke<Course[]>("list_courses"),
  save: (courses: readonly Course[]) =>
    invoke<void>("save_courses", { courses }),
  usage: () =>
    invoke<{ tokens: number; micros: number; unconfirmed: number }>("usage"),
  setKey: (route: Route, key: string | null) =>
    invoke<void>("set_key", { route, key }),
  ask: (request: TutorRequest) => invoke<string>("ask", { request }),
};

// Transport or deserialization failures may originate in Tauri before a command runs.
const errors = [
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
  "CHATGPT_RECOVERY_NOT_NEEDED",
  "ACTIVE_ASSESSMENT",
  "PROVIDER_REJECTED",
  "PROVIDER_UNCONFIRMED",
  "PROVIDER_UNREACHABLE",
  "EMPTY_RESPONSE",
  "INVALID_SOURCE",
  "EXPORT_TOO_LARGE",
  "INVALID_EXPORT",
] as const;
export function errorCode(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    error.name === "AbortError"
  )
    return "ABORTED";
  const value = error instanceof Error ? error.message : error;
  return errors.find((code) => code === value) ?? "IPC_FAILURE";
}

const reasons = [
  "UNSUPPORTED_FORMAT",
  "MALFORMED_JSON",
  "MALFORMED_CSV",
  "MISSING_COLUMNS",
  "MULTIPLE_STUDENTS",
  "AMBIGUOUS_RECORDS",
  "NO_COURSES",
  "TOO_LARGE",
] as const;
export function exportReason(error: unknown) {
  const code = errorCode(error);
  if (code === "EXPORT_TOO_LARGE") return "TOO_LARGE";
  if (
    code !== "INVALID_EXPORT" ||
    !error ||
    typeof error !== "object" ||
    !("reason" in error)
  )
    return undefined;
  return reasons.find((reason) => reason === error.reason);
}
