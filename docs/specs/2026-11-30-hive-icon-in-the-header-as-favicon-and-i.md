# Hive icon in the header, as favicon and in notifications

Claude Hive gets one icon, the **Honeycomb** you picked in Mockup: three cells of a comb, with the top cell in the
accent, like the card that needs you. It shows in three places. In the header it sits left of "Claude Hive", drawn
inline and colored by tokens so it follows the theme. In the browser tab it's the favicon, on an orange tile, served
by the hive itself. On every macOS notification it's the image on the right side, as a PNG of the same tile attached
with terminal-notifier's `-contentImage`. Today the tab shows a blank favicon (`index.html` sets `data:,`), the header
shows only the words, and notifications carry no picture.

The look is the approved mockup: `docs/mockups/icon-on-page-and-farvio-1dea97/index.html` ("The icon": the header in
Light and Dark, the favicon on light and dark tabs, the tile at 16–64 px) and `in-place.html` (the header and board in
a browser window, and notifications with the icon on the right). The icon's geometry is in that folder's `icons.js`.

## Outcome

**What you get:**

- The honeycomb left of "Claude Hive" in the header, centred on the header's line. Icon and name are one link to the
  Board.
- The browser tab shows the orange honeycomb tile as its favicon, in the built page and under `npm run dev`.
- Every hive macOS notification, the Settings test one included, shows the tile as its image on the right.

**How to verify:**

- Open the hive in Light, then switch to Dark in Settings: the header's icon has a dark mark and an orange top cell in
  Light, and a soft white mark and a lighter orange top cell in Dark. Clicking the icon or the name opens the Board.
- Look at the tab, once with `npm start` and once with `npm run dev`: it shows the orange tile. The network panel lists
  the favicon from the hive's own address, and no request goes to another host.
- In Settings, press **Send a test notification** twice: both notifications show the tile on their right side.
- Let a card join For you, with the page in the background: its notification shows the tile on the right.

## Key decisions

- **The header's mark is an inline SVG colored by tokens** (extends). A `HiveMark` component draws the three cells, and
  its CSS module fills them from two new tokens, `--color-logo` and `--color-logo-accent`, sized by `--logo-size`. The
  dark block redefines only `--color-logo-accent`, as the existing token rules require.
- **The favicon is a static file in a new `packages/frontend/public/`** (new). `favicon.svg` is the tile. Vite serves
  `public/` at the root under `npm run dev` and copies it into `dist/`, which `express.static` already serves. Nothing
  else in the page needs a public folder today, so this is the first one.
- **The tile's colors are fixed, in the image files** (diverges). DESIGN-PRINCIPLES keeps raw colors in `tokens.css`,
  but neither a browser's tab strip nor a macOS notification knows the hive's theme. The tile is the light accent
  `#c2410c`, with a white mark and an ink (`#1b1b18`) top cell. A one-line exception goes into DESIGN-PRINCIPLES.
- **The notification image is a committed PNG** (new). `packages/backend/assets/hive-icon.png` is `favicon.svg`
  rendered once at 256 × 256 (e.g. `rsvg-convert`). macOS attaches only PNG, JPEG or GIF, not SVG. Nothing renders it
  at build time, so no dependency is added.
- **The sender attaches the image, not the notifier** (extends). `TerminalNotifierSender.send` adds `-contentImage` to
  every note. The test notification and every card or chat notification already pass through it, so "every
  notification" holds by construction, and `Note` and the notifier don't change.
- **The committed PNG is attached directly, after an exists check** (new). terminal-notifier 3.1.0 makes its own
  temporary copy before macOS attaches it. On 2026-11-30, two notifications sent with `-contentImage` pointing at a
  throwaway PNG both exited 0, and the file was still there afterwards. A missing PNG sends the notification without
  an image and logs why. It doesn't count as a failed send.
- **The header link keeps its name** (reuses). The icon is `aria-hidden`, so the link is still named "Claude Hive",
  and nothing that finds it by name changes.

## Goals

- Make the hive's tab, header and notifications recognisable at a glance among other tabs and apps.
- One icon, drawn the same in all three places, readable in Light and Dark.

## Non-goals

- A favicon that changes while something waits for you (a dot or a count).
- Changing the tab title, the name's wording, or anything else in the header's layout.
- The app icon on a notification's left side. terminal-notifier 3.x can't set it (`-appIcon` is removed).
- macOS app, home-screen or install icons (a PWA manifest).

## Design

### The mark

The mark is drawn on a 32 × 32 grid as three pointy-topped hexagons of radius 7: the top cell centred at (16, 9.63),
and the lower two at (8.64, 22.38) and (23.36, 22.38). Each has a 1.5 stroke in its own fill color, with round joins,
which softens the corners. The top cell is the accent and the lower two are the mark. `HiveIcons.mark` and `hex()` in
the mockup's `icons.js` are the reference. The builder writes the points out as literals and doesn't compute them at
runtime.

### Header

`components/HiveMark.tsx` renders `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">` with the three
polygons. Two classes in `HiveMark.module.css` set them apart: the cells take `fill` and `stroke` from
`var(--color-logo)`, the top cell from `var(--color-logo-accent)`, and the SVG's width and height are
`var(--logo-size)`. Stroke width and join stay as SVG attributes, not styles.

In `Header.tsx` the existing `<Link to="/">` wraps `<HiveMark />` and the name. `.name` in `Header.module.css` becomes
`display: inline-flex; align-items: center; gap: var(--space-3); white-space: nowrap`, as the mockup's `.header-name`
has it. The icon is `flex: none`. At 24 px it stays inside the 44 px line the nav links already set, so the header's
height doesn't change.

Tokens, in `tokens.css`:

| Token | Light | Dark |
| --- | --- | --- |
| `--color-logo` | `var(--color-text)` | (follows `--color-text`, `#d4d4d4`) |
| `--color-logo-accent` | `var(--color-accent)` (`#c2410c`) | `#f0883e`, so the orange still reads on charcoal |
| `--logo-size` | `24px` | |

`--color-logo` needs no dark value: it resolves against whichever `--color-text` is on. The mockup's `tokens.css`
repeats `#d4d4d4` in its dark block, and that line isn't needed.

### Favicon

`packages/frontend/public/favicon.svg` is the tile: a 32 × 32 rect with `rx="7"` filled `#c2410c`, then the mark
inside `translate(3.5 3.5) scale(0.78125)`, with white cells and an ink `#1b1b18` top cell (`HiveIcons.tileSvg` in the
mockup). In `index.html`, `<link rel="icon" href="data:," />` becomes
`<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`. The file is the hive's own, from `127.0.0.1`, so nothing
loads from the network.

### Notification image

`packages/backend/assets/hive-icon.png` is `favicon.svg` rendered at 256 × 256 and committed. Its background is
transparent: the corners outside the tile's `rx="7"` stay clear, so no white corners show on a notification in macOS
Dark (`rsvg-convert -w 256 -h 256` keeps them transparent by default). A comment where the
sender names the file says it's a rendering of `favicon.svg`, so a change to one goes into both.

`SenderDeps` gains `image: string | null`, the PNG's path. `defaultSenderDeps` resolves it from `import.meta.url`, as
`server.ts` resolves `pageDir`; the backend runs from `src/` with `tsx`. Tests pass their own path or `null`. In
`send`, after the helper is found, the sender checks that `image` exists, with `deps.exists`. If it does,
`noteArgs(note, image)` appends `-contentImage <image>`. If it's missing, the sender logs one line and sends without an
image. The other arguments are unchanged.

The exists check matters because terminal-notifier writes to stderr when an image is missing or unusable, and sends
the notification anyway. The sender reads any stderr as a failed send and shows it in Settings. Attaching only a file
that's known to be there keeps a good send from showing as a failure.

### Docs

- **ARCHITECTURE.md**, the Notifier row: it attaches the hive's icon to every notification as its image
  (`-contentImage packages/backend/assets/hive-icon.png`). Its Project Structure tree gains
  `packages/frontend/public/` (`favicon.svg`) and `packages/backend/assets/` (`hive-icon.png`).
- **CONCEPT.md**, the macOS notification paragraph under Hands Off: notifications carry the hive's icon.
- **DESIGN-PRINCIPLES.md**, Look: the icon's image files, `public/favicon.svg` and the notification PNG, keep fixed
  colors, since a tab strip and a notification don't know the theme. The header's mark takes its colors from tokens.

## Open questions

- **Q:** Should the example notifications under Settings → What a notification says show the tile on the right too?
  **Default:** no. They preview the words, and the brief scopes the icon to real macOS notifications.
- **Q:** Should there also be a PNG favicon for browsers that don't show SVG favicons? **Default:** no. Chrome, Firefox
  and Safari 26 (macOS 26, where the hive runs) all show SVG favicons. A `<link rel="icon" type="image/png">` can be
  added later if one doesn't.
- **Q:** 256 × 256 for the notification PNG? **Default:** yes. macOS shows it at about 40 pt, and larger when you
  expand the notification, so 256 is sharp on Retina without being a large file.

## Alternatives considered

- **One SVG for the header, via `<img>` or a CSS mask.** An `<img>` can't follow the theme's tokens, and a mask can
  only fill one color, which would lose the accent cell. Inline SVG is three polygons.
- **The favicon as a `data:` URL in `index.html`.** It needs no public folder, but it puts escaped SVG markup in the
  page's head, beside the theme script, and splits the tile from the file the PNG is rendered from.
- **Rendering the PNG at runtime or build time** (sharp, resvg). That's a native dependency for one static image.
- **One PNG in `frontend/public/` that the backend also reads.** The backend would reach into the frontend's sources.
  Each package keeps the file it uses.
- **A temporary copy of the PNG for each send,** in case macOS moved the attached file into its store. Dropped after
  the 2026-11-30 test showed terminal-notifier 3.1.0 leaves the file in place.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk, in parallel.** The lead builds the `(new)` and `(diverges)` look itself:
  `favicon.svg`, its PNG rendering into `packages/backend/assets/`, `HiveMark`, the header, the tokens, `index.html` and
  the three docs. One subagent builds the sender's `-contentImage` with its exists check in
  `packages/backend/src/notifications/sender.ts` and its tests, against the PNG path the spec fixes.
- **Opus 5.5 lead, Sonnet 5.5 for the sender.** The look has to match the mockup by eye. The sender change is
  well-specified backend work with its own tests.
