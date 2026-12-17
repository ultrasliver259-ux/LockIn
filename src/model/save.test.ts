import assert from "node:assert/strict";
import { test } from "node:test";
import type { Course } from "@lockin/core";
import { courseUpsert } from "./save.ts";

const course = (id: string): Course => ({
  id,
  title: id,
  credits: 1,
  weights: { work: 1 },
  assignments: [
    {
      id: "task",
      title: "Task",
      category: "work",
      due: null,
      possible: 10,
      status: "pending",
    },
  ],
});

test("recording one course does not resend the rest of the desk", () => {
  const desk = [course("json:a"), course("json:b"), course("json:c")];
  const payload = courseUpsert(desk[1]);
  assert.deepEqual(
    payload.map((item) => item.id),
    ["json:b"],
  );
  assert.equal(
    payload.some((item) => item.id === desk[0].id || item.id === desk[2].id),
    false,
  );
});
