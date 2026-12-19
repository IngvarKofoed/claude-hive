# Several backends in one page

The page now talks to every backend in its list at once, not one at a time (revisits
`2026-12-19-page-talks-to-another-backend`): Home, the Board, the Projects selector, Projects, Bin, Stats, Settings and
Usage show every machine together, and a card's, chat's or Ideas page's address names its machine (`/on/studio/…`).
On the Mac, the page at its Tailscale name counts as the Mac for Stay quiet, and Mac notifications open there.
Spec: `docs/specs/2026-12-19-several-backends-in-one-page.md`.

## Detail
- **The open question held:** on this Mac, a connection to its own Tailscale IPv4 address arrived from that same
  address (plain IPv4, no `::ffff:` form on an IPv4 listener; the guard strips it anyway). A same-machine connection to
  its own Tailscale IPv6 address timed out, so a browser that tries IPv6 first falls back to IPv4 and still counts.
  Should a later macOS or Tailscale route it otherwise, the tab counts as a device again, as before this card.
- **The Mac's Tailscale tab is still a device everywhere but Presence:** only `GET /api/events` reads
  `fromThisMachine`, so its presence posts still don't save the page origin, and the guard, CORS and what the page is
  told don't change.
- **The test notification opens `https://<name>:<port>/settings`, unnamed,** since Settings belongs to no machine; a
  card or chat wait opens its named address.
- **Tests run on several backends through `components/backendFixtures.tsx`:** it swaps `BACKENDS` in place, spies each
  other backend's API object, and drives each stream and reach (`emitEvent`, `emitOpen`, `emitDown` in
  `api/events.ts`, `setReachForTest` in `backendReach.ts`). Code reads `BACKENDS` at render time for that reason.
- **The lookup asks for a project through each backend's `GET /api/projects` directly,** with the same 10 s abort and
  retry on stream open as a card or chat, rather than through the merge hook.
- **Lane Actions moved** to `docs/architecture/lane-actions.md`, to keep CLAUDE.md and the loaded docs under 150k
  characters.
- **A machine whose first load is still under way shows its heading alone,** on the Board, In progress and the
  Projects selector, and New idea's list reads "Reading studio…": "Can't reach studio yet." waits until its load
  fails or it reads as unreachable, so the page's own machine never flashes it while the page opens.
- **Defaults the spec's open questions left:** the header's red line names the first holding backend in list order,
  and a backend that answers again reloads its slices on its stream's open.
- **Decisions the build took:** Empty the bin's question counts only the reachable backends' entries, the ones it
  empties; Bin has no machine headings, its unanswered backend a line of its own; the meter keeps an unreachable
  backend's last usage in its pick; Home's and the column's `loaded` come from the page's own backend, and the column
  shows its error only when every backend failed; Park's and Delete's confirm rows, Pause before the planner, Prepare
  test data again, Keep it after all and the idea's Save aren't greyed by reach (their failures show their errors).
- **Lane action calls take the scope's api** (`laneActionCalls(api)`, `useLaneActionsFor()`); `uploadImageFile`,
  `loadIconCatalog` (cached per base) and `openMockupHref` take it too; `useImageTray(target?)` keeps each image's
  prepared data and uploads again when New idea's project moves to another machine.
- **The header renders in the page's own scope,** since it sits inside another machine's card, chat and Ideas pages:
  New idea and Add project reach each project, and the picked machine, through `apiFor(backend)` anyway, so neither
  depends on where it's opened.
- **The board's Undo line follows the card's machine:** Delete card hands `/board` the entry with `binnedOn`, its
  backend's base, and the line renders in that backend's scope, for Undo and for its `bin.updated` close.
- **With several backends, Bin shows each machine whose read failed on its own line,** by name, and keeps the others'
  entries; with one, a failed read still takes the list's place.
- **Verified before landing, on one Mac** (the card's hive on port 5200, Tailscale's certificate): at `localhost`
  no machine names and `/cards/<id>`; at the Mac's Tailscale name `/on/<label>/cards/<id>`, `/cards/<id>` replaced by
  it, the test notification's `-open` `https://<name>:5200/settings`; an offline tailnet machine added gave the header
  line, its heading and "Can't reach … yet" on the Board, In progress and the selector, Add project's On greyed for
  it, and removing it brought the page back. **Not tried before landing:** two live backends (a lane action, a chat
  message and a pasted image on another machine's card, its rows greying and coming back), and Stay quiet with only
  the Mac's Tailscale tab in front, which need two machines on main.
