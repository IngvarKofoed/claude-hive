# A Thinking… line that moves

While a session works, the activity line under its chat ("Thinking…", or a tool's line such as "running npm test…")
is a still, muted, italic line, so nothing at a glance sets a working line apart from the rest of the log. This gives
the line two quiet motions: the hive's logo in front of it, its three cells lighting up in turn, and a lighter band
sweeping slowly across the words. It's done in CSS alone, in one new `ActivityLine` component that card chats,
project chats and the Sessions feed share, with macOS Reduce motion turning it into a still form. The motion marks a
line as a working line; it isn't proof that the page is live, and a page that lost the hive keeps its last line
moving.

## Outcome

**What you get:**

- While a session works, its activity line has the hive's logo in front, in the header's colors, its cells
  brightening one after another (top, right, left), and a lighter band sweeping across the words.
- The same in card chats, project chats and a session's feed on the Sessions page, for "Thinking…" and for tool lines.
- A wait's line stays as it is today, with no logo and no motion: "Waiting for the limit · resets 15:50", "Trying
  again in 24 s", and Ship's "Trying the committer again in 30 s". So does the line while the session waits for your
  answer to a question or a permission, in a chat and in the Sessions feed.
- With macOS Reduce motion on, nothing moves: the logo stands still at full strength and the words are plain grey.

**How to verify:**

- Send a message on a Refine card: while the product owner works, the line under the chat shows the moving logo and
  band on "Thinking…", keeps moving without a jump when it changes to a tool's line, and goes when the reply streams
  in. The same holds in a project chat, and at the bottom of the running session's feed on the card's Sessions page.
- Switch Settings' Theme between Light and Dark while the line shows: the logo keeps the header's colors (orange top
  cell) and the band stays lighter than the words in both. Settings' Animation switch off changes nothing here.
- Turn on Reduce motion (System Settings › Accessibility › Display) while the line shows: it stops at once, logo
  still and words plain grey; turned off, it moves again without a reload.
- The page's accessibility tree reads the line as its words only ("Thinking…"), and a card waiting for the limit shows
  its wait line still, with no logo. When a running session asks you a question, its feed on the Sessions page ends
  in a still line, and the line moves again once you answer.

## Key decisions

- **One `ActivityLine` component for both logs** (new). `components/ActivityLine.tsx` renders the line for `ChatLog`
  and `SessionFeed`, which today each draw it as a `<p>` with their own copy of the same `.activity` style. Both
  copies go; the line's look lives in one module.
- **Which lines move** (extends). `ActivityLine` takes `working`. `ChatLog` passes it for every line but a wait's:
  one from `waitLine`, the committer's retry line, which `chat.activity` now flags as a wait, or a tool's line left
  above an open question or permission (`pending`). `SessionFeed` passes it unless the session waits for your answer. When a line shows, and its words, don't change: `ChatLog`'s `line` and
  `activityLine()` stay as they are.
- **Two flags tell a wait from work** (extends). `chat.activity` gains an optional `wait: true`, sent only with the
  committer's "Trying the committer again in …"; `SessionSummary` gains `asking`, true while an unanswered question or
  permission of that session waits for you. Both are shared types, followed through in backend and frontend at once.
- **The logo's shape comes from `HiveMark`** (extends). `HiveMark.tsx` exports its three cells' points as
  `HIVE_CELLS`, and draws from it; `ActivityLine` draws its own small SVG from the same points, so its cells can carry
  their own classes. Its colors are the header's tokens, `--color-logo` and `--color-logo-accent`, reused as they are.
- **CSS animation, no JavaScript timing** (new). `@keyframes` in `ActivityLine.module.css` animate the cells'
  `opacity` and the words' `background-position`. Unlike the comb, nothing runs on timers or
  `requestAnimationFrame`, and the browser pauses it in a hidden tab. The only `@keyframes` so far is the Usage
  page's spinner.
- **Reduce motion through `useReducedMotion()`** (reuses). `ActivityLine` reads the hook, as `DESIGN-PRINCIPLES.md`
  asks of anything that moves, and sets `data-still`; the CSS stops both animations on it. Settings' Animation switch
  (`useAnimation()`) isn't read: it stays Home's comb's alone.
- **The words stay plain text** (reuses). The logo is `aria-hidden`, like `HiveMark`; the words are the line's only
  text, in one `<span>`, so screen readers and tests that look for "Thinking…" find what they find today.
- **Five tokens and one dark value** (extends). The band's color, the logo's size, a cell's dim strength and the two
  durations go in `tokens.css`, next to the logo's block.

## Goals

- Set a working session's line apart at a glance: it moves while the session works, and a wait's line doesn't.
- Keep the motion quiet, in the hive's own look, and off under Reduce motion.

## Non-goals

- Changing when the line shows or what it says (no rotating words).
- Moving a wait's line, the ▶ working badge on tiles and mini tiles, the Usage page's spinner, the streaming bubble,
  or the header's own mark.
- A switch of its own, or tying it to Settings' Animation switch.

## Design

### The component

`ActivityLine({ text, working })` renders:

```tsx
<p className={styles.line} data-working={working || undefined} data-still={still || undefined}>
  {working ? <svg className={styles.logo} viewBox="0 0 32 32" aria-hidden="true" focusable="false">…</svg> : null}
  <span className={styles.words}>{text}</span>
</p>
```

- **`.line`** carries today's look: `--color-text-muted`, `--text-md`, italic, in the log's `--font-chat`. With
  `data-working` it's a row: `display: flex`, `align-items: flex-start`, `gap: var(--space-2)`,
  `align-self: flex-start` (so it hugs its words inside the log's column) and `max-width: 100%`.
- **The logo** is three `<polygon>`s from `HIVE_CELLS`, each with `stroke-width` 1.5 and a round join as in
  `HiveMark`: the top cell in `--color-logo-accent`, the left and right in `--color-logo`, fill and stroke alike. It's
  `--activity-logo-size` square, `flex: none`, and centred on the first line of words
  (`margin-top: calc((1lh - var(--activity-logo-size)) / 2)`), so a tool line that wraps keeps it beside its start.
- **The words** are kept as the same element while the text changes ("Thinking…" → "reading src/x.ts…" →
  "Thinking…"), so the band carries on without restarting. React does this already, as long as `ActivityLine` stays
  at the same place in the tree; a wait's line swapping in is a plain re-render of the same `<p>`.

### The motion

- **The cells take turns.** One `@keyframes` on `opacity`: `--activity-logo-dim` at 0% and 100%, 1 at 20%,
  `--activity-logo-dim` again at 50%, `ease-in-out`, over `--activity-logo-turn`, forever. All three cells run it,
  offset by a third of a turn through negative `animation-delay`s: right `calc(var(--activity-logo-turn) * -2 / 3)`,
  left `calc(var(--activity-logo-turn) / -3)`, so they peak top, right, left, round and round.
- **The band sweeps.** The words are painted with a gradient clipped to the text (`background-clip: text`, with the
  `-webkit-` form too, and `color: transparent`): `--color-text-muted` from 0% to 40%, `--color-activity-band` at
  50%, muted again from 60% to 100%, `background-size: 300% 100%`. One `@keyframes` moves `background-position` from
  `100% 0` to `0% 0`, `linear`, over `--activity-sweep`. The band enters at the left, crosses the words and leaves on
  the right, and is out of sight for part of each sweep, which reads as a pause. A `--space-1` right padding on the
  words keeps the clip from cutting the italic's last glyph.
- **The still form** (`data-still`): `animation: none` on the cells and the words, which leaves the cells at full
  strength; the words drop the gradient and are plain `--color-text-muted`. A line without `data-working` never had
  either.

`ActivityLine` calls `useReducedMotion()` itself, so turning Reduce motion on or off while a line shows takes effect
at once. In jsdom the hook reads false, so tests see the moving form unless they mock `matchMedia`.

### Tokens

In `tokens.css`, after the logo's block:

| Token | Light | Dark |
| --- | --- | --- |
| `--color-activity-band` | `#c4c3bb` | `#f2f2f2` |
| `--activity-logo-size` | `18px` | |
| `--activity-logo-dim` | `0.3` | |
| `--activity-logo-turn` | `2400ms` | |
| `--activity-sweep` | `2600ms` | |

The band is lighter than the muted words in both themes: toward the page's white in Light, toward white text in
Dark. The logo needs no dark value: `--color-logo` follows `--color-text`, and `--color-logo-accent` already has its
dark orange. `styles/rules.test.ts` holds as is: the dark block redefines only a name the light block has.

### Call sites

- **`ChatLog`**: `{line ? <ActivityLine text={line} working={waitLine === null && !(activity && activityWait) && !pending} /> : null}`,
  in place of today's `<p className={styles.activity}>`, with a new `activityWait` prop. Its `.activity` rule goes.
- **`SessionFeed`**: `{line ? <ActivityLine text={line} working={!session.asking} /> : null}`. Its `.activity` rule
  goes.
- **`HiveMark`**: draws from the exported `HIVE_CELLS` (top, left, right). Its markup doesn't change, so
  `HiveMark.test.tsx` holds, and `public/favicon.svg` still shares the points.

### Lines that wait

Three lines show while the session isn't working, and none comes from `waitLine`:

- **The committer's retry line.** Ship's landing retries the committer inside itself, keeping the project's lock, so it
  isn't a `Card.waiting` wait: `Hive` sends "Trying the committer again in 30 s" as a `chat.activity` (`hive.ts`,
  the committer's retry loop). That emit adds `wait: true`; every other `chat.activity`, the `null` that ends the wait
  included, leaves it out. `cardState` keeps it as `CardLive.activityWait` beside `activity`, set from each
  `chat.activity` and cleared where `activity` is. `Chat` takes `activityWait` and hands it to `ChatLog`; the card
  page's three `Chat`s pass `live.activityWait`. A project chat never sends it.
- **A feed whose session asks you.** `activityLine()` shows "Thinking…" for any running turn, and the feed has no
  `pending` check as `ChatLog` has, so a turn that waits hours for your answer would move all that time.
  `Hive.sessionSummary` sets `SessionSummary.asking` when the card's open pending item (`openPendingFor`) is a
  `question` or `permission` on this session. `useSessionFeedLive` also refetches on `pending.updated` for its card,
  so the line goes still as the question opens and moves again once it's answered or chatted about. The line still
  shows, with its words: only its motion depends on `asking`.
- **A chat's tool line above an open permission.** In a card chat or a project chat, a question clears the activity
  (`AskUserQuestion` has no tool line) and an open question holds "Thinking…" back, but a permission request leaves the
  tool's line ("running npm test…") above its card. `ChatLog` already has `pending`, so it passes `working` false
  while one is open, and the line stands still, as the same session's line does in its feed.

### Docs

`DESIGN-PRINCIPLES.md`'s "Motion follows macOS Reduce motion" bullet names the activity line as the second thing that
moves, with its still form, and says a CSS animation follows the hook through a `data-` attribute. `ARCHITECTURE.md`'s
Frontend section gets a short paragraph on the activity line: one component, which lines move, CSS only, and that the
Animation switch is the comb's alone.

## Open questions

- **Q:** Under Reduce motion, should the line drop the logo and look exactly as today? **Default:** no, keep the
  logo, still and at full strength. The mockup's Reduce motion switch showed it that way, and the line keeps one shape
  whether it moves or not.
- **Q:** Should a line that has shown for a long time (a tool running for minutes) slow down or stop moving?
  **Default:** no. Moving is the point while the session works, and the turn ending takes the line away.

## Alternatives considered

- **`@media (prefers-reduced-motion: reduce)` in the module instead of the hook.** Just as live and no JavaScript, but
  it's a second way of reading Reduce motion beside the one `DESIGN-PRINCIPLES.md` names, and jsdom can't check it.
- **Pass a `className` into `HiveMark` and style its cells from outside.** Its `.mark` size would fight the line's on
  equal specificity, and the line's CSS would reach into another component's markup by position.
- **Draw it on a canvas, as the comb does.** A canvas earns its keep for hundreds of cells; for three polygons and a
  band, CSS is less code and pauses itself.
- **A single pulsing hexagon, grey or orange.** Shown in the mockup first; the person picked the hive's logo in its own
  colors, its cells in turn.
- **Tie the motion to the page's connection**, still when the stream errors or goes quiet, or leave that to a "lost
  contact with the hive" sign of its own. The person kept CSS only and had the goal say what the motion does mean.
- **Let the asking feed and the committer's retry line move**, or make only the feed still. The person had both stay
  still, as the brief says a retry's line does.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One new component with its stylesheet, a handful of tokens, two call sites, a
  one-line export from `HiveMark`, and two small flags carried from the backend through the shared types. The
  backend part is a field and an emit, too small to hand off, and checking the motion in both themes and under Reduce
  motion wants the one context that built it.

## Amendments

- 2026-12-01: A chat's line stands still while a question or permission waits for you: `ChatLog` passes `working`
  false while `pending` is open, in the Outcome, Which lines move, Call sites and Lines that wait. The code was fixed to
  match the goal that a wait's line doesn't move, and the spec now says so.
