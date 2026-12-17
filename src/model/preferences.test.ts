import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizePreferences } from "./preferences.ts";

test("preferences drop unexpected secret fields", () => {
  const prefs = normalizePreferences({
    version: 1,
    theme: "dark",
    apiKey: "sk-live-example",
    token: "secret-token",
    classColors: { math: "copper", bad: "nope" },
    estimates: { "math\t2": 40, "math\tx": -5 },
    targetGpa: 9,
    monthlyReminderUsd: 20,
    rememberGrades: false,
    gradeObservations: [
      {
        courseId: "math",
        courseTitle: "Algebra II",
        assignmentId: "1",
        title: "Linear equations",
        before: 80,
        after: 85,
        at: "2026-12-16T00:00:00.000Z",
      },
    ],
  });
  const serialized = JSON.stringify(prefs);
  assert.equal(prefs.theme, "dark");
  assert.equal(serialized.includes("sk-"), false);
  assert.equal(serialized.includes("secret-token"), false);
  assert.equal(prefs.classColors.math, "copper");
  assert.equal("bad" in prefs.classColors, false);
  assert.equal(prefs.estimates["math\t2"], 40);
  assert.equal(prefs.targetGpa, 4);
  assert.equal(prefs.monthlyReminderUsd, 20);
  assert.deepEqual(prefs.gradeObservations, []);
});
