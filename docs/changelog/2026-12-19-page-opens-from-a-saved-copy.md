# The page opens from a saved copy while its own machine is down

The installed app, and any tab at a Tailscale name, now open within about 3 s while the machine that served them is
down: `public/sw.js` keeps a copy of the page in its `hive-page` cache and serves it when that backend doesn't answer.
The page no longer waits on its own backend to render, and with more than one backend Home and the Board show that
machine as down like any other, not as a load error.

## Detail

- **Rejected Workbox and `vite-plugin-pwa`:** a dependency for about a hundred lines, and the plugin writes its own
  `sw.js`, which would fight the hand-written push worker. The worker stays one plain file the backend serves.
- **Rejected a precache list made at build time:** it needs a Vite plugin and a list kept in step, and would fetch all
  of Fontsource's 116 font files (2.9 MB) on every release. The worker keeps only the `/assets/` files the HTML names,
  and the fonts as the browser fetches them.
- **Font subsets a device never fetched aren't in the copy.** While the machine is down, text that would need one uses
  the next font in the stack.
- **A save is whole or nothing:** the HTML goes under `/` only once every `/assets/` file it names is cached, and an
  `/assets/` answer in `text/html` is the backend's fallback page for a missing file, never kept. A save prunes every
  cached `/assets/` file neither the new HTML nor its stylesheets' `url()` values name.
- **The copy keeps the page's framing rules:** it's stored as a fresh answer (so a redirect the fetch followed never
  reaches a navigation), carrying the original's `X-Frame-Options` and `Content-Security-Policy`, or `DENY` and
  `frame-ancestors 'none'` when it had none. Stored with its type alone, as the first build did, a page opened from the
  copy could be framed by a same-site page while its machine was down, and the other backends' lane actions, which let
  in its Origin, clickjacked through it.
- **The `hive-page` marker** in `index.html` keeps the worker off another app: a 200 HTML navigation without it (a port
  a Try it app had, used again) deletes the cache and unregisters the worker.
- **No copy at `localhost` or an IP address:** the worker checks its own origin with `canPointElsewhere`'s rule plus
  `localhost`, and `registerPageWorker` registers it only where `canPointElsewhere` holds.
- **`settled` is sticky:** a slice that read unreachable once stays settled, so a reach that flips back to ok while its
  reload runs doesn't blank Home again.
- **The In progress column's "Couldn't load the cards in progress."** now counts, with several backends, only machines
  that read `ok`: with every machine down it showed that line in place of each machine's "Can't reach … yet.", where
  the Board already showed every machine greyed. Found in the browser check; not in the plan.
- **Still waiting on `loaded`:** the Projects page, Bin and Stats. The spec named only Home, the Board, the In progress
  column and the Projects selector.
- **Add project's On** now picks the page's own machine while it answers, else the first that does (the spec's open
  question, taken at its default). That default is fixed once you type a path, whose folder completion asks the
  machine, or pick one yourself: following reach after that sent the "Create it?" answer, and the completion list, to
  a machine that never asked.
- **The page doesn't know it came from the copy:** its own machine reads as down after the usual 10 s reach check, and
  an older copy shows in the header's version line; it doesn't reload when a newer page is there.
- **Verification was on one machine only:** Playwright's Chrome at this Mac's Tailscale name (Tailscale's certificate),
  with a made-up second machine in `hive.backends` that never answers, so every backend was down whenever this one
  was. Checked: the worker registers and keeps `/`, the script, the stylesheet, the fonts the page fetched, the
  manifest and an icon; with the backend stopped `/` and `/on/<label>/cards/x` render from the copy at once (a refused
  connection fails fast, so the 3 s wait never ran); the header names the machine and Home has no error line; the
  rows come back without a reload when it starts again; a rebuilt page reaches the next open and the copy follows it,
  the old script pruned and the fonts kept; `http://localhost` registers no worker and doesn't open while the backend
  is stopped. Not checked in a browser: a second machine that's up, the iPhone app, a tapped notification with a
  machine down, and a backend that hangs rather than refuses.
