// Text-only HTML reader for pages a student saved from their own portal.
// It never builds a DOM, loads resources or runs scripts. Script, style,
// template and comment content is discarded before tokenizing.

export type Block =
  | { type: "heading"; level: number; text: string }
  | {
      type: "table";
      caption: string;
      rows: string[][];
      /** Parallel to rows: each cell's colspan where the cell starts, and 0
       * for a column covered by the cell before it. A blank cell is 1. */
      spans: number[][];
      /** Parallel to rows: the number in a Jupiter Ed goassign(N) handler on
       * the row or its row group, or null. Nothing else from attributes. */
      refs: (string | null)[];
    };

export interface HtmlDoc {
  title: string;
  blocks: Block[];
  /** Hosts named in "saved from" comments or canonical links, lowercased. */
  hosts: string[];
}

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  check: "✓",
};

export function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (all, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : "\uFFFD";
    }
    return NAMED[body.toLowerCase()] ?? all;
  });
}

function hostsOf(src: string) {
  const hosts = new Set<string>();
  const re =
    /(?:saved from url=\(\d+\)|<link[^>]+rel=["']?canonical["']?[^>]+href=["']?|<base[^>]+href=["']?)(https?:\/\/([^/"'\s>:]+))/gi;
  for (const m of src.matchAll(re)) hosts.add(m[2].toLowerCase());
  return [...hosts];
}

const BLOCK_BREAK = /^(?:br|p|div|li|tr|td|th|h[1-6]|caption|section|article)$/;

export function readHtml(src: string): HtmlDoc {
  const hosts = hostsOf(src);
  const body = src
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(
      /<(script|style|template|noscript|svg|math|iframe|object)\b[\s\S]*?(?:<\/\1\s*>|$)/gi,
      " ",
    );
  const blocks: Block[] = [];
  let title = "";
  let inTitle = false;
  let heading: { level: number; text: string; tag: string } | null = null;
  type T = {
    caption: string;
    rows: string[][];
    spans: number[][];
    refs: (string | null)[];
    group: string | null;
    cell: string | null;
    span: number;
    inCaption: boolean;
  };
  const tables: T[] = [];
  const top = () => tables[tables.length - 1];
  const append = (text: string) => {
    if (inTitle) title += text;
    else if (heading) heading.text += text;
    else if (top()?.inCaption) top().caption += text;
    else if (top() && top().cell !== null) top().cell += text;
  };
  const newRow = (t: T, ref: string | null = null) => {
    t.rows.push([]);
    t.spans.push([]);
    t.refs.push(ref ?? t.group);
  };
  const closeCell = (t: T) => {
    if (t.cell === null) return;
    if (!t.rows.length) newRow(t);
    const row = t.rows[t.rows.length - 1];
    const spans = t.spans[t.spans.length - 1];
    row.push(clean(t.cell));
    spans.push(t.span);
    // A cell spanning several columns keeps later cells under their header.
    for (let i = 1; i < t.span; i++) {
      row.push("");
      spans.push(0);
    }
    t.cell = null;
  };
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;
  for (const m of body.matchAll(re)) {
    if (m[4] !== undefined || m[0] === "<") {
      append(decodeEntities(m[4] ?? "<"));
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    const attrs = m[3] ?? "";
    if (BLOCK_BREAK.test(tag)) append(" ");
    const h = /^h([1-6])$/.exec(tag);
    const role = /\brole\s*=\s*["']?heading/i.test(attrs);
    if (tag === "title") inTitle = !closing;
    else if (!closing && (h || role)) {
      flushHeading();
      heading = { level: h ? +h[1] : ariaLevel(attrs), text: "", tag };
    } else if (closing && heading?.tag === tag) {
      flushHeading();
    } else if (tag === "table") {
      if (!closing)
        tables.push({
          caption: "",
          rows: [],
          spans: [],
          refs: [],
          group: null,
          cell: null,
          span: 1,
          inCaption: false,
        });
      else {
        const t = tables.pop();
        if (t) {
          closeCell(t);
          const keep = t.rows.map((r) => r.some((c) => c !== ""));
          blocks.push({
            type: "table",
            caption: clean(t.caption),
            rows: t.rows.filter((_, i) => keep[i]),
            spans: t.spans.filter((_, i) => keep[i]),
            refs: t.refs.filter((_, i) => keep[i]),
          });
        }
      }
    } else if (top()) {
      const t = top();
      if (tag === "caption") t.inCaption = !closing;
      else if (tag === "tbody" || tag === "thead" || tag === "tfoot") {
        closeCell(t);
        t.group = closing ? null : rowRef(attrs);
      } else if (tag === "tr") {
        closeCell(t);
        if (!closing) newRow(t, rowRef(attrs));
      } else if (tag === "td" || tag === "th") {
        closeCell(t);
        if (!closing) {
          if (!t.rows.length) newRow(t);
          t.cell = "";
          t.span = colspan(attrs);
        }
      }
    }
  }
  flushHeading();
  return { title: clean(title), blocks, hosts };

  function flushHeading() {
    if (!heading) return;
    const text = clean(heading.text);
    if (text) blocks.push({ type: "heading", level: heading.level, text });
    heading = null;
  }
}

/** Jupiter Ed assignment rows open with goassign(N). Only the number is
 * kept. */
function rowRef(attrs: string) {
  const m = /\bgoassign\(\s*(\d{1,12})\s*[,)]/.exec(attrs);
  return m ? m[1] : null;
}

function colspan(attrs: string) {
  const m = /\bcolspan\s*=\s*["']?(\d{1,3})/i.exec(attrs);
  return m ? Math.min(Math.max(+m[1], 1), 20) : 1;
}

function ariaLevel(attrs: string) {
  const m = /aria-level\s*=\s*["']?(\d)/i.exec(attrs);
  return m ? +m[1] : 2;
}

function clean(text: string) {
  return text.replace(/\s+/g, " ").trim();
}
