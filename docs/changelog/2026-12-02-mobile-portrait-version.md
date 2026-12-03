# The hive from your phone

The hive now answers Tailscale on its own port, over HTTPS with its own name-constrained certificate, and nothing on
the local network; the Mac's page stays on `http://localhost`. There's no pairing: any device your tailnet lets reach
the Mac lands on Home. On a phone held upright, Home, the card page (two tabs and a dock), New idea and project chats
have a layout of their own, the other pages fit the width, and a card's Try it app opens at its port + 1000.

## Detail
- Spec: `docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md`. Mockup: `docs/mockups/mobile-version-255764/`.
- Rejected, from the spec: the app's own port on the Mac's other addresses (an app that binds all addresses would
  clash), a self-signed server certificate with no root (every new address would need trusting again), a second port
  for HTTPS, the root over plain HTTP or by AirDrop, listening on every address, and a certificate library
  (`/usr/bin/openssl` is there, run through `execFile`).
- Rejected after it was built: pairing with a one-time code from the Mac, a `hive_device` cookie, a Device table,
  mockup keys and Unpair. Pairing over local Wi-Fi went over a connection nobody had checked, so someone in the middle
  could take the code; the cookie reached every other HTTPS service on the Mac's name; five wrong tries voided any code.
  You chose to open only localhost and Tailscale instead, where Tailscale checks who each device is.
- Rejected after it was built: listening on local-network addresses and the Mac's `.local` name. Café, hotel and office
  Wi-Fi hand out the same private ranges. The address set is Tailscale's own addresses and name, from
  `tailscale status --json`; without Tailscale the set is empty and the hive answers only the Mac.
- The hive binds loopback and Tailscale's addresses, nothing else, not even for a moment: the Try it proxy used to bind
  `0.0.0.0` and `::` to see whether another program held port + 1000 on all addresses, and now asks `lsof` for a
  `*:port` listener instead (`heldOnAllAddresses` in `preview/ports.ts`). A test records every address bound.
- The root vouches for `ts.net` and Tailscale's ranges (100.64/10, fd7a:115c:a1e0::/48) only. The earlier build's root
  also permitted `.local` and the local network's ranges (10/8, 172.16/12, 192.168/16, fc00::/7); a root found with
  those is made again, so a phone that trusted it trusts the new one once more.
- No pairing means every device Tailscale lets reach the Mac gets the hive's full access, shared nodes included. Who may
  reach it is set in Tailscale's access controls.
- Mockup files are the one response that may be framed: their route takes `X-Frame-Options` off and its sandbox CSP
  replaces `frame-ancestors`. Everything else sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`.
- Settings shows the root's own dates, made once and valid 10 years, beside its fingerprint; the server certificate
  (730 days) is made again without new trust, so its dates aren't shown.
- LibreSSL constraint: macOS's `/usr/bin/openssl` is LibreSSL 3.3.6, which has no `-addext`; every extension goes through
  `-config` and `-extfile` files in a temporary folder. The root's name constraints use openssl's `ip/mask` form.
- Known gap: an app whose page calls another of its ports at an absolute `localhost` address reaches the phone itself;
  only relative links, and apps that proxy their API, work from a device.
- Known gap: the root's DNS constraint is all of `ts.net`, so a stolen `ca.key` could vouch for any tailnet's names to
  the phone; the key is readable by every process of the user, sessions included.
- Fixed in the adversarial pass, each with a regression test: the page could be framed; handed-off sockets never
  started Node's header and request time limits (the servers emit `listening`), and device connections are now capped;
  the proxy rewrote any host's Origin on the right port, let a bad status line crash the hive, passed upgrade answers
  unfiltered and `Clear-Site-Data`, and missed a port another program held on all addresses; a Try it app relaying to
  the hive on loopback passed a device off as the Mac (the proxy now adds `x-hive-device-proxy`, which the guard never
  takes for the Mac); the root could vouch for mail addresses and sub-CAs (now `pathlen:0`, EKU `serverAuth`, mail
  subtree `.invalid`); a root found on disk wasn't checked (now its constraints and key must be the hive's, and its
  folder the user's); and 100.64/10 was taken on any interface (now only Tailscale's own addresses).
- Fixed in Check: the phone's project chat log had a fixed cap (viewport − 17rem) that pushed the dock and Send off
  the screen; it now fills what the bar, the buttons and the dock leave (ChatLog's `fill`) and scrolls inside. A page's
  Add project… link did nothing on the phone, since the dialog lives only in ☰'s sheet: it now opens the sheet with the
  dialog in place, and the sheet closes with it. On the phone the path field no longer keeps its 220px minimum, which
  covered Add, and the texts around the link no longer point at a header selector the phone doesn't have.
- Found and left as they were before this change: the Vite dev page's port (5173) is trusted as the Mac's page in a
  built hive too, and any local forwarder that rewrites Host to `127.0.0.1` (a container's `host.docker.internal`, an
  `ssh -L`, Vite started with `--host`) passes as the Mac.
- Verified against a scratch hive on 5220: it listens on loopback and the Mac's two Tailscale addresses only, and
  `https://<Wi-Fi address>:5220` and `:6223` don't connect; over the Tailscale name a device gets in with no pairing,
  `/api/pair` is a 404, `http://` gets a bodyless 308, and the downloaded root's fingerprint matches Settings, whose
  dates are the root's (valid to 2036, while the server certificate runs to 2028); mockup files carry their sandbox CSP
  and no `X-Frame-Options`; a Try it app answered through 6223 with Host `localhost:5223`. With Playwright at 390×844
  over Tailscale: Home with no Pair page and no sideways scroll, Settings' Tailscale address and Install the
  certificate, and the mockup's module script, font and `fetch()`. Earlier in the build, at 390×844: a question
  answered on Home, Good from Mockup's dock, the dock above a shrunk viewport, Send back from Try it's dock,
  `scrollWidth == clientWidth` on every page and both tabs of every lane, and a notification sent while only the
  phone's tab was in front. Desktop screenshots at 1280 and 900 of Home, Board, a card per lane and Settings were
  pixel-identical to main's build (Settings' new panel is below the first screen).
- Not verified here: the real iOS keyboard and Safari's visual viewport, installing and fully trusting the root on iOS
  or Android, whether iOS accepts the name-constrained root, the macOS firewall prompt, and a real phone on the tailnet
  (a browser on the Mac itself, at the Tailscale name, stood in for it). Good and Send back were checked as requests
  from the dock, not as real lane moves, to start no Claude session.
