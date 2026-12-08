# Phone shells follow the keyboard's slide

On the phone, the card's lane view and a project chat are now fixed on the visible screen, at `--viewport-top` and
`--viewport-height` tall, as the sheets are. While iOS slides the page to show the reply box, the dock stays on the
keyboard and the header at the visible top, and nothing is left over when the keyboard closes.

## Detail
- Spec: `docs/specs/2026-12-08-reply-box-stays-on-the-ios-keyboard.md`. Revisits
  `2026-12-05-phone-status-bar-and-keyboard-sheets`, whose open question kept "the shells don't follow
  `--viewport-top`": they followed only the height, from the document's top, so the slide left them behind and the dock
  floated above the keyboard and sprang back.
- Also revisits `2026-12-07-phone-header-pinned-at-the-top`, which left the header on the shells with the keyboard up
  unchecked. The header still rides in the shell, sticky at its top, which is now the visible screen's top.
- Out of the flow: once fixed, the shells leave the document no height, so the window has nothing to scroll on these
  two pages, and the visible screen's slide (`offsetTop`, not `pageTop`) is the only offset iOS can add.
  `.page:not([data-page="lane"])` is untouched, so History, Sessions and Tokens still scroll the window.
- The shell keeps no fill of its own: it's now a fixed, full-width box at the top edge, the kind Safari 26 tints its
  status bar from, and the header must stay the first fill there.
- Rejected: a page lock that stops the slide (the fallback if following it fails on the iPhone); a `translate` on the
  in-flow shell, which leaves the window scrollable and makes the shell the containing block of fixed boxes inside it;
  `interactive-widget=resizes-content` and the VirtualKeyboard API, both Chromium's; scoping the rules to the
  installed app only, through `isInstalledApp()` or a display-mode block; and a fill of its own on the shell.
- The open question on `overscroll-behavior: contain` on `.main` kept its default, no. A frame of lag while dragging
  the page with the keyboard up is accepted: `useVisibleScreen` is unchanged, with no batching into animation frames.
- Checked only in a headless browser with the two values forced on `<html>`: the real iOS keyboard, typing that grows
  the box, dragging and releasing the page, closing the keyboard, and Safari's status-bar tint in a tab in Light and
  Dark weren't checked on a device in the build. They're left to Try it.
