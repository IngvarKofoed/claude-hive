# Projects selector shows ideas and in-progress counts

Each project's row in the Projects selector, and its one-project line, now ends with ideas · in progress ("2 · 3"), counted as Home counts them and live from card events. No server change. Spec: `docs/specs/2026-12-01-ideas-and-in-progress-counts-in-the-proj.md`.

## Detail
- The counts live in their own `ProjectCountsContext` (`useProjectCounts()`), so `useProjectFilter()` readers don't re-render on card events; same reason as `2026-12-01-add-project-in-the-projects-selector`.
- Rejected: counts in the filter's value, the selector loading its own board, reusing `useCardsInProgress` (it keeps shown projects only), and `aria-describedby` (the one-project line isn't a control).
- A stopped or API-waiting card counts as in progress, as on Home.
- Verified in Chrome on a scratch hive run with the backend's fake session runner, so starting an idea ran no real session. The "other tab" add was a `POST /api/cards`, which reaches the page through the same `card.updated`. VoiceOver itself wasn't run, only Chrome's accessibility tree, and the native tooltip was checked through its `title`, not seen.
- Chrome names the checkbox "flux , 2 ideas, 3 in progress", with a space before the comma: the row is a flex box, so its spans are blockified and the name computation puts a space between them. jsdom has no layout, so the tests see "flux, 2 ideas, 3 in progress". It's read aloud the same way.
