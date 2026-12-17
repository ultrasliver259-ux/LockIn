import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("only the local main webview receives registered commands", () => {
  const read = (path: string) =>
    readFileSync(new URL("../../src-tauri/" + path, import.meta.url), "utf8");
  const app = JSON.parse(read("tauri.conf.json")).app;
  assert.deepEqual(app.security.capabilities, ["main-local"]);
  assert.equal(app.windows[0].label, "main");
  const main = read("src/main.rs");
  const commands = [
    ...main.matchAll(/#\[tauri::command\]\s*async fn (\w+)/g),
  ].map((m) => m[1]);
  assert.ok(commands.includes("set_key"));
  assert.deepEqual(
    JSON.parse(
      read("commands.rs")
        .slice(1)
        .replace(/,\s*\]/, "]"),
    ),
    commands,
  );
  assert.match(read("build.rs"), /app_manifest\(manifest\)/);
  assert.deepEqual(JSON.parse(read("capabilities/main-local.json")), {
    identifier: "main-local",
    description: "Local LockIn study window only",
    local: true,
    webviews: ["main"],
    permissions: commands.map((name) => "allow-" + name.replaceAll("_", "-")),
  });
});
