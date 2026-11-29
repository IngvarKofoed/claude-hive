# Try it on For you: Accept and the app's link

A Try it entry on For you now offers Accept, and links to the card's running app, or says "App starting…", "App
stopped" or "App didn't start". A Try it card stuck on a failed Send back pick offers its error line's Retry, Back to
Build and Back to Spec on the list. Send back stays on the card page, where you write the feedback. The setup now marks
which of the app's processes is the one you open.
Spec: `docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md`.

## Detail
- **Revisits `2026-11-28-lane-actions`,** which left every card in Try it without buttons on For you. `forYouActions`
  drops its Try it exclusion and `accept` joins `ENTRY_ACTIONS`; the shared `laneActions` is unchanged, so Accept is
  greyed with "Send your feedback, or edit it away first." exactly as on the card page.
- **Extends the setup report of `2026-11-27-worktree-setup-and-try-it`:** each `start` entry has a required
  `open: boolean` in `SETUP_SCHEMA`. `StartCommand.open` is optional, and `parseSetupReport` still takes a report
  without it. Setups stored before this change fall back to the last entry with an address (`openStart` in
  `board/forYou.ts`); a marked entry with no address is skipped, and the first marked one wins over a later one.
- **The server words the link or the line** (`entryApp`, into `ForYouItem.app`), from `appStopped`, the setup's status
  and the app runner's `status()`, matching the process by `what` and port. The port comes from the entry, or from its
  URL for older setups: `portFromUrl` moved from `hive.ts` to `preview/apps.ts` so both can use it.
- **For you reloads on `setup.updated`, and on `app.updated` only when `appStopped` or a process's state changed**
  since that card's last event, keyed per card in `ForYouProvider`. Output alone never reloads. Events for cards the
  list doesn't show in Try it aren't skipped: a card's first `running` can arrive before the `card.updated` load that
  lists it, and skipping it would leave the entry on "App starting…". So the first `app.updated` per card after the
  page loads reloads the list once, since entries carry no process states to seed the keys.
- **Rejected:** the page working out the link from live app events (a reload landing after a newer event would
  overwrite it, and For you's rule is that the server words every entry); a reload on every `app.updated` (it fires up
  to once a second while an app prints); the mark on `AppProcess` (only the backend reads it).
- **A Try it entry's card link now reads "Open the card",** not "Try it", which read as though it opened the app (the
  spec's open question, taken at its default).
- **Known gaps:** a process that ran and then crashed reads "App didn't start", since the runner doesn't remember that
  it ran. "App didn't start" shows for a moment right after Prepare it again (the runner still holds the old, stopped
  processes until the ports are swept) and during Stop (a process can exit before `appStopped` is stored); the next
  `app.updated` corrects both. Try it's panel on the card page doesn't show the mark.
- **Verified in the browser** with the real hive and built page on the card's port 5230, on a scratch database with a
  throwaway repo. No Claude session ran. Card A was in Try it with two `node -e` HTTP servers, a backend and a
  frontend marked `open`, which startup recovery started. Card B was in Try it with stored Send back words and a
  failed pick's error line. Seen: card A's entry linked the frontend's address, with Accept, and the link opened in a
  new tab. With the card page in a second tab, Stop turned the entry into "App stopped" without a reload, and Start
  showed "App starting…" and then the link (caught with a MutationObserver, since the line lasts a fraction of a
  second). Card B offered Retry, Back to Build and Back to Spec, with Accept greyed and "Accept: Send your feedback, or
  edit it away first." Accept on card A made both ports refuse connections and turned the entry into the Ship entry
  at the end of the list. No console errors, and every request returned 200. Not pressed: Retry, Back to Build, Back
  to Spec and Land on main, which start sessions or git work and are covered by tests.
