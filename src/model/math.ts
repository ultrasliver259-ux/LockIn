import { fromMarkdown } from "mdast-util-from-markdown";

// Models often write LaTeX as \( … \) and \[ … \]. remark-math only reads
// dollar delimiters, and single-dollar math is off so prices such as "$5 and
// $10" stay text. This rewrites the backslash forms to double dollars outside
// code. An unclosed delimiter, such as one still streaming, is left as text.
//
// Code is found by parsing the Markdown, so fenced, indented and inline code
// stay literal. Display math whose delimiters sit on their own lines keeps
// every line, including blockquote and list prefixes, and only the delimiter
// lines change.

type Range = [number, number];

type Node = {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: Node[];
};

function codeRanges(text: string): Range[] {
  const ranges: Range[] = [];
  const visit = (node: Node) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (
      (node.type === "code" || node.type === "inlineCode") &&
      start !== undefined &&
      end !== undefined
    ) {
      ranges.push([start, end]);
      return;
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(fromMarkdown(text) as Node);
  return ranges.sort((a, b) => a[0] - b[0]);
}

const open = /^([ \t>]*)\\\[[ \t]*$/;
const close = /^([ \t>]*)\\\][ \t]*$/;
const single = /^([ \t>]*)\\\[(.*?)\\\][ \t]*$/;

function displayLines(text: string): string {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const one = single.exec(line);
    if (one) {
      const prefix = one[1] ?? "";
      const body = (one[2] ?? "").trim();
      lines[i] = `${prefix}$$\n${prefix}${body}\n${prefix}$$`;
      continue;
    }
    const start = open.exec(line);
    if (!start) continue;
    for (let j = i + 1; j < lines.length; j += 1) {
      const end = close.exec(lines[j] ?? "");
      if (end) {
        lines[i] = `${start[1] ?? ""}$$`;
        lines[j] = `${end[1] ?? ""}$$`;
        i = j;
        break;
      }
    }
  }
  return lines.join("\n");
}

function inline(text: string): string {
  return text
    .replace(
      /\\\[([\s\S]*?)\\\]/g,
      (_all, body: string) => `$$${body.trim()}$$`,
    )
    .replace(
      /\\\(([\s\S]*?)\\\)/g,
      (_all, body: string) => `$$${body.trim()}$$`,
    );
}

function convert(text: string): string {
  return inline(displayLines(text));
}

export function normalizeMath(text: string): string {
  if (!text.includes("\\(") && !text.includes("\\[")) return text;
  let out = "";
  let at = 0;
  for (const [start, end] of codeRanges(text)) {
    if (start < at) continue;
    out += convert(text.slice(at, start)) + text.slice(start, end);
    at = end;
  }
  return out + convert(text.slice(at));
}
