# The page talks to another hive's backend

A page opened at a Tailscale name can talk to another machine's hive on the same tailnet, set in Settings → Backend and
kept in this browser; each backend lets such a page in through the guard and CORS. One backend at a time, and the docs
now describe one page over several backends, with the later phases Planned. Spec:
`docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md`.

## Detail
- **Push stays with the page's own backend.** While the page points elsewhere, the installed app doesn't sync its
  push subscription and Your iPhone offers no Turn on notifications: the app's one subscription belongs to the hive that
  serves it. Its status lines and Send a test notification act on the other backend.
- **A notification from the page's own backend opens `/`,** which then shows the backend the page points at. A known
  gap until the "Notifications from every backend over Web Push" card.
- **The presence post on going hidden is a `keepalive` fetch** that now needs a preflight across origins, and some
  browsers drop that. The backend's 60 s freshness (`APP_REPORT_FRESH_MS`) covers it.
- **Stay quiet follows the backend the page points at:** presence posts and the stream's `?tab=` go there, so the
  page's own backend no longer counts that app as in front.
- **Rejected:** the page's own backend proxying `/api` (a master that has to be up), Origins from Tailscale's peer list,
  an opt-in switch per backend, a port in the Backend field (it widens the guard), and swapping the base without a
  reload (module caches, the one `EventSource` and open card ids belong to one backend).
- **The Backend field takes no port:** the other backend's guard only lets in pages served on its own port, so both
  hives must run on the same one.
- **Risk 7 widened:** a page served on the hive's port by any machine on the tailnet gets full access through your
  browser, even where Tailscale's access controls keep that machine out.
- **Not verified before landing:** pointing a page at another machine's hive and using it there. A backend from before
  this change sends no CORS headers, and the card's app in Try it doesn't share the hive's port, so that can only be
  tried once both machines run main. On one Mac, the build checked the guard's answers with curl over Tailscale's
  certificate (Origin echoed, the 204 preflight, port + 1000 and another tailnet refused), and in a browser at the
  Mac's Tailscale name it checked a name on the tailnet with no machine behind it: the page reloaded on Home, the header
  line said it couldn't reach the backend, and Use this page's own backend brought the page back.
- **The reach line has no retry of its own:** a health read that fails while the stream stays open leaves the line up
  until the stream reopens or a request fails, which starts another read.
- **ARCHITECTURE.md's Git section moved** to `docs/architecture/git.md`, to keep CLAUDE.md and the loaded docs under
  150k characters.
