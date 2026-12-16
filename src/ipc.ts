import { invoke } from "@tauri-apps/api/core";
import type { Course } from "@lockin/core";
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
  limit_micros: number;
  micros_per_token: number;
}
export const desktop = {
  list: () => invoke<Course[]>("list_courses"),
  save: (courses: readonly Course[]) =>
    invoke<void>("save_courses", { courses }),
  usage: () =>
    invoke<{ tokens: number; micros: number; unconfirmed: number }>("usage"),
  setKey: (route: Route, key: string | null) =>
    invoke<void>("set_key", { route, key }),
  ask: (request: TutorRequest) => invoke<string>("ask", { request }),
};
