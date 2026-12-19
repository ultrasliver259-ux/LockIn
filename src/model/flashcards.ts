export type CardText = { front: string; back: string };

type Labeled = { kind: "q" | "a"; number: string | null; text: string };

const listMarker = /^(?:>\s*|#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/;
const labeled =
  /^(?:\*\*|__|\*|_)?(q|question|a|answer)(?:\s*(\d+))?\s*(?:\*\*|__|\*|_)?\s*:\s*(?:\*\*|__|\*|_)?\s*(.+)$/i;
const quotes = /^(?:>\s*)*/;
const opener = /^(`{3,}|~{3,})/;
const closer = /^(`{3,}|~{3,})\s*$/;

type Fence = { mark: string; length: number; depth: number; indent: number };

/** Counts the quote markers (">") that start a line. */
function depth(line: string): number {
  return (quotes.exec(line.trim())?.[0].match(/>/g) ?? []).length;
}

/** Counts the columns of indentation and quote markers before a line's text. */
function column(line: string): number {
  return /^[\s>]*/.exec(line.replace(/\t/g, "    "))?.[0].length ?? 0;
}

/**
 * Returns the fence a line opens, after any quote and list markers. A fence
 * opened on a list item records the column where the item's text starts.
 */
function opens(line: string): Fence | null {
  const raw = line.replace(/\t/g, "    ").trimEnd();
  let rest = raw.trimStart();
  let offset = raw.length - rest.length;
  let quoted = 0;
  let indent = 0;
  for (let guard = 0; guard < 8; guard += 1) {
    const marker = listMarker.exec(rest);
    if (!marker) break;
    if (rest.startsWith(">")) quoted += 1;
    else indent = offset + marker[0].length;
    rest = rest.slice(marker[0].length);
    offset += marker[0].length;
  }
  const match = opener.exec(rest);
  if (!match) return null;
  return {
    mark: match[1][0],
    length: match[1].length,
    depth: quoted,
    indent,
  };
}

/**
 * Markdown ends a fence when its container ends: a quote ends at a line with
 * fewer quote markers, and a list item at a non-blank line indented less than
 * the item's text. That line is then read as ordinary Markdown.
 */
function leaves(line: string, open: Fence): boolean {
  if (depth(line) < open.depth) return true;
  if (!open.indent || !line.trim().replace(quotes, "").trim()) return false;
  return column(line) < open.indent;
}

/**
 * A fence closes only on a line holding nothing but a run of the same
 * character at least as long as the one that opened it, so a shorter run
 * inside a longer fence stays part of the example. The line must carry
 * exactly the fence's own quote markers: an extra ">" is literal code.
 */
function closes(line: string, open: Fence): boolean {
  if (depth(line) !== open.depth) return false;
  const match = closer.exec(line.trim().replace(quotes, ""));
  return (
    match !== null &&
    match[1][0] === open.mark &&
    match[1].length >= open.length
  );
}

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
    // Compare digits as text: Number() rounds long labels, so Q9007199254740992
    // and A9007199254740993 would otherwise look equal.
    number: match[2] ? match[2].replace(/^0+(?=\d)/, "") : null,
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
  let open: Fence | null = null;
  for (const line of reply.split(/\r?\n/)) {
    if (open && leaves(line, open)) open = null;
    if (open) {
      if (closes(line, open)) open = null;
      continue;
    }
    open = opens(line);
    if (open) continue;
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
