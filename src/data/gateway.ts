import { isTauri } from "@tauri-apps/api/core";
import type { Course, ExportParser } from "@lockin/core";
import {
  desktop,
  errorCode,
  type Pending,
  type Route,
  type ChatGptRequest,
  type Settings,
  type TutorRequest,
} from "../ipc.ts";

export type Usage = { tokens: number; micros: number; unconfirmed: number };
export type Ok<T> = { ok: true; value: T };
export type Err = { ok: false; code: string };
export type Result<T> = Ok<T> | Err;

function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

function fail(error: unknown): Err {
  return { ok: false, code: errorCode(error) };
}

export function shellKind(): "desktop" | "browser" {
  return isTauri() ? "desktop" : "browser";
}

async function call<T>(run: () => Promise<T>): Promise<Result<T>> {
  if (!isTauri()) return { ok: false, code: "DESKTOP_ONLY" };
  try {
    return ok(await run());
  } catch (error) {
    return fail(error);
  }
}

export const gateway = {
  cancelChatGptConnect: () => call(desktop.chatgptCancelConnect),
  chatGptStatus: () => call(desktop.chatgptStatus),
  connectChatGpt: (confirmed: boolean) =>
    call(() => desktop.chatgptConnect(confirmed)),
  disconnectChatGpt: (clearCorruptRegistration?: boolean) =>
    call(() => desktop.chatgptDisconnect(clearCorruptRegistration)),
  chatGptModels: () => call(desktop.chatgptModels),
  chatGptAsk: (request: ChatGptRequest, receiveText: (delta: string) => void) =>
    call(() => desktop.chatgptAsk(request, receiveText)),
  chatGptDiagnostic: () => call(desktop.chatgptDiagnostic),
  loadCourses: () => call(() => desktop.list()),
  saveCourses: (courses: readonly Course[]) =>
    call(() => desktop.save(courses)),
  removeCourse: (id: string) => call(() => desktop.deleteCourse(id)),
  importFile: (file: File, parser: ExportParser, signal: AbortSignal) =>
    call(() => desktop.importFile(file, parser, signal)),
  credential: (route: Route) => call(() => desktop.hasKey(route)),
  storeKey: (route: Route, key: string | null) =>
    call(() => desktop.setKey(route, key)),
  readSettings: (route: Route, model: string) =>
    call(() => desktop.settings(route, model)),
  writeSettings: (route: Route, model: string, settings: Settings) =>
    call(() => desktop.saveSettings(route, model, settings)),
  readUsage: () => call(() => desktop.usage()),
  readPending: () => call(() => desktop.pending()),
  release: (id: number) => call(() => desktop.releaseUnbilled(id)),
  ask: (request: TutorRequest) => call(() => desktop.ask(request)),
};

export type { Pending, Route, Settings, TutorRequest };
