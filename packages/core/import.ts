import type { Course } from "./index.ts";
import { assertCourses } from "./validate.ts";

export interface ExportParser {
  readonly source: string;
  parse(text: string, signal: AbortSignal): Promise<unknown>;
}
export const normalizedJson: ExportParser = {
  source: "json",
  async parse(text) {
    try {
      return JSON.parse(text);
    } catch {
      throw Error("INVALID_EXPORT");
    }
  },
};

// The host supplies only the File selected in the authorized import action.
export async function importExport(
  file: File,
  parser: ExportParser,
  signal: AbortSignal,
  save: (courses: readonly Course[]) => Promise<void>,
) {
  signal.throwIfAborted();
  if (file.size > 5 * 1024 * 1024) throw Error("EXPORT_TOO_LARGE");
  const text = await file.text();
  signal.throwIfAborted();
  const data = await parser.parse(text, signal);
  signal.throwIfAborted();
  assertCourses(data);
  if (
    !/^[a-z0-9_-]+$/.test(parser.source) ||
    data.some(
      (c) =>
        !c.id.startsWith(parser.source + ":") ||
        c.id.length <= parser.source.length + 1,
    )
  )
    throw Error("INVALID_SOURCE");
  await save(data);
  return data.length;
}
