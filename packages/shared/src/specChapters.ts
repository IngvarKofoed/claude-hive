/** The spec's chapters shown open above the full spec (docs/changelog/2026-11-28-spec-outcome-and-key-decisions.md). */
export const OPEN_CHAPTERS = ["Outcome", "Key decisions"];

/**
 * The named `##` chapters of a spec's Markdown, each with its own heading, in the order the spec has them. A chapter
 * runs to the next `#` or `##` heading. Names match without regard to case, and a `#` inside a fenced code block
 * isn't a heading.
 */
export function specChapters(text: string, names: string[] = OPEN_CHAPTERS): string[] {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const chapters: string[] = [];
  let current: string[] | null = null;
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (fence !== null) {
      // A closing fence carries no info string: "```ts" inside a ``` block is code.
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = null;
    } else {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (open) fence = open;
      // An empty "##" is a heading too, and ends a chapter.
      const heading = open ? null : /^ {0,3}(#{1,2})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line);
      if (heading) {
        if (current) chapters.push(current.join("\n").trim());
        current = heading[1] === "##" && wanted.has((heading[2] ?? "").toLowerCase()) ? [line] : null;
        continue;
      }
    }
    current?.push(line);
  }
  if (current) chapters.push(current.join("\n").trim());
  return chapters;
}

/** The Outcome's start label, on a trimmed line: `**What you get:**`, the colon inside or outside the bold, any case. */
const WHAT_YOU_GET = /^\*\*what you get(?::\*\*|\*\*:)$/i;
/** A bold label ends What you get: an unindented line that is only bold text ending in a colon. */
const BOLD_LABEL = /^\*\*[^*]+(?::\*\*|\*\*:)[ \t]*$/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;

/**
 * The Markdown under the Outcome's "What you get" label, trimmed; null when there's none
 * (docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md). It reads the Outcome chapter as `specChapters`
 * does, and runs to the next bold label, such as `**How to verify:**`, a heading, or the chapter's end. An indented
 * all-bold line (a hard-wrapped bullet's continuation), a bold line with no colon and anything inside a code fence
 * never end it.
 */
export function whatYouGet(specText: string | null): string | null {
  const outcome = specText === null ? undefined : specChapters(specText, ["Outcome"])[0];
  if (outcome === undefined) return null;
  let taken: string[] | null = null;
  let fence: string | null = null;
  for (const line of outcome.split("\n")) {
    if (fence !== null) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = null;
    } else {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (open) {
        fence = open;
      } else if (taken === null) {
        if (WHAT_YOU_GET.test(line.trim())) taken = [];
        continue;
      } else if (BOLD_LABEL.test(line) || HEADING.test(line)) {
        break;
      }
    }
    taken?.push(line);
  }
  const text = taken?.join("\n").trim();
  return text ? text : null;
}
