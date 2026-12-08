# Ship shows the failing test

When the tests fail on the squash, Ship's error line, and the text Back to Build gives the developer, now show the
output from just before its first failure, then its last 5 lines, in at most 40 lines. Before, they showed the last 30
lines, which with npm workspaces were the shared package's passing run: the frontend's failure was cut off, and the
line read as if nothing had failed.

## Detail
- **Picking the failure is a guess from the runners' own words** (`preview/failureExcerpt.ts`): first a line that says
  it failed (a `FAIL` line, "1 failed", dotnet's `Failed!` and `Failed <test>` lines, a compiler's `error TS2345`-style
  code), and only when there's none an `ERROR` line, a × or `npm error`, which a passing package's log or a test's name
  can hold too. "0 failed" and "Failed: 0" don't count. A run with none of them, or one whose last lines hold it, shows
  only its last lines, 39 of them.
- **Known gap: many failures in one file.** Vitest lists every failed test as a × line under the file's "N failed"
  line, before the first `FAIL` block, so with dozens of them the excerpt can hold only that list and leave the
  assertion messages out.
- **`runToEnd` keeps the last 2,000 lines,** up from the 200 the app runner keeps, so a failure far from the end is
  still there to find. It now keeps stdout's and stderr's unfinished lines apart and decodes them as UTF-8 streams, so
  a line isn't glued onto the other stream's and a × split between chunks still matches. The app runner (`launch`)
  still shares one unfinished line between its two streams.
- **Rejected: a longer tail.** The failure sat 30–75 lines from the end here, and further in a repo with more packages
  after it; Home's entry shows the whole line, so a tail long enough would be a wall there.
- **Revisits** the last 30 lines of `docs/specs/2026-11-27-ship-lane.md` (Landing, step by step). The failing test that
  `2026-12-01-frontend-test-timeouts` couldn't name was hidden the same way, and may well have been the one
  `2026-12-08-draft-forms-keep-an-early-edit` fixes.
