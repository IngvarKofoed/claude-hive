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
 * The Outcome's Nothing to try label at the start of a trimmed line, the colon inside or outside the bold, any case;
 * group 1 is what follows it on the line (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md).
 */
const NOTHING_TO_TRY = /^\*\*nothing to try(?::\*\*|\*\*:)(.*)$/i;
/** What ends What you get and How to verify besides a heading: a bold label, or the Nothing to try label with its reason. */
const endsPart = (line: string) => BOLD_LABEL.test(line) || HEADING.test(line) || NOTHING_TO_TRY.test(line.trim());

/**
 * The Markdown under the Outcome's "What you get" label, trimmed; null when there's none
 * (docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md). It reads the Outcome chapter as `specChapters`
 * does, and runs to the next bold label, such as `**How to verify:**`, a heading, a `**Nothing to try:**` line, or the
 * chapter's end. An indented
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
      } else if (endsPart(line)) {
        break;
      }
    }
    taken?.push(line);
  }
  const text = taken?.join("\n").trim();
  return text ? text : null;
}

/** The Outcome's How to verify label, on a trimmed line: the colon inside or outside the bold, any case. */
const HOW_TO_VERIFY = /^\*\*how to verify(?::\*\*|\*\*:)$/i;
/** A list marker: `-`, `*`, `+`, or `1.` / `1)`, followed by a space or the line's end. */
const BULLET = /^( *)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*)$/;

/**
 * The bullets under the Outcome's "How to verify" label, each as Markdown text
 * (docs/specs/2026-12-02-tester-in-check-for-web-apps.md); `[]` when there's no spec, Outcome, label or bullet. It reads
 * the Outcome chapter as `whatYouGet` does and runs to the next bold label, a heading, a `**Nothing to try:**` line
 * (whatever follows it on the line, so a reason there never joins the last bullet), or the chapter's end. A bullet
 * is a top-level one: its line without the marker, with its continuation lines and sub-bullets. A bullet marker at the
 * first bullet's indentation or less starts the next bullet. Text before the first bullet is skipped. Fenced code is
 * part of the open bullet and is never read as a bullet, label or heading.
 *
 * Indentation: the common indent of the wrapped continuation lines and fence lines (the 2 spaces of a hard wrap) is
 * stripped from them, so they read as Markdown under the bullet's text. Sub-bullet lines keep their own indentation.
 */
export function howToVerify(specText: string | null): string[] {
  const outcome = specText === null ? undefined : specChapters(specText, ["Outcome"])[0];
  if (outcome === undefined) return [];
  const bullets: { lines: string[]; plain: Set<number> }[] = [];
  let current: { lines: string[]; plain: Set<number> } | null = null;
  let baseIndent = 0;
  let started = false;
  let fence: string | null = null;
  const indentOf = (line: string) => line.length - line.trimStart().length;
  // Lines that aren't sub-bullets (wrapped text, fence lines, blanks) are the ones whose common indent is stripped.
  const push = (line: string, plain: boolean) => {
    if (!current) return;
    if (plain) current.plain.add(current.lines.length);
    current.lines.push(line);
  };
  for (const line of outcome.split("\n")) {
    if (fence !== null) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = null;
      push(line, true);
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (!started) {
      // A fence before the label can hold its look-alike; it is skipped, not read.
      if (open) fence = open;
      else if (HOW_TO_VERIFY.test(line.trim())) started = true;
      continue;
    }
    if (open) {
      fence = open;
      push(line, true);
      continue;
    }
    if (endsPart(line)) break;
    const bullet = BULLET.exec(line);
    const markerIndent = bullet?.[1]?.length ?? 0;
    if (bullet && (current === null || markerIndent <= baseIndent)) {
      if (current === null) baseIndent = markerIndent;
      current = { lines: [bullet[2] ?? ""], plain: new Set() };
      bullets.push(current);
    } else {
      push(line, !bullet);
    }
  }
  return bullets.map(({ lines, plain }) => {
    const filled = [...plain].filter((i) => (lines[i] ?? "").trim() !== "");
    const strip = filled.length === 0 ? 0 : Math.min(...filled.map((i) => indentOf(lines[i] ?? "")));
    return lines.map((line, i) => (plain.has(i) ? line.slice(Math.min(strip, indentOf(line))) : line)).join("\n").trim();
  });
}

/**
 * Why the card has nothing to try by hand, from the `**Nothing to try:**` label in the spec's Outcome, as one
 * paragraph; null when there's no spec, no Outcome, no label, or no reason
 * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md). It reads the Outcome chapter as `whatYouGet`
 * does. The label matches at the start of a trimmed line, the colon inside or outside the bold, in any case, and
 * never inside a code fence. The reason is the rest of the label's line, then the lines up to the next bold label,
 * heading or the chapter's end, fenced code left out, with its whitespace collapsed.
 */
export function nothingToTry(specText: string | null): string | null {
  const outcome = specText === null ? undefined : specChapters(specText, ["Outcome"])[0];
  if (outcome === undefined) return null;
  let taken: string[] | null = null;
  let fence: string | null = null;
  for (const line of outcome.split("\n")) {
    if (fence !== null) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = null;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (open) {
      fence = open;
      continue;
    }
    if (taken === null) {
      const label = NOTHING_TO_TRY.exec(line.trim());
      if (label) taken = [label[1] ?? ""];
      continue;
    }
    if (endsPart(line)) break;
    taken.push(line);
  }
  const reason = taken?.join(" ").replace(/\s+/g, " ").trim();
  return reason ? reason : null;
}
