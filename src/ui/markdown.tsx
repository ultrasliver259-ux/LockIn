import "katex/dist/katex.min.css";
import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeKatex, { type Options as KatexOptions } from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { normalizeMath } from "../model/math.ts";

// Model replies are untrusted. Raw HTML is dropped (skipHtml), the Markdown
// tree is sanitized with the GitHub schema before math is rendered, links are
// shown as text so a reply cannot navigate the app's webview, and images are
// shown as their alt text so a reply cannot make the app fetch anything.
// KaTeX runs with trust off, which disables \href, \url, \includegraphics and
// \html* commands, and with limits on size and macro expansion.

const schema = {
  ...defaultSchema,
  tagNames: (defaultSchema.tagNames ?? []).filter(
    (tag) => tag !== "img" && tag !== "a",
  ),
  strip: [...(defaultSchema.strip ?? []), "img"],
};

function katex(streaming: boolean): KatexOptions {
  return {
    trust: false,
    strict: "ignore",
    maxSize: 20,
    maxExpand: 200,
    output: "htmlAndMathml",
    // While a reply streams, half-written math shows as plain source text
    // instead of flashing as an error.
    errorColor: streaming ? "inherit" : "var(--warning)",
  };
}

const components: Components = {
  // A reply's headings sit below the page and panel headings.
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h4>{children}</h4>,
  h3: ({ children }) => <h5>{children}</h5>,
  h4: ({ children }) => <h6>{children}</h6>,
  h5: ({ children }) => <h6>{children}</h6>,
  h6: ({ children }) => <h6>{children}</h6>,
  table: ({ children }) => (
    <div className="markdown-table">
      <table>{children}</table>
    </div>
  ),
};

function Reply({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <div className="markdown">
      <Markdown
        skipHtml
        remarkPlugins={[
          remarkGfm,
          [remarkMath, { singleDollarTextMath: false }],
        ]}
        rehypePlugins={[
          [rehypeSanitize, schema],
          [rehypeKatex, katex(streaming)],
        ]}
        components={components}
      >
        {normalizeMath(text)}
      </Markdown>
    </div>
  );
}

export const MarkdownReply = memo(Reply);
