# What you get on Home's Refine and Spec entries

A Refine or Spec entry on Home says the brief or spec is ready and offers Good, Review or Sign off, but not what the
card will deliver, so you open the card to judge it. This card puts that on the entry. Every Spec entry shows the
spec's **What you get** bullets from its Outcome, and every Refine entry shows the brief's **What done looks like**
bullets. They sit open in a grey panel under the entry's line or question and above its buttons. Before there's
anything to show, a muted line says so instead. The server cuts the bullets out of the spec with the same chapter
reader the card page's Spec view uses, moved into the shared package, so Home and the card page show the same words.
The list already reloads when the spec or the brief changes, so the panel follows without a page reload.

## Outcome

**What you get:**

- **What you get on every Spec entry** on Home: a grey panel with the spec's What you get bullets, bold, quotes and
  code as written, under the entry's line or question and above its buttons. Ready, sign off, review again, your
  turn, a question, a permission and stuck entries all show it.
- **What done looks like on every Refine entry,** in the same panel, with the brief's bullets.
- **A muted line instead of the panel** while there's nothing to show: "No spec yet" or "No brief yet", and "Nothing
  under What you get yet" or "Nothing under What done looks like yet" for a spec or brief without such bullets.
- **The panel stays current without a reload** when the spec writer changes the spec or the product owner the brief.

**How to verify:**

- With a card in Spec whose spec has an Outcome, open Home. The entry shows a "What you get" panel above its buttons,
  with the same bullets, in the same words and bold, as the Outcome on the card page's Spec view.
- With a card in Refine whose product owner has written the brief, the entry shows a "What done looks like" panel with
  the bullets from the brief on the card page.
- A Spec card whose spec file isn't written yet shows "No spec yet", muted, with no panel. A Refine card whose product
  owner hasn't called `write_brief` yet shows "No brief yet".
- Keep Home open and edit a bullet under What you get in the card's spec file in an editor. The entry shows the new
  words within a few seconds, without a reload. Mockup, Try it and Ship entries look as they did.

## Key decisions

- **`specChapters` moves to the shared package** (extends). It moves from `frontend/src/components/specChapters.ts` to
  `packages/shared/src/specChapters.ts`, with its test, and `SpecView` imports it from `@hive/shared`. The shared
  package already holds pure functions both sides run, such as `laneActions` and `turnStatusLine`.
- **The server cuts out What you get** (extends `ForYouItem`). A new `whatYouGet(specText)` beside `specChapters`
  finds the Outcome chapter with it and returns the Markdown under its What you get label. `Hive.forYou()` runs it on
  the spec text it already reads for every Spec card, and the entry carries only those lines. This follows the
  Try it entry's `app` (server-worded), not the mockup link (built on the page): the page would otherwise need the
  whole spec on every Home reload, and the shared helper still leaves one copy of the rule.
- **What you get ends at the next bold label** (new). In the Outcome chapter it starts after the line that is only
  `**What you get:**` and runs to the next bold label, such as `**How to verify:**`, or to a heading, or to the
  chapter's end. A bold label is an unindented line, outside a code fence, that is only bold text ending in a colon,
  so an indented all-bold continuation line of a hard-wrapped bullet never ends it. All 65 specs on main write both labels exactly so, as `format.md`'s template does.
- **One field for both lanes, set by lane** (extends `ForYouItem`, reuses the Mockup line's rule).
  `whatYouGet: ForYouWhatYouGet | null`, filled for a card in Refine or Spec, whatever the entry's kind, and null
  elsewhere: the spec's Markdown, the brief's bullets, or a line when there's nothing to show.
- **Drawn as the card page draws them** (reuses). The spec's lines go through `Markdown` in its page look, with no
  variant, as `SpecView` renders the Outcome. The page look matters: specs hard-wrap their bullets, and the chat
  variant's line breaks would cut them mid-sentence. The brief's bullets are plain text, as `BriefPanel` lists them.
- **A grey panel, no new tokens** (new on Home). The approved look: `--color-surface-muted` with a small muted label,
  in `ForYouEntry.module.css`. The muted line reuses the entry's `.appLine`.
- **No new events** (reuses). `ForYouProvider` already reloads on `spec.updated`, which the spec watcher sends when
  the file changes, and on `card.updated`, which `write_brief` sends.

## Goals

- Judge a brief or a spec from its Home entry, and say Good, Review or Sign off there, without opening the card.
- One way to find a spec's Outcome, so Home can't show other words than the card page.

## Non-goals

- How to verify, Key decisions or the rest of the brief on Home: only What you get and What done looks like.
- Folding the panel behind a click.
- Entries in other lanes, such as Mockup, Try it and Ship.
- Any change to the card page's Spec or brief view as you see it, or to what the spec writer and product owner write.
- The other two readers of the Outcome: Try it's test guide (`outcomeSection` in `frontend/src/components/outcome.ts`)
  and the committer's fallback message in `Hive.commitMessage`, which splits on `**What you get:**` itself.

## Design

### Finding What you get

`packages/shared/src/specChapters.ts` holds `OPEN_CHAPTERS` and `specChapters`, moved as they are, and the new helper:

```ts
/** The Markdown under the Outcome's "What you get" label, trimmed; null when there's none. */
export function whatYouGet(specText: string | null): string | null
```

It takes `specChapters(text, ["Outcome"])[0]`, so it reads the same chapter, case and code fences as the Spec view.
In it, the label is a line that is only `**What you get:**`, without regard to case, and with the colon inside or
outside the bold. The text runs to the first of these, and is trimmed:

- **A bold label:** an unindented line, outside a code fence, that is only bold text ending in a colon, with the colon
  inside or outside the bold, such as `**How to verify:**`. An indented line (`  **Send & sign off**`), a bold line
  with no colon, and anything inside a fence don't count, so a hard-wrapped bullet is never cut mid-way.
- **A heading line** outside a code fence.
- **The chapter's end.**

Its test covers an indented all-bold continuation line and a bold label inside a fence, neither of which ends the text. Null when the spec has no Outcome, the Outcome has no label, or nothing follows it. The text is
taken as it stands, list or not. `index.ts` exports the module, and the frontend's `specChapters.ts` is deleted.

### The server

`ForYouItem` in `packages/shared/src/index.ts` gets the field, with a doc comment naming this spec:

```ts
export type ForYouWhatYouGet =
  | { from: "spec"; markdown: string }   // the Outcome's What you get, as written
  | { from: "brief"; bullets: string[] } // the brief's What done looks like
  | { line: string };                    // nothing to show yet
```

In `Hive.forYou()` (`backend/src/hive.ts`), next to `app` and `mockup`, a small pure `entryWhatYouGet` in
`board/forYou.ts` words it from the lane, the card's `brief` and the `spec` already read there:

| Lane | Has | `whatYouGet` |
| --- | --- | --- |
| Spec | no spec path, or the file isn't written (`text` null) | `{ line: "No spec yet" }` |
| Spec | a spec where `whatYouGet()` is null | `{ line: "Nothing under What you get yet" }` |
| Spec | What you get | `{ from: "spec", markdown }` |
| Refine | no brief | `{ line: "No brief yet" }` |
| Refine | a brief whose What done looks like is empty, or only blank strings | `{ line: "Nothing under What done looks like yet" }` |
| Refine | bullets | `{ from: "brief", bullets }`, blanks left out |
| any other | | null |

The spec is read from disk already, through `refreshSpec`, for the review state, so the change adds no read. The
notifier reads `Hive.forYou()` too, but keys its waits on the card and `since`, so the field sends no notification.

### The entry

`ForYouEntry.tsx` gets a `WhatYouGet` part next to `AppLine` and `MockupLine`, rendered from `item.whatYouGet`. It
goes after them, so it sits under the line or the `PendingCard` and before the error line and the buttons:

- **`{ line }`:** a `<p>` with the `.appLine` class, as "No mockup yet".
- **Otherwise:** a `<section>` with the panel's class and `aria-label` set to its label, an `<h3>` label, "What you
  get" for the spec or "What done looks like" for the brief, then the bullets. The spec's go through
  `<Markdown>{markdown}</Markdown>`; the brief's are a plain `<ul>` of `<li>{bullet}</li>`.

The panel's CSS, in `ForYouEntry.module.css` and on tokens only: a column with a small gap, padding, `--radius-md` and
`--color-surface-muted` as its fill. It sets `--md-fill` to `--color-surface`, so inline code stands out from the grey,
as `DESIGN-PRINCIPLES.md` has containers do. The label is `--color-text-muted`, `--text-md` and semibold. The brief's
list takes the same disc, indent and gap as `Markdown`'s lists, so the two panels read alike. Both themes come from
the tokens' two values.

### Keeping it live

Nothing changes in `ForYouProvider`. A spec edit, by the spec writer or in an editor, reaches the spec watcher, whose
`refreshSpec` sends `spec.updated` when the file's hash changes, and the list reloads. `write_brief` sends
`card.updated` through `emitCard`, and the list reloads. While a session writes, its card is ▶ working and off Home,
so in practice the entry shows the new bullets as the turn ends.

### Docs

- **CONCEPT.md, The Page, Home:** after the Mockup entry's sentence, add "A Refine entry shows the brief's What done
  looks like, and a Spec entry the spec's What you get, or says there's none yet."
- **ARCHITECTURE.md, API:** the `/api/for-you` line ends "…and in Mockup, its mockup, and in Refine and Spec, what you
  get".
- **ARCHITECTURE.md, Project Structure:** the shared package's line names `specChapters.ts`, a spec's chapters and its
  What you get.
- **A changelog entry,** `docs/changelog/2026-12-01-what-you-get-on-home.md`, citing
  `2026-11-30-mockup-link-on-for-you` for the line it sits beside, and recording why the server cuts the text here.

## Open questions

- **Q:** What does the line say for a spec or brief that exists but has no such bullets? **Default:** "Nothing under
  What you get yet" and "Nothing under What done looks like yet", so it isn't mistaken for "No spec yet".
- **Q:** Should the committer's fallback message use `whatYouGet()` instead of its own split? **Default:** no, not in
  this card. It works on every spec on main, and Ship is outside the brief.
- **Q:** A spec with a long What you get makes its entry tall. Cap it? **Default:** no. The format asks for 2–4
  bullets, and the person chose always open.

## Alternatives considered

- **Send the spec text and cut it on the page,** as the mockup link is built on the page. Rejected: the whole spec
  would travel for every Spec entry on every Home reload, which follows any card's `card.updated`, to show a few lines.
- **Reuse `outcomeSection` from `outcome.ts`,** Try it's reader. Rejected: the brief asks for the Spec view's way, and
  `specChapters` is the one that knows code fences and case.
- **Render the spec's bullets in `Markdown`'s chat variant,** as the mockup's comment suggested. Rejected: its
  remark-breaks plugin turns each hard-wrapped line of a bullet into a line break.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent: the hive's Opus 5.5 developer does it itself.** Six small edits on one thread, all hanging on the
  field's shape: the helper moved and `whatYouGet` added in shared, the type, `entryWhatYouGet` and one line in
  `Hive.forYou()`, the entry's panel and CSS, then the docs and changelog. A subagent would need most of this spec to
  take any one of them.
