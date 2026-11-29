# Project filter in the header

A **Projects** dropdown in the top header, on every page, narrows the hive to the projects you pick: the Board in both
layouts, For you, the header's waiting count and New idea's project list. It's for a day when work runs in several
repos but you want to focus on a few. The filter lives in this browser only. It's a set of *hidden* project ids in
`localStorage`, held by one app-wide provider, and every view filters on its own, in the page. Nothing changes on the
server.

## Outcome

**What you get:**

- A Projects dropdown in the header of every page: **All projects** and a checkbox per project. The button says what's
  shown: "All projects", the project's name, or "3 projects".
- The Board (By lane and By project), For you, the header's count and New idea's project list show only the picked
  projects. The board's summary line says how many projects are shown, and how many cards in hidden projects are
  waiting for you.
- The choice is still there after a reload in this browser. A project added while the filter is on shows up.

**How to verify:**

- With three projects, open Projects and tick one. By lane shows only that project's row, By project only its panel,
  the button shows its name, and the summary reads "1 of 3 projects shown · …". It ends in "· 1 waiting in hidden
  projects" when one card in another project shows ● needs you.
- Open For you: only that project's entries are listed, and the header's count matches the list. Press New idea: the
  project list holds only that project, and it's already chosen.
- Reload: the filter is still on. Tick All projects: every row, entry and count comes back, the button says "All
  projects", and the summary reads "3 projects · …" as before.
- With the filter on, add a fourth project on the Board: its row shows up, and the button says "2 projects".

## Key decisions

- **The hidden projects are stored, not the picked ones** (new). `localStorage["hive.projectFilter"]` holds a JSON
  array of the ids you've hidden, and every other project is shown. A project added while the filter is on is
  shown because nobody has hidden it. That holds whether it was added on this page, in another tab or with `curl`,
  with no hook in Add project.
- **One app-wide provider** (reuses). `ProjectFilterProvider` in `components/projectFilterContext.tsx` follows the pattern of
  `ForYouProvider` and `NewIdeaProvider`. It wraps the routes in `main.tsx` and holds the hidden set and the project
  list. Each page mounts its own `Header`, so a provider loads the list once, not on every navigation.
- **The project list comes from `GET /api/board`** (reuses). The board call is what `NewIdea` already uses for its
  list. The provider fetches it only on mount and when the event stream reopens, so the card and chat summaries it
  also carries cost little on a local machine. Between those fetches it keeps the list fresh from `project.updated`,
  as `Board` does.
- **Filtering happens in the page only** (reuses). There's no API or backend change. `Board` filters its rows and
  panels, `ForYouProvider` filters its items by `card.projectId`, and `NewIdea` filters the list it fetches.
- **For you is filtered inside its provider** (extends). `useForYou().items` becomes the shown items, so the header's
  count and the For you page always agree, and neither knows hidden items exist.
- **Ticking picks what to include** (new). While All projects is ticked, the project boxes are empty. Ticking a
  project shows only that one, and unticking the last returns to All projects. A change applies as you tick, with no
  Apply button.
- **For you no longer covers the whole board** (diverges). CONCEPT.md promises "everything waiting for you, across
  the whole board". With a filter on, For you and the header's count cover only the shown projects, and say nothing
  about the others. Only the board's summary line mentions waiting cards in hidden projects. CONCEPT.md is updated to
  match.
- **The dropdown is a disclosure, like ☰** (reuses). It borrows `HeaderMenu`'s behavior and look: a button with
  `aria-expanded`, and a panel under it that closes on a click outside or Escape. It stays open while you tick.

## Goals

- Narrow the board, For you and New idea to a few projects, and get everything back in one click.
- Make a filter that's on obvious from any page.
- Keep the choice across reloads, the way the layout and Compact switches are kept.

## Non-goals

- Filtering by lane, state or text.
- Removing, archiving or reordering projects.
- Storing the filter on the server, or sharing it between browsers.
- Filtering the card page, Role prompts or any other page's content. The header on those pages still has the
  dropdown, and its count follows the filter.
- Hints about hidden projects in For you or the header, or per-project counts in the dropdown.

## Design

### The filter's state: `components/projectFilterContext.tsx`

`ProjectFilterProvider` holds two things:

- **`projects`:** every project, in board order. It's loaded with `api.board()` on mount and again when the stream
  reopens (`useStreamOpen`), and upserted on `project.updated`.
- **`hidden`:** the set of hidden project ids. It's read from `hive.projectFilter` once, at mount, and written back on
  every change. Read and write are wrapped in try/catch, like `readLayout` and `storeLayout` in `Board.tsx`. Missing,
  unreadable or malformed storage means no filter, and a refused write keeps the filter for this visit only. Each
  write stores only the ids of projects that exist, so stale ids don't pile up. Nothing is written before the project
  list has loaded (see below).

`useProjectFilter()` returns:

```ts
interface ProjectFilterValue {
  projects: ProjectSummary[];
  isShown: (projectId: string) => boolean;
  filtered: boolean;               // at least one existing project is hidden
  label: string;                   // "All projects" · a project's name · "3 projects"
  showAll: () => void;             // hidden = {}
  toggle: (projectId: string) => void;
}
```

The rules:

- **A project is shown** unless its id is in `hidden`. If `hidden` covers every project that exists, nothing is
  filtered and every project is shown. So "no project shown" can't happen, not even from a stale stored value.
- **Until the project list has loaded once,** `isShown` goes by the stored ids alone, and nothing is pruned or
  written. The covers-every-project rule, pruning, `filtered` and `label` apply only to a loaded list, so the Board
  and For you don't flash unfiltered on a page load. If the list never loads, the stored value is left untouched.
- **`isShown` is true for an id the provider doesn't know yet**, such as a project that arrived on the Board before
  the provider's `project.updated`. Since the hidden set is stored, a new project is shown wherever it appears first.
- **Outside a provider,** `useProjectFilter()` shows everything and does nothing, like `useForYou()`. Existing tests
  that render a page without the provider keep passing.

`toggle(id)` carries the include semantics:

- **All projects is ticked** (nothing hidden): ticking project X hides every other project.
- **A filter is on, and X is shown:** X becomes hidden. If that would hide every project, the filter clears to All
  projects.
- **A filter is on, and X is hidden:** X is shown again. If every project is then shown, the filter is All projects.

Another open tab picks up a change on its next reload, as the layout switch does today.

### The dropdown: `components/ProjectFilter.tsx`

`Header` renders `<ProjectFilter />` between the nav (Board · For you) and the version. The dropdown appears only when
there are two or more projects, since with one there's nothing to narrow.

- **The button** is the shared `Button` (secondary), with the label and a ▾ chevron, plus `aria-expanded` and
  `aria-controls`. Its accessible name is "Projects: <label>". While `filtered`, it carries `data-filtered`, which the
  CSS gives the muted-surface background that `HeaderMenu`'s button gets for `data-current`. A long project name is
  cut off with an ellipsis at a token-set max width, and the full name is in its `title`.
- **The panel** is a `fieldset` with a visually hidden `legend` ("Show projects"). It holds an **All projects**
  checkbox, a divider, then one checkbox per project in board order. All projects is ticked exactly when
  `!filtered`. A project's box is ticked when a filter is on and the project is shown, so with no filter every
  project box is empty.
  - Ticking All projects calls `showAll()`. Clicking it while it's already ticked changes nothing: its `onChange`
    ignores an untick.
  - A project box calls `toggle(id)`.
- **It behaves like `HeaderMenu`.** A `mousedown` outside closes it. Escape closes it, stops propagation so an open
  Delete question isn't closed, and moves focus back to the button. The panel takes `HeaderMenu`'s list look (surface,
  border, `--radius-lg`, `--shadow-tile`), but anchored left, and each row is at least `--target-min` tall. Only
  tokens are used, per the Frontend rules.

### The Board: `pages/Board.tsx`

`Board` keeps its own `projects` and `cards` and its own loading, unchanged. It reads `isShown` and `filtered` from
`useProjectFilter()`:

- **`shownProjects = projects.filter(p => isShown(p.id))`** feeds both the By lane rows and the By project panels.
  Card tiles still come per project, as today.
- **The summary line** gets the counts split by shown and hidden projects. `boardSummary` in `cardBadge.ts` changes
  shape to take the total project count, the shown count, the shown projects' cards and the hidden projects' cards:
  - No filter: unchanged, e.g. "5 projects · 12 cards in progress · 7 waiting for you".
  - Filter on: "2 of 5 projects shown · 4 cards in progress · 3 waiting for you · 1 waiting in hidden projects".
    The counts cover the shown projects only. The last part appears only when a hidden project has at least one card
    whose badge is ● needs you, the same rule (`cardBadge(...).tone === "needs-you"`) the line already counts by.
- **The "No projects yet" note** still depends only on the total project count. A filter can't empty the board.

### For you and the header's count: `components/forYou.tsx`

`ForYouProvider` still loads every item, but exposes `items` already filtered:
`allItems.filter(item => isShown(item.card.projectId))`, memoized. `ProjectFilterProvider` wraps `ForYouProvider` in
`main.tsx`, so the filter can be read there. `Header`'s count and the For you page then show only the shown projects
with no change of their own. The empty state ("Nothing is waiting for you…") stays as it is when everything waiting
is in hidden projects: hidden means hidden there.

### New idea: `components/NewIdea.tsx`

`NewIdea` keeps fetching `api.board()` when it opens, and keeps only the shown projects:
`board.projects.filter(p => isShown(p.id))`. Its existing rules then work on that list:

- the only project is chosen when none was, so with one project shown it's already chosen;
- an earlier choice that's now hidden is dropped.

The board's Ideas field only exists on shown projects, so a preset project is always on the list.

### Docs

The build updates `docs/CONCEPT.md`, The Page:

- The For you bullet says it lists what waits for you in the projects shown, not "across the whole board".
- A new bullet describes the Projects filter in the header: what it narrows (Board, For you and its count, New idea),
  that All projects is the default and one click away, that the board's summary mentions waiting cards in hidden
  projects, and that the choice is kept in this browser.

## Open questions

- **Q:** Should ticking pick what to *include*, with the project boxes empty under All projects, or should each box
  mean "shown", with every box ticked by default and unticked to hide? **Default:** include. "Focus on a few" is then
  one tick per project, not one untick per project you don't want, and it matches the idea's wording, "multi select
  project to include or include all".
- **Q:** Should the dropdown also show when there's only one project? **Default:** no. With one project there's
  nothing to narrow, and the header stays as it is today until a second project is added.
- **Q:** Should another open tab follow a change at once, through the `storage` event? **Default:** no. It follows
  on reload, like the layout and Compact switches.

## Alternatives considered

- **Store the picked set, and add a new project to it on Add project.** This misses projects added in another tab or
  browser, and needs a hook in `Board.addProject`. Storing the hidden set gets the brief's "joins the picked set" for
  free.
- **Use `GET /api/projects`** (`api.listProjects()`, which main added after sign-off). It returns the same list in the
  same order, so the provider would skip fetching every card and chat summary. Not taken in this card: the provider
  fetches only on mount and when the stream reopens, the board payload is small on a local machine, and `NewIdea`
  makes the same call. The switch is a one-line change for later.
- **Filter on the server with a query parameter.** The filter would then have to be stored or sent somewhere other
  than this browser, which the brief rules out, and every view already holds the data it needs.
- **A hint about hidden projects in For you and on the header's count, or a header count left unfiltered.** Raised
  in review, since a filter left on can hide a stalled card. Rejected: hidden means hidden, as settled in Refine.
- **Filter only in the Board's toolbar.** Settled in Refine: it goes in the top header, because it also governs For
  you and New idea.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** It's all frontend: one new provider and one new dropdown, then short edits in `main.tsx`,
  `Header.tsx`, `Board.tsx`, `cardBadge.ts`, `forYou.tsx`, `NewIdea.tsx` and `CONCEPT.md`. Every edit hangs off the
  provider's API, and each is a few lines, so briefing a subagent would cost more than the edit itself.

## Amendments

- 2026-11-28: The provider lives in `components/projectFilterContext.tsx`, not `components/projectFilter.tsx`. That name differed from the dropdown's `ProjectFilter.tsx` only in case, which a case-insensitive macOS checkout treats as one file. The new name follows `newIdeaContext.tsx`.
- 2026-11-28: Key decisions and Alternatives considered now give a true reason for loading the project list with `GET /api/board`. Main added `GET /api/projects` after sign-off, so "there's no `GET /api/projects` yet" no longer held.
