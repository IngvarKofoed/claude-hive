# New idea opens on the last project used

New idea from the header opens on "Choose a project" whenever more than one project is shown, so every idea starts
with picking the project again, even when you add several to the same project in a row. This change makes the form
remember, in this browser, the project of the last idea it added, with its machine, and choose it when the form
opens with nothing else chosen. The remembered project is written only when an add succeeds, and read in the form's
existing project-choosing effect, where it slots in between "a project passed in" and "the only project shown".

## Outcome

**What you get:**

- New idea from the header opens with the project of the last idea you added through it already chosen, and the
  cursor in Title, on the Mac and on the phone, across hives.
- An idea added from a project's Ideas cell, panel or Ideas page's Add an idea becomes the remembered project too,
  while that project still wins when it opens the form.
- When the remembered project is hidden by the Projects filter, removed, or its hive is down, the form opens as it
  does today: on the only shown project, or on "Choose a project".

**How to verify:**

- With two or more projects shown, add an idea to project B with New idea, go to another page and open New idea
  again: B is chosen and the cursor is in Title. Reload the page: still B.
- Open New idea, pick project C, close the form without adding, go to another page and open it again: B is still
  chosen, not C.
- Open a project D's Ideas page, add an idea with Add an idea, then open New idea from the header on Home: D is
  chosen.
- Untick B in the Projects filter and open New idea: it opens as today, on "Choose a project" with the cursor in
  Project, or on the only shown project with the cursor in Title. Tick B again: New idea opens on B.
- With a project on another hive remembered, stop that hive and open New idea: it opens as it does today, and Add
  never goes to another machine's project of the same name.

## Key decisions

- **Kept in `localStorage` under `hive.lastIdeaProject`** (reuses). Same shape as `components/lastChat.ts`: a small
  module with a read and a remember function, where a missing key, bad JSON or a throwing storage read as nothing
  remembered, and a write storage refuses is kept in the module for the visit. Per browser, as the brief asks; nothing
  on the hive.
- **Remembered as `{ backend: <base>, projectId }`** (new). `base` is how `NewIdea.tsx` already keys each backend's
  list (`lists[backend.base]`): `/api` for the page's own and `https://<name>:<port>/api` for another, stable within
  one origin, which is all `localStorage` spans. A project is taken only from the list of the backend it was
  remembered with, so a hive that's down never lends its project to another machine.
- **Written on a successful add, wherever the project came from** (new). Written when `newCard` returns a card (Add,
  and Add & start, whether or not the start then fails and the form holds), and when Add & start's retry after no
  answer finds or adds the card. Not on picking in the select, not on Close, not on a refused add.
- **Read only when the form has nothing chosen** (extends). The existing effect that picks the project keeps its
  order: a project passed in (`preset.projectId`) or one already chosen in this form wins; then the remembered one;
  then the only shown project; then "Choose a project". Within one page, a project picked and left in the open form
  stays chosen on the next open, as today, since the form's state outlives Close.
- **Waits for the remembered project's own backend, not all of them** (extends). Once that backend's list has
  answered and shows the project, it's chosen at once, without waiting for slower machines. If that backend failed,
  or its list doesn't show the project, the form falls back to today's rule, which waits for every backend.
- **Not cleared when it no longer applies** (new). A hidden, removed or unreachable remembered project is skipped,
  not forgotten: tick it back in the filter, or bring its hive back, and New idea opens on it again until another
  add replaces it.

## Goals

- Add several ideas to one project in a row without picking the project each time.
- Never put an idea in a project the form didn't show you, or on the wrong machine.

## Non-goals

- A chat's Make it an idea and Make it phases forms, already tied to their project.
- Remembering the Waits for pick, the title or the text.
- Sharing the remembered project across devices or keeping it on the hive.
- Following another tab live: an open form doesn't change its choice when another tab adds an idea.

## Design

### The stored value

A new `components/lastIdeaProject.ts`, beside `lastChat.ts`:

- `LAST_IDEA_PROJECT_KEY = "hive.lastIdeaProject"`.
- `readLastIdeaProject(): { backend: string; projectId: string } | null`: null for a missing key, a parse error, a
  storage that throws, or anything that isn't an object with two strings, unless a refused write holds for the visit.
- `rememberIdeaProject(backend: string, projectId: string)`: writes it, skipping an unchanged value; a write storage
  refuses is kept in the module for the rest of the visit, as `rememberChat` does.

No hook: the form reads it once per open, so a `storage` listener isn't needed.

### Choosing the project in `NewIdea.tsx`

The form reads the stored value when it opens, in the effect that fetches every backend's board, into a ref
(`remembered`), so a later add in another tab doesn't move an open form's choice.

The project-choosing effect (the one with `setProjectId((chosen) => …)`) gets one step. It sits after the existing
"chosen and still shown" return and before the only-shown-project rule, and applies whenever no valid choice
remains and there's no preset project: `chosen` is `""`, or it was just dropped as hidden (a project picked earlier
on this page that the filter now hides). Steps 3 and 4 below keep today's hidden-and-waiting behaviour otherwise:

1. Find the remembered backend by `base` in `BACKENDS`. If it isn't in the page's list (removed from Settings →
   Hives), skip.
2. If that backend's list has answered with projects and its `shown` set holds `projectId` (the Projects filter shows
   it, as the form read it at open), return `projectId`, even while other machines still read.
3. If that backend's list hasn't answered yet, return `""` and wait, as the effect does today while unsettled.
4. Otherwise (failed, removed project, hidden), fall through to today's rule unchanged.

A preset project still replaces the choice through the preset effect, so the Ideas cell, panel and Ideas page win.

### The cursor

The focus effect decides Title versus Project from `presetRef`, `projectIdRef` and the only-project rule, and runs on
`[open, count, preset]`. The remembered choice lands one commit after the lists do, so as it stands the cursor would
already sit in Project and the "already in a field" guard would keep it there. The effect counts the remembered
project as chosen the same way it counts the preset's: when the remembered backend's list shows it, the target is
Title. With several hives, another one can answer first, and the cursor would land in Project before the remembered
project is chosen. So while a remembered project's backend is in the page's list and hasn't answered, the effect
places no cursor at all; once that backend answers or fails, it focuses Title (remembered project chosen) or decides
as today. With no remembered project, or one whose backend isn't in the list, nothing waits. The guard against
moving the cursor out of a field the person is already in stays as it is.

### Writing it

`added(card, start, backend)` is the one place every successful `newCard` answer goes through; it calls
`rememberIdeaProject(backend.base, card.projectId)` whenever `card` is there, before deciding between held and closed.
`addAgain`, after no answer, calls it when its lookup finds the card or its new `newCard` returns one. A thrown add
writes nothing.

### Docs

- `docs/CONCEPT.md`, The Page, the paragraph that starts "You start an idea with New idea in the header": New idea
  opens on the project of the last idea you added with it in this browser, when that project is shown and its hive
  answers; a project's Ideas cell, panel or Add an idea still opens it on that project.
- `docs/architecture/frontend.md` gets a short "last idea project" paragraph beside "The last chat": the key
  `hive.lastIdeaProject`, `components/lastIdeaProject.ts`, its `{ backend, projectId }` shape, that it's written on
  a successful add and read once per open.
- A changelog entry, `docs/changelog/2026-12-22-new-idea-remembers-its-last-project.md`, recording that it's per
  browser, written only on a successful add, and that a skipped remembered project isn't forgotten.

## Open questions

- **Q:** Within one page, the form already keeps a project you picked and closed without adding, and opens on it
  again. Should the remembered project replace that? **Default:** no. It's the form's own state on that page, and
  the brief's rule ("picking and closing doesn't change it") is about what's remembered; leaving the page drops it.
- **Q:** Should a remembered project that's gone for good (removed from its hive, while the hive answers) be cleared
  from storage? **Default:** no. It's skipped every time at no cost, and the next add replaces it.

## Alternatives considered

- **Remember on picking in the select.** Rejected with the person in Refine: a pick you abandon shouldn't steer the
  next idea.
- **Pass the remembered project in as a preset from the header.** Rejected: presets are applied before any list has
  loaded and are kept even when hidden ("a hidden project's Ideas page adds to its own project"), so a hidden or
  down remembered project would be chosen anyway, against the brief.
- **Move the cursor to Title when a late remembered project lands, or leave it in Project.** Rejected for holding
  the first focus until the remembered hive answers: no cursor jump, and Title every time.
- **Keep it on the hive.** Out of scope: the phone and the Mac each keep their own, like the filter and the theme.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One new small module modelled on `lastChat.ts`, and two effects plus two call sites
  in `NewIdea.tsx` that interlock (choice and focus timing), with their tests in `NewIdea.test.tsx` and
  `NewIdea.backends.test.tsx`. No chunk a subagent could take without re-reading the rest, and no design call beyond
  what this spec settles.
