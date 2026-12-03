# The hive as an iPhone app, with notifications

The hive installs on the iPhone's home screen as a "Claude Hive" web app, and once you turn notifications on in it,
the iPhone gets the same notifications as the Mac, in the same words, through Apple's push service, behind its own
switches. While HTTPS Certificates are on for the tailnet, the Mac's Tailscale name is served with Tailscale's own
Let's Encrypt certificate, so the iPhone opens it with no warning and nothing installed: iOS kept warning about the
hive's own root even fully trusted, and without a trusted certificate no service worker, and so no push, can run.

## Detail

- **Revisits `2026-12-02-mobile-portrait-version`'s certificate choice.** Every device used to get the hive's own
  name-constrained root. Now the name gets Tailscale's certificate by SNI (`tls/deviceTls.ts`), on the hive's port and
  on each Try it proxy; Tailscale IPs, and the name while there's no Tailscale certificate, still get the hive's own.
  The cost, accepted: turning HTTPS Certificates on publishes the Mac's Tailscale name in public Certificate
  Transparency logs. Rejected: a root without name constraints, which a stolen `ca.key` could use to vouch for any site.
- **Web Push written on `node:crypto`** (`notifications/webPush.ts`), not the `web-push` package, which brings
  `asn1.js`, `jws`, `http_ece` and a proxy agent. RFC 8291's Appendix A vector checks the encryption byte for byte.
- **One subscription, one iPhone.** A second device that turns notifications on takes over. Only a device's page may
  PUT it, with an endpoint on `https://web.push.apple.com/`. The VAPID subject is the origin the iPhone subscribed
  from, `https://<Tailscale name>:<port>`, so the hive names nobody to Apple.
- **The iPhone's retries live in memory:** 5 s, 30 s, 2 min, each dropped unless the wait is still there and the gate
  still passes. A restart seeds what's waiting as seen, so nothing is tried again after it. The Mac keeps its one try.
- **Stay quiet on the iPhone counts only the installed app, and only a report under 60 s old.** A suspended iOS app can
  leave its event stream half open for minutes, so the page reports every 30 s while in front, and with `keepalive` as
  it goes hidden. The Mac's page in front doesn't hold the iPhone back, and a device never silences the Mac.
- **Every `ensure()` runs `tailscale cert`,** at startup (without holding it up), on every change of the address set and
  every 12 hours; tailscaled answers from its own copy and renews with 30 days left (`--min-validity 720h`). Turning
  HTTPS Certificates off drops the held pair at the next read.
- **Known gap:** if the hive's own certificate can't be made, the listener still closes every TLS connection before the
  handshake, even with a Tailscale pair held.
- **Not checked on a real iPhone,** since the build can't drive one; Try it checks these first: whether Apple accepts
  the VAPID subject (a refusal shows as the iPhone's last failure, with Apple's status and reason); whether the worker
  registers and push arrives on a port other than 443 (a worker that won't register shows its error in Your iPhone);
  the icon on the home screen and in Spotlight; the app opening full screen; a tapped notification opening the card;
  and the Let's Encrypt path itself, since the tailnet used for the build had HTTPS Certificates off.
- **The icon** is `public/app-icon.svg`, the favicon's tile with square corners (iOS rounds them, and turns
  transparent ones black), rendered once with `rsvg-convert` and committed, as `hive-icon.png` is.
