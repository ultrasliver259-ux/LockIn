export type CardText = { front: string; back: string };

const listMarker = /^(?:>\s*|#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/;
const labeled =
  /^(?:\*\*|__|\*|_)?(q|question|a|answer)(?:\s*\d+)?\s*(?:\*\*|__|\*|_)?\s*:\s*(?:\*\*|__|\*|_)?\s*(.+)$/i;

function label(line: string) {
  let rest = line.trim();
  for (let guard = 0; guard < 4 && listMarker.test(rest); guard += 1) {
    rest = rest.replace(listMarker, "");
  }
  const match = labeled.exec(rest);
  if (!match) return null;
  const text = match[2]
    .trim()
    .replace(/(?:\*\*|__)$/, "")
    .trim();
  if (!text) return null;
  return { kind: match[1][0].toLowerCase() as "q" | "a", text };
}

/**
 * Reads question and answer pairs from a practice reply. Replies are Markdown,
 * so a label can sit behind a list marker, a heading or a quote, carry a
 * number ("Q1") or be bold ("**Q:**"). An answer must follow its question.
 */
export function practiceCards(reply: string): CardText[] {
  const lines = reply
    .split(/\r?\n/)
    .map(label)
    .filter((line) => line !== null);
  const cards: CardText[] = [];
  for (let index = 0; index + 1 < lines.length; index += 1) {
    const question = lines[index];
    const answer = lines[index + 1];
    if (question.kind === "q" && answer.kind === "a") {
      cards.push({ front: question.text, back: answer.text });
      index += 1;
    }
  }
  return cards;
}
