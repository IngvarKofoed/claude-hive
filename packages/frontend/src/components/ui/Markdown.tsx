import { memo } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import styles from "./Markdown.module.css";

/** Where the Markdown sits: a bubble or feed entry (`chat`), after a chip or a label (`inline`), or the page look. */
export type MarkdownVariant = "chat" | "inline";

type Plugins = NonNullable<Options["remarkPlugins"]>;

// Kept at module level, so a re-render hands react-markdown the same arrays and objects and memo isn't defeated.
const PAGE_PLUGINS: Plugins = [remarkGfm];
/** Only `~~text~~` strikes through, so "~5 min" stays as written, and a single line break stays a line break. */
const CHAT_PLUGINS: Plugins = [[remarkGfm, { singleTilde: false }], remarkBreaks];
const UNWRAP_PARAGRAPHS = ["p"];

/** An address that leads somewhere from the hive page. Anything else, a relative file path included, is only text. */
function isAddress(url: unknown): url is string {
  return typeof url === "string" && /^(?:https?|mailto):/i.test(url);
}

/**
 * Links open in a new tab, and only real addresses are links. react-markdown's own URL transform has already emptied
 * `javascript:` and the like. An image is never loaded: it's a link to its address, named by its alt text.
 */
const COMPONENTS: Components = {
  a({ href, children }) {
    if (!isAddress(href)) return <span>{children}</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  img({ src, alt }) {
    if (!isAddress(src)) return <span>{alt}</span>;
    return (
      <a href={src} target="_blank" rel="noopener noreferrer">
        {alt || src}
      </a>
    );
  },
};

/**
 * Markdown written by a session, rendered with GitHub's extensions. Left without a variant it's the page look (a spec,
 * a report's summary). Colors come from the container through `--md-fill`, `--md-border`, `--md-quote-text` and
 * `--md-link`.
 */
export const Markdown = memo(function Markdown({ children, variant }: { children: string; variant?: MarkdownVariant }) {
  if (variant === "chat") {
    return (
      <div className={styles.md} data-variant="chat">
        <ReactMarkdown remarkPlugins={CHAT_PLUGINS} components={COMPONENTS}>
          {children}
        </ReactMarkdown>
      </div>
    );
  }
  if (variant === "inline") {
    return (
      <span className={styles.md} data-variant="inline">
        <ReactMarkdown
          remarkPlugins={CHAT_PLUGINS}
          components={COMPONENTS}
          disallowedElements={UNWRAP_PARAGRAPHS}
          unwrapDisallowed
        >
          {children}
        </ReactMarkdown>
      </span>
    );
  }
  return (
    <div className={styles.markdown}>
      <ReactMarkdown remarkPlugins={PAGE_PLUGINS} components={COMPONENTS}>
        {children}
      </ReactMarkdown>
    </div>
  );
});

/** The text without `**`, `*`, backticks and link syntax (`[x](y)` and `![x](y)` become `x`), for a `title` tooltip. */
export function markdownToPlain(text: string): string {
  return text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`]/g, "");
}
