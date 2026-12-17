import { test } from "node:test";
import assert from "node:assert/strict";
import { desktop, errorCode, exportReason } from "../../src/ipc.ts";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { demo } from "./index.ts";
test("only approved rejection reasons cross the display boundary", () => {
  const failure = (reason: string) =>
    Object.assign(Error("INVALID_EXPORT"), { reason });
  assert.equal(exportReason(failure("MULTIPLE_STUDENTS")), "MULTIPLE_STUDENTS");
  assert.equal(exportReason(failure("AMBIGUOUS_RECORDS")), "AMBIGUOUS_RECORDS");
  assert.equal(exportReason(failure("raw data")), undefined);
  assert.equal(exportReason(Error("EXPORT_TOO_LARGE")), "TOO_LARGE");
  assert.equal(errorCode(Error("CONSENT_REQUIRED")), "CONSENT_REQUIRED");
  assert.equal(errorCode(AbortSignal.abort().reason), "ABORTED");
});
test("save exact preview, reject cancellation and require source confirmation", async () => {
  const calls: string[] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {},
  });
  try {
    mockIPC((cmd) => {
      calls.push(cmd);
    });
    const courses = [{ ...demo[0], id: "test:1" }];
    const report = {
      source: "test",
      format: "html",
      courses,
      parsedAt: 1,
      exportedAt: null,
      attendance: [],
    };
    await desktop.saveImport(report);
    await desktop.replaceSource("test", courses, report);
    await assert.rejects(desktop.saveImport(report, AbortSignal.abort()), {
      name: "AbortError",
    });
    const parser = { source: "test", parse: async () => courses };
    const file = new File(["synthetic"], "demo");
    const signal = new AbortController().signal;
    await assert.rejects(
      desktop.importFile(file, parser, signal, {
        replaceAllForSource: "other",
      }),
      /INVALID_SOURCE/,
    );
    await desktop.importFile(file, parser, signal, {
      replaceAllForSource: "test",
    });
    assert.deepEqual(calls, [
      "save_import",
      "replace_source",
      "replace_source",
    ]);
  } finally {
    clearMocks();
    Reflect.deleteProperty(globalThis, "window");
  }
});
