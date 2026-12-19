import assert from "node:assert/strict";
import { test } from "node:test";
import { practiceCards } from "./flashcards.ts";

test("plain Q: and A: lines still become cards", () => {
  assert.deepEqual(practiceCards("Q: 2 + 2?\nA: 4\n\nQ: 3 × 3?\nA: 9"), [
    { front: "2 + 2?", back: "4" },
    { front: "3 × 3?", back: "9" },
  ]);
});

test("Markdown practice replies become cards", () => {
  const reply = [
    "Here are three practice questions.",
    "",
    "1. **Q:** What is the slope of $y = 2x + 1$?",
    "   **A:** 2",
    "",
    "- **Q1:** Solve $x + 3 = 5$.",
    "",
    "  **A1:** $x = 2$",
    "",
    "### Question 3: What is 10% of 50?",
    "> Answer: 5",
    "",
    "**Q**: Name a prime above 10.",
    "**A**: 11",
  ].join("\n");
  assert.deepEqual(practiceCards(reply), [
    { front: "What is the slope of $y = 2x + 1$?", back: "2" },
    { front: "Solve $x + 3 = 5$.", back: "$x = 2$" },
    { front: "What is 10% of 50?", back: "5" },
    { front: "Name a prime above 10.", back: "11" },
  ]);
});

test("unpaired and unlabeled lines are skipped", () => {
  assert.deepEqual(practiceCards("A: orphan answer\nQ: lone question"), []);
  assert.deepEqual(
    practiceCards("Area of a circle: πr²\nQuick tip: draw it"),
    [],
  );
  assert.deepEqual(practiceCards("Q: first\nQ: second\nA: answer to second"), [
    { front: "second", back: "answer to second" },
  ]);
});

test("numbered labels must match before they pair", () => {
  assert.deepEqual(practiceCards("Q1: What is 2 + 2?\nA2: 9"), []);
  assert.deepEqual(
    practiceCards(
      "**Q1:** What is 2 + 2?\n**Q2:** What is 3 + 3?\n**A2:** 6\n**Q3:** What is 4 + 4?\n**A3:** 8",
    ),
    [
      { front: "What is 3 + 3?", back: "6" },
      { front: "What is 4 + 4?", back: "8" },
    ],
  );
  assert.deepEqual(practiceCards("Q01: Name a prime.\nA1: 7"), [
    { front: "Name a prime.", back: "7" },
  ]);
  assert.deepEqual(practiceCards("Question 3: Half of 10?\nAnswer: 5"), [
    { front: "Half of 10?", back: "5" },
  ]);
});

test("fenced examples do not become cards", () => {
  const reply = [
    "Use this format:",
    "```",
    "Q: Your question",
    "A: Your answer",
    "```",
    "> ~~~",
    "> Q: quoted example",
    "> A: quoted answer",
    "> ~~~",
    "Q: What is 5 × 2?",
    "A: 10",
  ].join("\n");
  assert.deepEqual(practiceCards(reply), [
    { front: "What is 5 × 2?", back: "10" },
  ]);
});

test("a shorter fence inside a longer one does not close it", () => {
  const reply = [
    "````markdown",
    "```",
    "Q: Example inside the outer fence",
    "A: Still an example",
    "```",
    "Q: Also an example",
    "A: Also an example",
    "````",
    "Q: What is 6 × 7?",
    "A: 42",
  ].join("\n");
  assert.deepEqual(practiceCards(reply), [
    { front: "What is 6 × 7?", back: "42" },
  ]);
});

test("a fence only closes on the same character with nothing after it", () => {
  const reply = [
    "```",
    "~~~",
    "``` not a closer",
    "Q: Example",
    "A: Example",
    "```",
    "Q: Real question",
    "A: Real answer",
  ].join("\n");
  assert.deepEqual(practiceCards(reply), [
    { front: "Real question", back: "Real answer" },
  ]);
});

test("a fence opened on a list item hides its examples", () => {
  const reply = [
    "1. Write each card like this:",
    "2. ```",
    "   Q: Example question",
    "   A: Example answer",
    "   ```",
    "- > ~~~",
    "  > Q: Quoted example",
    "  > A: Quoted answer",
    "  > ~~~",
    "Q: What is 9 − 4?",
    "A: 5",
  ].join("\n");
  assert.deepEqual(practiceCards(reply), [
    { front: "What is 9 − 4?", back: "5" },
  ]);
});
