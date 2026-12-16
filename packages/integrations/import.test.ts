import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertCourses,
  demo,
  importExport,
  normalizedJson,
} from "../core/index.ts";
const course = { ...demo[0], id: "json:math" };
const file = (data: unknown) =>
  new File([JSON.stringify(data)], "synthetic.json");
test("selected export saves one validated batch", async () => {
  const count = await importExport(
    file([course]),
    normalizedJson,
    new AbortController().signal,
    async (data) => assert.deepEqual(data, [course]),
  );
  assert.equal(count, 1);
});
test("reject duplicates, unknown fields, invalid bonus and invalid due dates", () => {
  const bonus = { ...course.assignments[0], status: "bonus", possible: 0 };
  assertCourses([{ ...course, assignments: [bonus] }]);
  for (const bad of [
    [course, course],
    [{ ...course, extra: true }],
    ...[
      { possible: 1 },
      { earned: -1 },
      { due: 1.5 },
      { category: "unknown" },
    ].map((p) => [{ ...course, assignments: [{ ...bonus, ...p }] }]),
  ])
    assert.throws(() => assertCourses(bad));
});
test("cancelled, invalid and cross-source imports never write", async () => {
  let writes = 0;
  for (const [data, signal] of [
    [[course], AbortSignal.abort()],
    [[demo[0]], new AbortController().signal],
    [[course, {}], new AbortController().signal],
  ] as const) {
    await assert.rejects(
      importExport(file(data), normalizedJson, signal, async () => {
        writes++;
      }),
    );
  }
  assert.equal(writes, 0);
});
