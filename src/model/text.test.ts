import assert from "node:assert/strict";
import { test } from "node:test";
import { composeTutorText, tutorByteLimit, utf8Bytes } from "./text.ts";

test("tutor text counts UTF-8 bytes against the desktop limit", () => {
  assert.equal(utf8Bytes("é"), 2);
  const composed = composeTutorText({
    courseTitle: "Algebra II",
    note: "Explain slope.",
    attachments: [{ name: "notes.txt", text: "rise over run" }],
  });
  assert.match(composed.text, /Algebra II/);
  assert.match(composed.text, /notes.txt/);
  assert.equal(composed.bytes, utf8Bytes(composed.text));
  assert.ok(
    composeTutorText({ note: "a".repeat(tutorByteLimit + 1), attachments: [] })
      .bytes > tutorByteLimit,
  );
});
