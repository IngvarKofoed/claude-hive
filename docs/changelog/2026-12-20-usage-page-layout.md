# Usage page layout

A subscription's windows on the Usage page sit side by side on a wide window, as many as fit, and the page's gaps and
panel padding are tighter. The phone keeps its stacked windows and old spacing.
With several backends the page has three parts: one Suggested subscription part with a line per machine, every
machine's usage, then one tips part with each machine's tips under its name.
Suggested subscription shows only its headline. The one exception is "No subscription has room right now", which keeps
its free-up line. No kind shows "Read … ago".

## Detail
- Builds on `2026-12-19-several-backends-in-one-page`: one backend still draws today's single section in today's order.
- Revisits `2026-12-07-suggested-subscription`: the reason and the age are dropped from the panel, as asked in the
  Mockup chat. `suggestionWords` and `suggestSubscription` are unchanged and their tests still pin the words.
- Rejected: a `min-width` query for the Mac's values, as the mockup did. There is one phone breakpoint,
  `max-width: 40rem`, whose block holds today's values and comes last in the file, so it beats every base rule.
- Rejected: tightening `ui/Panel` itself, which would change every page. Usage passes a class, written as
  `.main .panel` so its two-class specificity beats Panel's own padding whatever the load order.
- A machine's line and tips block each sit in a `BackendScope rows`, which is `display: contents`, so `.line + .line`
  never matches across machines. The rule between them is drawn from the container (`.lines > * + * > .line`).
- `auto-fill`, not `auto-fit`, so a subscription with two windows keeps the column width of one with three.
- Known gap: jsdom has no layout, so the grid's wrapping (three to a row, a fourth on its own row) isn't tested. The
  CSS is pinned as text in `styles/usageLayout.test.ts`; Check's tester covers the wrapping in a browser.
