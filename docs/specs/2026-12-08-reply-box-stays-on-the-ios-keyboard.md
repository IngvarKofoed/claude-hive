# Reply box stays on the iOS keyboard

In the hive's home-screen app on the iPhone, the dock with the reply box floats above the keyboard and springs back
while the keyboard is open, on a card's lane view and in a project chat. When the keyboard opens, iOS keeps the
layout viewport's size and slides the visible part of the page (the visual viewport) down inside it to show the
focused box. The two shells follow only the visible screen's height (`--viewport-height`), from the document's top, so
the slide leaves them behind. The sheets already follow its top too (`--viewport-top`). This card places both shells
the way the sheets are placed: fixed on the phone, at the visible screen's top and as tall as it. They follow the
slide instead of stopping it. That answers the open question left at "no change" in
`docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md`.

## Outcome

**What you get:**

- On a card's lane view and in a project chat in the home-screen app, the dock sits right on the keyboard as it
  opens, while you type and after you close it. The pinned header stays at the top of the visible screen, and the
  chat between them scrolls as it does now.
- While you drag the page with the keyboard up, the dock may trail the keyboard by a frame. It settles back on the
  keyboard as soon as you stop.
- Safari in a tab on the phone gets the same fix, and its status bar keeps the color it has now. Sheets, History,
  Sessions and Tokens, the other pages and every window wider than 40rem stay as they are.

**How to verify:**

- On the iPhone, in the home-screen app, open a card in Refine and tap the reply box. The dock sits on the keyboard
  with no gap while it slides up, and the header stays at the top. Type until the box grows a line or two, and the
  dock stays on the keyboard.
- With the keyboard up, drag on the header or the dock and let go. The dock settles back on the keyboard. Close the
  keyboard: the page is back as it was, with no gap or leftover offset. Do the same in a project chat.
- On the iPhone, in Safari in a tab, open a card and a project chat, in Light and in Dark. The status bar has the same
  color as before this card. Tap the reply box, and the dock sits on the keyboard.
- In a 390-wide browser window, set `--viewport-top: 200px` and `--viewport-height: 450px` on `<html>`. A card's lane
  view and a project chat then start 200px down, with the header at their top and the dock's bottom edge at 650px.
  History and the Board don't move, and at 1400 wide nothing moves.

## Key decisions

- **Placed like the sheets** (extends). In the 40rem block, `CardFrame.module.css`'s `.page[data-page="lane"]` and
  `ProjectChat.module.css`'s `.page` become `position: fixed; inset-inline: 0; top: var(--viewport-top, 0px)`, and
  keep `height: var(--viewport-height, 100dvh)`. They read the same two values `Sheet.module.css` reads, from the one
  root writer. There's no new measurement.
- **Out of the flow** (new). Once the shell is fixed, the document has no height on these two pages, so the window
  has nothing left to scroll. The visible screen's slide is then the only thing iOS can move, and the shell follows
  it. Today the shell is in the flow, and iOS can scroll the window by the keyboard's room too.
- **`top`, not a transform** (reuses). The shell moves by its `top`, as a sheet does. A `translate` on an in-flow
  shell would leave the window scrollable. It would also make the shell the containing block of every fixed box
  inside it.
- **No script change** (reuses). `useVisibleScreen` in `components/phone.ts` already writes `--viewport-top` on the
  visual viewport's `scroll` as well as its `resize`. There's no batching into animation frames and no new listener.
  The frame of lag while dragging is accepted.
- **The header rides in the shell** (reuses). `Header` is the first child of each shell's `.page` and stays sticky.
  Since the window can't scroll, it sits at the shell's top, which is now the visible screen's top.
- **Every phone width, not only the installed app** (reuses). The rules go in the plain `(max-width: 40rem)` blocks,
  as every phone rule does. You chose this over the brief's "Safari in a tab as now", since the tab slides the same
  way. The cost of scoping would have been the forced-values check: it would need the app's mode set first. On the
  Mac, `--viewport-top` is 0, so a narrow window looks as it does now.
- **The shell has no fill** (reuses). The shell becomes a fixed, full-width box at the top edge, the kind Safari 26
  tints its status bar from (`docs/changelog/2026-12-05-phone-status-bar-and-keyboard-sheets.md`). It keeps no
  background of its own, as now, so the first thing drawn at the top is still the header in its own fill. The bar
  should keep taking its tint from the header, and the Safari bullet in How to verify checks that it does.

## Goals

- Keep the dock on the keyboard and the header at the visible screen's top on the two pages with a reply box.
- Leave nothing behind when the keyboard closes.
- Change nothing on the pages that scroll the window, in the sheets, or above 40rem.

## Non-goals

- Stopping the slide (locking the page). It's the fallback if following the slide fails on the iPhone (see
  Alternatives considered).
- Settings jumping back to a focused field while you scroll. That's iOS's own pull, and a card of its own.
- The bottom sheets, which already follow the visible screen's top.
- Pages that scroll the window: Home, the Board, Ideas, History, Sessions, Tokens and the rest.
- The header's look and the status bar.
- Landscape and the iPad.
- Pinch zoom. A zoomed shell stays on the visible screen vertically, as a sheet does. The 16px text fields already
  keep iOS from zooming when one takes focus.

## Design

### The two rules

`pages/CardFrame.module.css`, in its 40rem block:

```css
.page[data-page="lane"] {
  position: fixed;
  inset-inline: 0;
  top: var(--viewport-top, 0px);
  height: var(--viewport-height, 100dvh);
}
```

`pages/ProjectChat.module.css`'s 40rem `.page` gets the same four lines. Nothing else in either module changes. The
header, then the scrolling middle (`.main`), then the dock still split the shell's height as they do now.

**Why it lands on the keyboard.** `visualViewport.offsetTop` is the visible screen's distance from the top of the
layout viewport, and `position: fixed` measures from that same top. So a shell at `top: offsetTop` that is
`visualViewport.height` tall covers exactly the visible screen. Its bottom edge is the keyboard's top, the edge a
sheet already ends on. With the window unable to scroll, no second offset (`scrollY`) is added on top. That's why the
shells read `offsetTop` and not `pageTop`.

**The keyboard opening.** You tap the reply box, and iOS slides the keyboard up. It shrinks the visual viewport in
steps and slides it down to keep the box in view. Each step fires the visual viewport's `resize` or `scroll`, and the
writer updates both values. The shell moves down by the slide and loses the keyboard's height, so the header stays at
the visible top and the dock's bottom stays on the keyboard. The box is in view at every step, so iOS has no reason to
slide again, and nothing feeds back.

**Other fields in the scrolling middle.** That reasoning holds only for the dock's reply box. The lane view has text
fields inside `.main` too: a question card's own-words answer in the chat log, and the Ideas lane's Edit fields. When
one near the bottom of `.main` takes focus, the shell gets shorter and the field can end up under the keyboard. iOS's
slide can't bring it back, since the shell now moves with the slide. Only `.main` scrolling to the field can, and
nothing in this card does that: it's left to WebKit, on focus or as you type. The sheets scroll their focused field into
view once the visible screen settles (`components/ui/Sheet.tsx`); the shells don't. This isn't a regression, since the
field was hidden before too, when the shell was left behind. If it shows in Try it, Send back asks for the shells to
scroll the focused field into view as the sheets do.

**Typing.** When the box grows a line, the dock grows and `.main` shrinks. The shell's bottom edge doesn't move.

**Dragging.** A drag on the header or the dock slides the visual viewport, and so does a drag on the chat once it's
scrolled to its end, where iOS passes the scroll on to the page. The shell follows on the next `scroll` event, a frame
late. If WebKit sends those events only when the slide stops, the dock rides with the page while you drag and drops
back onto the keyboard when you let go. The brief accepts that too.

**The keyboard closing.** The visual viewport grows back to the layout viewport's size, so its `offsetTop` can only be
0 again. The window never scrolled, so nothing is left over.

**Before the writer runs,** the fallbacks give `top: 0` and `100dvh`, which is today's first paint.

### What stays as it is

- **The header.** It's sticky with z-index 5, now inside the shell's stacking context, since a fixed box always forms
  one. On the phone everything that opens over it is a `Sheet` in the top layer, so the order of what you see doesn't
  change.
- **The dock,** with its fold and its home-bar room dropped while its box has focus.
- **The sheets,** already placed on the visible screen.
- **History, Sessions and Tokens.** `.page:not([data-page="lane"])` keeps scrolling the window. Moving between them
  and the lane view switches the rule with `data-page`.
- **Every window wider than 40rem.** Both rules are only in the phone blocks.

### Docs

- `docs/DESIGN-PRINCIPLES.md`, Phone, "The visible screen is measured once". It now says the card's lane view and a
  project chat are fixed at `--viewport-top` and `--viewport-height` tall, so they follow the keyboard's slide, as a
  sheet ends at the visible screen's bottom edge.
- The comments that say the shells follow only the height get the same correction: in `CardFrame.module.css`,
  `ProjectChat.module.css`, `ProjectChatPane.module.css` and `phone.ts`'s `useVisibleScreen`.
- A changelog entry that revisits `2026-12-05-phone-status-bar-and-keyboard-sheets`, whose open question kept "the
  shells don't follow `--viewport-top`". It also says the real keyboard was checked only in Try it, if it was.

## Open questions

- **Q:** Should the chat's scroller stop passing a drag on to the page at its ends (`overscroll-behavior: contain`
  on `.main`), so a drag on the chat never slides the page? **Default:** no. That's half of stopping the slide, which
  is out of scope. Try it shows whether the dock settles well enough without it.

## Alternatives considered

- **Stop the slide, a page lock.** Rejected in Refine in favour of following the slide, as the sheets do. If the dock
  doesn't hold on the iPhone in Try it, Send back asks for this instead.
- **Translate the in-flow shell by `--viewport-top`.** Rejected because the window stays scrollable under it, so iOS
  can add a second offset. A transform also makes the shell the containing block of every fixed box inside it.
- **`interactive-widget=resizes-content` in the viewport meta, or the VirtualKeyboard API.** Both let the page resize
  with the keyboard. Rejected because both come from Chromium, and the hive's phone is an iPhone.
- **The installed app only,** through a `data-` attribute set from `isInstalledApp()` or a display-mode block, so
  Safari in a tab stays exactly as now. Rejected: you chose every phone width.
- **A fill of its own on the shell,** the header's color or the page's, so the top edge's color is defined. Rejected:
  you chose to keep the shell unfilled and check the tab's status bar on the iPhone.
- **Read `pageTop`, or batch the writes into animation frames.** Not needed. `offsetTop` is in the coordinates that
  `position: fixed` uses, and a frame of lag is accepted.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5** (the hive's developer). The work is two CSS rules on one code path, their text pins in
  `styles/phone.test.ts`, and the doc lines that describe them. Nothing in it could be handed off without explaining
  all of it. The real keyboard is checked by hand in Try it. In the build, it's only checked by forcing the two values
  in a narrow window.

## Amendments

- 2026-12-08: Design, The keyboard opening, now limits "nothing feeds back" to the reply box and adds Other fields in
  the scrolling middle: a question's own-words answer or an Ideas Edit field near the bottom can end up under the
  keyboard, and only WebKit scrolling the middle shows it. Check found the reasoning held only for the dock's box; the
  build does nothing for these fields, and it isn't a regression.
