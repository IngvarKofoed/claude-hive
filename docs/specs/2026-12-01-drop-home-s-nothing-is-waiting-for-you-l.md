# Drop Home's "Nothing is waiting for you" line

With nothing waiting, Home shows the grey line "Nothing is waiting for you. Everything is running on its own." An empty
Home already says that, so the line is noise on a page meant to be quiet. This change deletes it outright. Nothing
replaces it: no other words, no copy hidden for screen readers. The comb, the In progress column, the error line and the
way an arriving entry takes the top all stay as they are. It revisits `empty-home-comb` and `home-comb-backdrop`, whose
specs kept the line as the comb's text.

## Outcome

**What you get:**

- With nothing waiting, Home's list shows no text at all, whatever Settings' Animation says (Off, When nothing waits
  for you, or Always), and on a narrow window where the In progress column hides.
- The line is gone for screen readers too.
- Everything else on Home behaves as before: an arriving entry, the comb's fade, the error line.

**How to verify:**

- Open Home with nothing waiting: the comb plays behind the page, and there are no words beside the In progress column.
- Set Animation to Always in Settings and go back to Home: the comb plays, and the list's place is still blank. Set it
  to Off: the list's place is blank. Narrow the window below 60rem as well: the page below the header is blank.
- Search Home's accessibility tree (the browser's Accessibility panel, or VoiceOver's rotor) for "Nothing is waiting":
  it isn't there.
- With Home open, make a card need you (for example, ask a question in a Refine chat): its entry takes the top at once
  and the comb fades out under it. Stop the hive's backend and reload Home: the red error line shows.

## Key decisions

- **Delete the line, render nothing in its place** (diverges). `EMPTY_LINE` and its `<p>` go from
  `pages/ForYou.tsx`, and the `.empty` rule goes from `ForYou.module.css`. There's no visually hidden copy and no live
  region. The two comb specs kept the line as the comb's text; the person chose silence in every case.
- **The `empty` flag stays** (reuses). It still decides whether the comb is wanted under When nothing waits for you
  (`want = choice === "always" || (choice === "empty" && empty)`), and whether the header is clear over it
  (`clear={hasComb && !leaving && empty}`). Only the line it also rendered goes.
- **Entries and the error line are untouched** (reuses). Since `home-comb-backdrop`, the comb is fixed and never held
  the list's space, so an entry or the error takes the top in the same render as before. The line's removal changes
  nothing in the leave timing.
- **No stand-in for "loaded" in the page** (reuses). Before Home's first load and after a load that finds nothing, the
  list is now the same empty `<div>`. No `data-` attribute or `aria-busy` is added to tell them apart. Tests that waited
  for the line wait on the mocked `api.forYou` instead, as `Card.test.tsx` already does with
  `waitFor(() => expect(forYou).toHaveBeenCalledTimes(1))`.
- **No source-of-truth doc changes** (reuses). `CONCEPT.md`, `ARCHITECTURE.md` and `DESIGN-PRINCIPLES.md` never mention
  the line. Older specs and mockups that quote it stay as written: they record what was true then.

## Goals

- Home says nothing when nothing waits for you, in every layout and setting.
- Keep every other piece of Home's empty and arriving behavior exactly as it is.

## Non-goals

- The comb: its look, rules and clicks.
- The In progress column and its "Nothing in progress." line.
- Other empty states: the Ideas page's "No ideas yet.", the Board, project chats.
- Old specs and mockups that quote the line.
- Telling a slow first load apart from an empty Home.

## Design

**`pages/ForYou.tsx`.** Remove the `EMPTY_LINE` constant and the line
`{empty ? <p className={styles.empty}>{EMPTY_LINE}</p> : null}` in the list. The list `<div>` keeps rendering the error
line, if any, then the entries. With nothing waiting and no error, it renders empty. `empty` keeps its definition
(`loaded && count === 0 && !error`) and its two remaining readers, the comb's `want` and the header's `clear`, both as
`animation-off-when-nothing-waits-always` left them.

**`pages/ForYou.module.css`.** Remove `.empty`, which nothing else uses. `.list` keeps its flex column and gap, which
have nothing to space when it's empty.

**What the page looks like now.** With nothing waiting and the comb showing (When nothing waits for you, or Always),
Home is the header (clear), the In progress column, and the comb behind both. With Animation Off, it's the header and
the column. Below 60rem, the column hides, so Home is the header
alone. This is what the person chose in Refine. With the Projects filter hiding every project that has something
waiting, Home is just as blank. The Board's summary still counts the cards in hidden projects, as today.

**Tests.** Every test that looked for the line now checks that Home's list is empty:

- `pages/ForYou.test.tsx`: the "holds only the empty line" test, the Good-then-empty reload, and "shows the empty
  state". The list is the existing `main > div:last-child`; after the load has settled, it has no children and no text.
- `pages/ForYouComb.test.tsx`: `LINE` goes. Where it checked that the list held the line (the comb's placement, Animation
  Off, another tab turning it off, storage that refuses), it checks that the list has no children. These tests
  drive `useForYou` directly with `loaded: true`, so they need no wait.
- `pages/Card.test.tsx`: after going back to Home (How to verify 1 and 2), Home's list is empty.
- `main.test.tsx`: `/` and `/for-you` show Home. Without the line, they wait for the mocked `api.forYou` to be called,
  then check the Home link's `aria-current="page"` and the empty list.

`components/Comb.test.tsx`'s fixture paragraphs ("Nothing is waiting for you.") don't look for Home's line. They stand
for any plain text a click on bare background may land on, and are left alone (see Open questions).

**Changelog.** `docs/changelog/2026-12-01-silent-empty-home.md`: the lead says Home no longer shows the line when
nothing waits, in any layout or setting, and for screen readers too. It cites `empty-home-comb` and
`home-comb-backdrop`, which kept the line as the comb's text. `## Detail` notes that a first load and an empty Home now
look the same, by choice, and that old specs and mockups still quote the line.

## Open questions

- **Q:** Should `components/Comb.test.tsx`'s fixture text "Nothing is waiting for you." be reworded, so a grep for the
  line finds only old docs? **Default:** leave it. It's test scaffolding for "a click on plain text counts as bare
  background", and its words don't matter to what it checks.

## Alternatives considered

- **Keep the line only with Animation off, or only on a narrow window**, where the page would otherwise be blank.
  Rejected in Refine: the person wants no line in any case.
- **A visually hidden copy for screen readers.** Rejected in Refine: an empty Home says nothing to anyone.
- **A `data-empty` attribute on the list,** so tests can wait for "loaded and empty" from the page. Rejected: it would
  exist only for tests, and waiting on the mocked API already works in this codebase.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** One component, one CSS rule, four test files and a changelog entry, all on Home's one
  code path. The only judgment is rewriting the tests to wait on the load instead of the line, which doesn't need Opus.

## Amendments

- 2026-12-01: The Outcome, the `empty` Key decision and Design now cover Animation's three choices (Off, When nothing
  waits for you, Always), the comb's `want` as it is now, and `empty`'s second reader, the header's `clear`. Main's
  `animation-off-when-nothing-waits-always` change, merged into this branch, replaced the on/off switch the spec
  described.
