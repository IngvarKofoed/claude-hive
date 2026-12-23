# Usage meter shows the top hive

With several hives, the header's usage meter today shows whichever hive is closest to a limit
(`meterBackend` in `packages/frontend/src/components/UsageMeter.tsx`), so the hive you're looking at changes as usage
moves. This card makes the meter steady: it shows the first hive in your Settings → Hives order, skipping a hive that
can't be reached. A hive whose usage limit holds still takes over the meter with its red line and Retry all, as
today. The change is one pick function and the reach it needs; every layout keeps drawing what it draws.

## Outcome

**What you get:**

- The header's meter (the Mac's line, the phone's stacked meter, and ☰'s sheet rows) always shows the hive you put
  first in Settings → Hives, whatever the other hives' usage is.
- When that hive can't be reached, the meter shows the next hive in your order that answers.
- While any reachable hive's usage limit holds, its red "limit hit" line with Retry all still takes over the meter.
- The machine's name still shows where it does today: before the meter on the Mac, in ☰'s sheet and in the spoken
  label.

**How to verify:**

- With two hives, put the one with lower usage first in Settings → Hives: the header meter shows it, by name, even
  though the other is fuller.
- Drag the other hive to the top: the meter switches to it at once, with no reload.
- Stop the top hive's backend: once the header's offline icon shows, the meter shows the second hive. Start it again,
  and the meter goes back to the top hive.
- With a limit holding on the second hive, the meter shows that hive's red line with Retry all, naming it.

## Key decisions

- **Order is the only rule** (diverges). `meterBackend` drops the "fullest session or all-models week" comparison and
  picks by display order. This reverses the meter rule of `docs/specs/2026-12-19-several-backends-in-one-page.md`
  (Merging, Usage) on purpose: a meter that moves between hives can't be read at a glance.
- **Display order from `useEveryUsage`** (reuses). `UsageProvider` is built on `useEveryBackend`, whose slices are
  already in Settings → Hives order and re-render on a move (`useOrderedBackends`), so "the first" needs no new
  ordering code and a drag switches the meter at once.
- **Reach travels on `BackendUsage`** (extends). `BackendUsage` gains `reach: Reach`, filled from the slice's own
  `reach` in `UsageProvider`, so the pick reads reach and usage from one list in one order. Only `"unreachable"`
  skips a hive; `"checking"` counts as answering, so the page doesn't flick to a second hive while the top one is
  still being checked at startup.
- **The limit still wins, among hives that answer** (extends). The first reachable hive in display order whose limit
  holds takes the meter, as today. An unreachable hive's limit is its last read, kept by the slice, and is skipped
  with the hive.
- **Nobody answers: the top hive** (new). With every hive unreachable, the meter shows the first in order, with
  whatever it last read, so the meter never goes empty and never picks an arbitrary hive.

## Goals

- The header meter shows one predictable hive: the one you chose to put first.
- A limit that holds anywhere you can act on still reaches you through the meter.

## Non-goals

- The Usage page, which already shows every hive.
- Pacing, or the limit hold's own behaviour.
- Showing several hives in the header at once, or a separate "meter hive" setting apart from the order.

## Design

### The pick

`meterBackend(all)` becomes, in words:

1. `answering` = the entries whose `reach` isn't `"unreachable"`.
2. The first entry in `answering` whose `usage.limit` is set, if any.
3. Else the first entry in `answering`.
4. Else `all[0]` (every hive unreachable).

`all` stays in display order, so "first" means first in Settings → Hives. The function stays exported and pure, so
`UsageMeter.backends.test.tsx` keeps testing it through the component as it does now. Its doc comment says the new
rule and cites this spec, replacing the "closest to a limit" text.

### Reach on `BackendUsage`

`components/usage.tsx`: `BackendUsage` gets `reach: Reach` (from `components/backendReach.ts`). `UsageProvider` maps
each slice to `{ backend, usage, reach: slice.reach }`. The no-provider fallback in `useEveryUsage` uses `"ok"`, as a
page with only its own backend is always reachable (`useBackendReach`'s own rule). The Usage page's other readers of
`useEveryUsage` ignore the new field.

A reach change already re-renders the slices (`useEveryBackend` reads `useEveryReach`), so the meter follows a hive
going down or coming back without anything new. The reach check's own delay before it reads "unreachable" applies as
it does for the offline icon: the meter switches when the icon appears, not on the first failed request.

### What stays

`UsageMeter`'s three layouts, `meterFor`, `LimitLine`, `LimitNote`, the name before the meter (`all.length > 1`), the
spoken label and the countdown clock are untouched: they draw whichever entry the pick returns. A single-hive page
sees no change.

### Docs

- `docs/CONCEPT.md`, The Page → Usage: "the meter shows the machine closest to a limit" becomes "the meter shows the
  first hive in Settings → Hives' order that can be reached", and "the first in the list when more than one holds"
  stays, read as display order among reachable hives.
- A changelog entry, `docs/changelog/2026-12-23-usage-meter-shows-the-top-hive.md`, citing the several-backends spec
  whose meter rule it revisits.

## Open questions

- **Q:** Should a limit holding on an *unreachable* hive still take over the meter? **Default:** no. Its data is a
  stale last read, Retry all on it would fail with "Can't reach …", and the Usage page still shows it.

## Alternatives considered

- **A separate "show in header" choice per hive.** More control, but a second ordering to keep in sync with the one
  the person already sets; the brief asked for the top of the existing order.
- **Keep the fullest-hive rule as a fallback when the top hive is unreachable.** Rejected: "next in your order" is
  what the person picked in Refine, and it stays predictable.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two small frontend files (`UsageMeter.tsx`, `usage.tsx`), their tests in
  `UsageMeter.backends.test.tsx`, and two doc lines plus a changelog entry. One code path and a settled rule, with
  nothing to hand off.
