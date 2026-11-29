# A plan-usage meter in the header, and a Usage page

The header now shows the plan's session and all-models weekly usage on every view, in the server's own colours. It
links to a Usage page with every window Claude Code's `/usage` lists, per-model weeks included, and its "What's
contributing to your usage?" tips. The backend reads `/usage` as a one-off Agent SDK query, which costs nothing: at
startup, every 5 minutes and shortly after turns end. Each read goes out as `usage.updated`.
Spec: `docs/specs/2026-11-29-usage-status.md`.

## Detail
- Rejected spawning `claude -p "/usage"`: it depends on whichever `claude` is on PATH, while the SDK's bundled binary
  is the one every session runs on.
- Rejected the SDK's experimental usage control request: it has structured tips, but no `severity`, and the SDK says
  not to rely on it. Once it's stable, its `behaviors` could replace the text parser in `usage/tips.ts`.
- Rejected `rate_limit_event` messages from running sessions as the source: they carry only the window that changed,
  with no severity and no per-model rows. They could later trigger a read early.
- Rejected a fresh read for the tips each time the Usage page opens: every read already has them, so the page shows
  the last read's tips at once, with no wait or Try again.
- Rejected keeping the last read in SQLite: after a restart the numbers could be hours old. "Reading usage…" for a few
  seconds is honest.
- The tips parser reads the section from its heading to the end of the text, as every read so far had it. Any line it
  doesn't know turns the whole section into raw text on the page, and that includes a new section added after it.
  A share written as "<1%" would do the same, since no read so far has had one.
- Reset times are normalised to plain ISO (`…731Z`). The server sends microseconds and `+00:00`, and not every
  browser parses that.
- The service keeps exactly one timer, and `nextReadAt` is when it's due. A read sets it to +5 min, or +30 s when the
  read failed and the one before it didn't, so a failed retry waits for the 5-minute tick. A turn end within a minute
  of the last read's start pulls that timer forward to start + 60 s, and never pushes it back. A turn that ends while
  a read runs is covered when that read ends. A read started for a turn stands in for the 5-minute one.
- Turn ends come from `refreshUsageAfterTurns`, which wraps the SDK runner in `server.ts`, so `Hive` and
  `ProjectChats` don't change. The trust probe and the usage read don't go through the runner.
- Known gaps, both shown as "No plan limits": a long-lived token without the profile scope, and a hive that starts
  while Claude Code can't reach claude.ai, if that comes back as `rate_limits` null. The second fixes itself on the
  first `ok` read. After an `ok` read, a read without rows is `failed`, never `no-limits`.
- New idea no longer takes the header's free space (`margin-left: auto`). The meter takes it, as in the mockup, so
  both sit at the right.
- Verified live on a scratch hive: the header and Usage page matched `claude -p "/usage"`, Fable's week included.
  After a project-chat turn ended, both open tabs showed the new percentage and "Updated just now" within 6 s,
  without a reload. The failure path with the network really off wasn't run. The service tests cover it, and the
  failed page was checked by mocking `/api/usage` in the browser.
