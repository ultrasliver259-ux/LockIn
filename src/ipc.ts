import { invoke } from "@tauri-apps/api/core";
import { importExport, type ExportParser, type Course } from "@lockin/core";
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
export const desktop = {
  importFile: (
    file: File,
    parser: ExportParser,
    signal: AbortSignal,
  ): Promise<number> => importExport(file, parser, signal, desktop.save),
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
  "INVALID_COURSE",
  "INVALID_SETTINGS",
  "BUDGET_EXCEEDED",
  "INVALID_PROVIDER",
  "CREDENTIAL_UNAVAILABLE",
  "ACTIVE_ASSESSMENT",
  "PROVIDER_REJECTED",
  "PROVIDER_UNCONFIRMED",
  "EMPTY_RESPONSE",
  "INVALID_SOURCE",
  "EXPORT_TOO_LARGE",
  "INVALID_EXPORT",
] as const;
export function errorCode(error: unknown) {
  const value = error instanceof Error ? error.message : error;
  return errors.find((code) => code === value) ?? "IPC_FAILURE";
}
