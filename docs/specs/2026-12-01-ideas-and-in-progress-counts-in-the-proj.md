# Ideas and in-progress counts in the Projects selector

The header's Projects selector lists projects by name only, so you can't tell which ones have work going on until you
filter to them or scan the board. Each project's row in the open selector now ends with two bare numbers,
ideas · in progress ("2 · 3"): its cards in Ideas, and its cards from Refine to Ship. Done cards never count, so
"0 · 0" reads as all done. The counts come from the board `ProjectFilterProvider` already loads and stay live from the
card events, so the server doesn't change.

## Outcome

**What you get:**

- Open the Projects selector: each project's row ends with two small grey numbers, ideas · in progress, such as
  "2 · 3", lined up down the list. "0 · 0" means the project has nothing but Done cards, or none.
- Hidden projects show their numbers too, and so does the plain line the selector shows when the hive has one project.
- Hovering a pair says what it is ("2 ideas, 3 in progress"), and a screen reader reads the same words after the
  project's name.
- The numbers follow the board as cards are added, move, land or are deleted, with no reload.

**How to verify:**

- Take a project with 2 cards in Ideas, 3 between Refine and Ship, and some in Done. Open the selector: its row ends
  "2 · 3", the same as its Ideas count and its In progress cards on Home. A project with only Done cards reads "0 · 0".
- Keep the selector open and add an idea to that project from another tab: the row reads "3 · 3" at once. Start the
  idea: "2 · 4". Delete an in-progress card: "2 · 3".
- Hide the project with the filter: its row still ends "2 · 3". With a single project in the hive, the plain line ends
  with its pair too.
- Hover a pair: the tooltip reads "2 ideas, 3 in progress" ("1 idea" for one). VoiceOver on a project's checkbox reads
  its name, then the same words. The selector's button still reads All projects, a name, or "3 projects".

## Key decisions

- **Counts from the provider's own board load** (extends). `ProjectFilterProvider` already calls `GET /api/board` and
  keeps only `board.projects`. It now keeps the cards too, and follows `card.updated`, `card.deleted` and
  `project.deleted` as `useCardsInProgress` does. No new request, no server change, and a stream that reopens reloads
  them with the projects.
- **A second context for the counts** (new). The same provider hands the counts out through their own
  `ProjectCountsContext`, read with `useProjectCounts()`, and only `ProjectFilter` reads it. `useProjectFilter()` is
  read by the Board, Home, its In progress column, the waiting count and New idea, and card events are frequent:
  putting counts in its value would re-render all of them on every card move. This is the reason the Add project dialog's open state was kept out of that value too
  (`2026-12-01-add-project-in-the-projects-selector`).
- **What counts** (reuses). Ideas is lane `ideas`, as Home's heading counts its Ideas. In progress is `inProgress(card)`
  from `components/cardBadge.ts`, Refine through Ship, as Home's In progress column and the board's summary count it,
  whatever the card's state. Done never counts. The three places can't disagree.
- **The pair at the row's end** (extends). The name takes the free width and the pair sits at the end, muted, a step
  smaller, in tabular figures, so pairs line up down the list and don't jiggle as they change: the place picked in
  Mockup. Existing tokens only (`--color-text-muted`, `--color-text-subtle`, `--text-sm`, `--space-6`).
- **Words in the row, digits hidden from screen readers** (new). The digits are `aria-hidden`, with the words as the
  pair's `title` and as visually hidden text after the name. So a checkbox's accessible name becomes
  "flux, 2 ideas, 3 in progress", and the one-project line, which isn't a control, reads the same way.

## Goals

- See at a glance, where you pick what to show, which projects have ideas waiting, work going on, or nothing left.
- Count exactly as Home already counts, so no number on the page contradicts another.

## Non-goals

- A count on the selector's button: it keeps reading All projects, a name, or "3 projects".
- A mark for cards that need you: Home and the board's summary already cover that.
- Any change to how the filter works: what it hides, how ticking works, where it's kept.
- Counts on the Board, Home's headings, or anywhere outside the selector.
- A server change, or a new event.

## Design

### Where the counts come from

`ProjectFilterProvider` (`components/projectFilterContext.tsx`) mounts once, above every page, and its `load()` already
fetches the whole board. It now also keeps, for each card, its project and which number it counts in: `ideas`
(lane `ideas`), `progress` (`inProgress(card)`), or neither (Done). It keeps that small record rather than the whole
`CardSummary`, so a `card.updated` that changes neither the project nor the bucket returns the same state and React
skips the render: most card events (a turn starting, a status, a wait) touch nothing here.

- `load()` replaces the records from `board.cards`, in the same success branch that sets `projects`.
- `card.updated` sets the card's record, which also adds a new card: the hive sends `card.updated` for every card
  it inserts.
- `card.deleted` removes it. `project.deleted` removes the project's records too, though the hive sends a `card.deleted`
  for each of its cards first, as `useCardsInProgress` already does.

A small pure module, `components/projectCounts.ts`, holds `countsWords({ ideas, inProgress })` ("2 ideas, 3 in
progress", "1 idea, 0 in progress") and the tally from records to a `ReadonlyMap<projectId, { ideas, inProgress }>`.
`useProjectCounts()` returns that map from `ProjectCountsContext`, memoised on the records; a project with no entry
reads `{ ideas: 0, inProgress: 0 }`. Outside a provider the context gives an empty map, as `useProjectFilter()` gives
everything shown.

The filter's own state, its `hidden` set, `effective`, `label` and the `ProjectFilterContext` value are untouched.

### The rows

`ProjectFilter.tsx` renders one small `Counts` piece after the name, in both places a name appears: each checkbox row
(`.row`) and the one-project line (`.single`). All projects and Add project… get none.

```tsx
<span className={styles.counts} title={words}>
  <span aria-hidden="true">{ideas} <span className={styles.sep}>·</span> {inProgress}</span>
  <span className={styles.hidden}>, {words}</span>
</span>
```

The `.hidden` class is the visually hidden one the module already has for the legend. In `ProjectFilter.module.css`,
`.name` gains `flex: 1; min-width: 0` so the pair goes to the row's end; `.counts` is `flex: none`, a `--space-6`
gap on its left, `--color-text-muted`, `--text-sm`, `font-variant-numeric: tabular-nums` and `white-space: nowrap`;
`.sep` is `--color-text-subtle`. A long name still wraps (`overflow-wrap: anywhere`) and never pushes the pair onto a
line of its own. The panel's width rules don't change.

### Docs

CONCEPT.md's Projects bullet under The Page gains one sentence: each project's row ends with its numbers of ideas and
cards in progress, which leave out Done. ARCHITECTURE.md and DESIGN-PRINCIPLES.md don't change.

## Open questions

- **Q:** Should a stopped card, or one waiting for Claude's API, count as in progress? **Default:** yes. Anything from
  Refine to Ship counts, as Home's In progress column counts it, so the two never disagree.
- **Q:** Should a project with no cards at all look different from one whose cards are all Done? **Default:** no. Both
  read "0 · 0": there's nothing to do in either.

## Alternatives considered

- **Counts in `useProjectFilter()`'s value.** One context, but every page that filters would re-render on each card
  event. Rejected for the second context.
- **The selector loads its own board, or loads when the list opens.** Every page mounts its own header, so that's a
  board fetch per page, or numbers that appear a moment after the list does. The provider's load is already there.
- **Reusing `useCardsInProgress`.** It keeps only shown projects and fetches a board of its own; the selector needs the
  hidden ones too.
- **The words as the checkbox's description (`aria-describedby`)** rather than in its name. It keeps the name the bare
  project name, but the one-project line isn't a control, so it would need a second way to say the same thing.
- **The pair right after the name.** Shown in Mockup; the row's end was picked so the pairs line up.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One provider, one component and its stylesheet, a small pure module, their tests and one
  CONCEPT.md sentence, all on one thread that extends patterns already in `useCardsInProgress`. Nothing here is a
  chunk a second agent could take without the rest, and none of it needs Opus's judgment.
