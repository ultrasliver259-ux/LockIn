// Models often write LaTeX as \( … \) and \[ … \]. remark-math only reads
// dollar delimiters, and single-dollar math is off so prices such as "$5 and
// $10" stay text. This rewrites the backslash forms to double dollars outside
// code. An unclosed delimiter, such as one still streaming, is left as text.

const code = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/;

function convert(text: string): string {
  return text
    .replace(
      /^([ \t>]*)\\\[([\s\S]*?)\\\][ \t]*$/gm,
      (_all, prefix: string, body: string) =>
        `${prefix}$$\n${prefix}${body.trim()}\n${prefix}$$`,
    )
    .replace(
      /\\\[([\s\S]*?)\\\]/g,
      (_all, body: string) => `$$${body.trim()}$$`,
    )
    .replace(
      /\\\(([\s\S]*?)\\\)/g,
      (_all, body: string) => `$$${body.trim()}$$`,
    );
}

export function normalizeMath(text: string): string {
  return text
    .split(code)
    .map((part, index) => (index % 2 === 1 ? part : convert(part)))
    .join("");
}
