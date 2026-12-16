import { test } from "node:test";
import assert from "node:assert/strict";
import { demo, grade, gpa, recover, prioritize } from "./index.ts";
const [c] = demo;
test("weighted recovery leaves missing zero intact", () => {
  assert.equal(recover(c, "2", 10), 91);
  assert.equal(grade(c), 51);
  assert.throws(() => recover(c, "2", -1));
});
test("empty groups, extra credit and credit weighting", () => {
  const b = {
    ...c,
    credits: 3,
    assignments: [
      c.assignments[0],
      {
        ...c.assignments[0],
        id: "4",
        status: "bonus" as const,
        earned: 5,
        possible: 0,
      },
    ],
  };
  assert.equal(grade(b), 90);
  assert.equal(gpa([c, b]), 3);
  assert.equal(grade({ ...c, assignments: [] }), null);
});
test("rank only actionable work", () =>
  assert.deepEqual(
    prioritize(demo).map((a) => a.id),
    ["2", "3"],
  ));
