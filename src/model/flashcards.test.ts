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
