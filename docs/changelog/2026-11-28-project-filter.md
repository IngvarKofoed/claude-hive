# Projects filter in the header

A **Projects** dropdown in the header of every page narrows the Board (both layouts), For you, the header's waiting
count and New idea's project list to the projects you tick. All projects is the default. While a filter is on, the
board's summary reads "1 of 3 projects shown · … · 1 waiting in hidden projects". The choice is kept in this browser
only, and nothing changed on the server. Spec: `docs/specs/2026-11-28-project-filter-in-the-header.md`.

## Detail
- **The hidden ids are stored, not the picked ones.** `localStorage["hive.projectFilter"]` holds a JSON array of
  hidden project ids. A project added while the filter is on is shown because nobody hid it, whether it came from
  this page, another tab or `curl`, so there's no hook in Add project. Stored ids that cover every project, or only
  unknown ids, count as All projects. Each write keeps only the ids of projects that exist. Before the provider's
  first `GET /api/board` the stored ids alone decide, and nothing is written, so the board doesn't flash unfiltered.
- **For you no longer covers the whole board while a filter is on.** This diverges from CONCEPT.md's old "across the
  whole board", which was updated to match. `ForYouProvider` filters `items` itself, so the header's count and the For
  you page always agree, and the empty state shows when everything waiting is hidden. Only the board's summary line
  mentions waiting cards in hidden projects.
- **The provider lives in `components/projectFilterContext.tsx`,** not the spec's `components/projectFilter.tsx`.
  This filesystem is case-insensitive, so that path is the same file as the dropdown, `components/ProjectFilter.tsx`.
- **A removed project leaves the filter on `project.deleted`.** If it was the only project shown, the rest are all
  hidden. Once the list has loaded, a hidden set that leaves no project shown is cleared, in state and in storage
  (`[]`), whether the removal happened on this page or while it was closed. Left in place, those ids would come back
  into force when a project is added, and the board would show only the new one under a filter nobody set. This is
  the one write that isn't a tick in the dropdown.
- **Another open tab follows on its next reload,** like the layout and Compact switches. No `storage` event listener.
- **`boardSummary(total, shown, shownCards, hiddenCards)`** reads "filter on" from `shown !== total`, so the line
  always matches the rows Board draws, and Board doesn't need `filtered`.
- **Rejected, and still binding:** adding `GET /api/projects` (the provider reuses `GET /api/board`, as New idea
  already did), filtering on the server with a query parameter (the filter belongs to this browser), and a hint
  about hidden projects in For you or on the header's count (hidden means hidden, as settled in Refine).
- **Verification:** all four How-to-verify bullets were checked in a browser against a scratch hive. Not checked in a
  browser: the ellipsis on a long project name (the `title` attribute is covered by a unit test), storage that refuses
  writes (unit-tested only), and the stream-reopen refetch.
