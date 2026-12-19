export type CardText = { front: string; back: string };

type Labeled = { kind: "q" | "a"; number: string | null; text: string };

const listMarker = /^(?:>\s*|#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/;
const labeled =
  /^(?:\*\*|__|\*|_)?(q|question|a|answer)(?:\s*(\d+))?\s*(?:\*\*|__|\*|_)?\s*:\s*(?:\*\*|__|\*|_)?\s*(.+)$/i;
const fence = /^(?:>\s*)*(?:```|~~~)/;

function label(line: string): Labeled | null {
  let rest = line.trim();
  for (let guard = 0; guard < 4 && listMarker.test(rest); guard += 1) {
    rest = rest.replace(listMarker, "");
  }
  const match = labeled.exec(rest);
  if (!match) return null;
  const text = match[3]
    .trim()
    .replace(/(?:\*\*|__)$/, "")
    .trim();
  if (!text) return null;
  return {
    kind: match[1][0].toLowerCase() as "q" | "a",
    number: match[2] ? String(Number(match[2])) : null,
    text,
  };
}

/**
 * Reads question and answer pairs from a practice reply. Replies are Markdown,
 * so a label can sit behind a list marker, a heading or a quote, carry a
 * number ("Q1") or be bold ("**Q:**"). An answer must follow its question.
 * When both labels carry a number, the numbers must match, so a missing
 * answer never pairs a question with the next question's answer. Lines inside
 * fenced code blocks are examples, not cards.
 */
export function practiceCards(reply: string): CardText[] {
  const lines: Labeled[] = [];
  let fenced = false;
  for (const line of reply.split(/\r?\n/)) {
    if (fence.test(line.trim())) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const found = label(line);
    if (found) lines.push(found);
  }
  const cards: CardText[] = [];
  for (let index = 0; index + 1 < lines.length; index += 1) {
    const question = lines[index];
    const answer = lines[index + 1];
    if (question.kind !== "q" || answer.kind !== "a") continue;
    if (
      question.number !== null &&
      answer.number !== null &&
      question.number !== answer.number
    )
      continue;
    cards.push({ front: question.text, back: answer.text });
    index += 1;
  }
  return cards;
}
