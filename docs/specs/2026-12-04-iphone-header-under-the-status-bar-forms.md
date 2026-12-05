# iPhone: header under the status bar, forms under the keyboard

In Safari on the iPhone the page runs edge to edge (`viewport-fit=cover`), but only its bottom pads for the home bar.
So the header starts under the status bar, where iOS blurs it, and a sheet's title and Close can end up there too. And
a sheet sits on the bottom of the layout viewport, which the keyboard covers, with its height following the visible
screen only on a card page or in a project chat. So New idea opened from Home keeps its full height while the keyboard
covers its lower half. The fix: the phone's header pads its top by the status bar's inset, and a strip in its color
stays behind the status bar once a page has scrolled. The visible screen is measured once, for every page, and every
sheet puts its bottom edge on the visible screen's bottom edge, right on the keyboard, with its top below the status
bar. A form's buttons stay pinned at the sheet's bottom while its fields scroll.

## Outcome

**What you get:**

- On every page in Safari on the iPhone, the header's name, Home, New idea and ☰ sit sharp below the status bar and
  Dynamic Island, with the header's own color behind the status bar, in Light and Dark.
- On a page that scrolls as a whole (Home, the Board, Ideas, Settings…), a strip in the header's color, with its
  bottom line, stays behind the status bar once the header has scrolled away.
- Every sheet's title and Close sit below the status bar. With the keyboard up, a sheet ends on the keyboard: New idea
  from any page, Make it an idea, Make it phases and ☰'s Add project keep the field you tapped in view, and a form's
  Add, Add & start and Cancel stay pinned above the keyboard.
- Closing the keyboard puts each sheet back to its full height, with the buttons right after the fields. On the Mac,
  and in any window wider than the phone layout, nothing changes.

**How to verify:**

- On the iPhone in Safari, open Home, the Board, a card and a project chat, in Light and then Dark: the header's
  controls are sharp below the clock and Dynamic Island, and tappable. Scroll Home (with entries) or the Board down:
  once the header has gone, the strip with its line stays behind the status bar; scroll back up and it's gone.
- Open New idea from Home and tap Idea, then type until it wraps several lines: the sheet ends on the keyboard, its
  title and Close stay below the status bar, the line you type in stays in view, and Add, Add & start and Cancel stay
  above the keyboard. Put the keyboard away: the sheet is full height again. Do the same from the Board, a card and a
  project chat.
- In a project chat, open Make it an idea and Make it phases and type in their fields; in ☰, open Projects shown, then
  Add project…, and tap the path: each field and its buttons stay above the keyboard, the folder list included.
- Tap the reply box on a card and in a project chat: the dock still sits right on the keyboard. On the Mac, at full
  width and in a narrow window, the pages and sheets look as they did.

## Key decisions

- **The header pads by the status bar's inset** (extends). In the phone query of `Header.module.css`, the header's top
  padding becomes `env(safe-area-inset-top) + var(--space-1)`, so its own background, `--color-surface` or Home's
  see-through one, fills the strip behind the status bar. `viewport-fit=cover` stays. On the Mac the inset is 0, and
  the rule sits inside the 40rem query anyway.
- **A strip behind the status bar on pages that scroll the window** (new). The phone's `Header` renders a fixed strip,
  `env(safe-area-inset-top)` tall, in `--color-surface` with the header's bottom line. It's drawn only once the header
  no longer covers the status bar, and never while Home's header is clear. You picked the header's color in Mockup.
- **The visible screen is measured once, for every page** (extends). `useViewportHeight(ref)` becomes one writer
  mounted at the app's root, which writes `--viewport-height` and a new `--viewport-top` (`visualViewport.offsetTop`)
  on `<html>`, on the visual viewport's `resize` and `scroll`. `CardFrame` and `ProjectChat` drop their own calls and
  read the inherited value. This is the root cause behind "only on a card page or in a chat".
- **A sheet's bottom edge is the visible screen's bottom edge** (diverges). Today a sheet sits on the layout
  viewport's bottom (`inset: auto 0 0 0`), which the keyboard covers on iOS. Now its top is
  `--viewport-top + --viewport-height` and it's pulled up by its own height, so the layout viewport's height, which
  WebKit reports unreliably while the keyboard is up, is never read. Every sheet gets it, not only the form sheets.
- **A form's buttons stay at the sheet's bottom, below its fields** (new). In New idea, Make it an idea and Make it
  phases, the phone's layout puts the fields in a box of their own that scrolls, with the `.actions` row below it as a
  sibling that doesn't shrink. Nothing overlaps, so nothing is measured. With room to spare the buttons sit right after
  the fields, as today. There's no footer slot on `Sheet`: the buttons stay inside their `<form>`, so Enter and submit
  work as before.
- **The focused field is scrolled back into view** (new). While a sheet is open, a change of the visible screen
  scrolls the focused field inside it into view. In ☰'s Add project, the path field and its open folder list are
  scrolled into view together, also when the list opens or changes.
- **The rules go into `docs/DESIGN-PRINCIPLES.md`, Phone** (extends). Its visible-height bullet now says the height is
  written once, on `<html>`, for every page, and a new bullet covers the status bar: the header's inset, the strip, and
  a sheet's top and bottom edges.

## Goals

- Nothing the hive draws on the phone sits under the status bar unless it's only the header's color.
- Every phone form with a text field stays usable with the keyboard up, from every page.
- One mechanism for the visible screen, which a new page or sheet can't forget to opt into.

## Non-goals

- The installed home-screen app. It gets the same rules, but isn't checked here: Try it opens the card's app in Safari.
- Landscape and the iPad.
- Redesigning any form's fields or their order.
- Phone layout issues that aren't about the status bar or the keyboard.

## Design

### The status bar

The header, the strip and a sheet's top gap all rest on `env(safe-area-inset-top)`, which nobody has read on your
iPhone in Safari. Some iOS 26 builds are reported to give 0 there while still drawing the page under the status bar.
At 0 the header and the sheets stay as they are today, nothing gets worse, and Try it's first check shows it. You
chose to accept that rather than measure first or guess a height.

The header is in the page's flow on every page, so padding it moves its controls below the status bar on every page
at once. On the card's lane view and in a project chat the window doesn't scroll, so the header stays at the top and
its color stays behind the status bar.

On a page that scrolls the window, the header scrolls away and the page's content would run under the status bar. The
strip covers that. `Header` renders it on the phone (`usePhone()`), as its own small component with a passive scroll
listener. It shows once the header's bottom edge is above the strip's bottom edge, which is the moment the header
stops covering the status bar. It sits above the page's content, takes no pointer events, and has no height on the Mac
or wherever the inset is 0.

**Hidden means not drawn,** not drawn see-through. Safari 26 tints its status bar from a full-width fixed element at
the top edge, so a see-through strip with a background could still be painted behind the clock. Drawn only while
shown, it hands Safari the header's color exactly when the header is gone. While Home's `Header` has `clear` set, the
strip never shows, so the comb runs up to the top edge as it does today.

### The visible screen

The writer replaces `useViewportHeight(ref)` in `components/phone.ts`, keeps its `style.setProperty` and cleanup, and
is mounted once in `main.tsx`. It writes both lengths on `document.documentElement`, so every page, every shell and
every sheet inherits them. A `<dialog>` in the top layer still inherits custom properties from its DOM ancestors. It
listens to the visual viewport's `scroll` as well as `resize`, since Safari pans the visual viewport (`offsetTop`) to
reveal a focused field. It runs on every width: only phone rules read the values, so the Mac is unchanged.

The card's lane view and the project chat keep their rule, `height: var(--viewport-height, 100dvh)`, now read from
`<html>`. The dock and the reply box keep working as they do today.

### Sheets

`components/ui/Sheet.module.css` changes how a sheet is placed and how tall it may be. The fallbacks keep today's
layout until the writer has run.

```css
.sheet {
  --top-gap: max(env(safe-area-inset-top) + var(--space-3), var(--space-6));
  inset: auto 0;
  top: calc(var(--viewport-top, 0px) + var(--viewport-height, 100dvh));
  translate: 0 -100%; /* its own height; the slide-up keeps animating transform */
  max-height: min(var(--sheet-max-height), calc(var(--viewport-height, 100dvh) - var(--top-gap)));
}
.sheet[data-full] {
  height: calc(var(--viewport-height, 100dvh) - var(--top-gap));
  max-height: none;
}
```

The top gap is today's `--space-6` wherever the inset is 0, so a narrow Mac window's sheets don't change. With the
keyboard down, the visible screen's bottom is the layout viewport's bottom, and a sheet sits where it does today. With the keyboard up, a full sheet ends on the keyboard and starts below the status bar, and a shorter one (☰,
Card, Lanes, Chats, Add rules for) shrinks to fit and scrolls inside. `88dvh` alone doesn't do that, since iOS doesn't
shrink `dvh` for the keyboard. While a text field in the sheet has focus, the sheet drops `env(safe-area-inset-bottom)`
from its bottom padding, since the keyboard covers the home bar. The dock already treats focus as "the keyboard is up"
in the same way.

### Pinned buttons

`NewIdea.tsx`, `IdeaDraftForm.tsx` and `PhaseListForm.tsx` each wrap everything above their `.actions` row in one box.
In each module's phone query the box scrolls (`flex: 0 1 auto; min-height: 0; overflow-y: auto`), and `.actions`
below it doesn't shrink (`flex: none`), still inside the form. The form fills the sheet's body (`flex: 1;
min-height: 0`, which the two chat forms already have), so the fields' box scrolls, not the body. Above 40rem the box
is `display: contents`, so the Mac's forms lay out as they do now.

Nothing overlaps, so a focused field and the line you type in stay clear of the buttons without measuring anything.
With room to spare the box is as tall as the fields, and the buttons sit right after them, as today. Make it phases
keeps "+ Add a phase" in its button row. New idea's error lines go in the fields' box, and its "Add & start is greyed
until then." note stays under the buttons, next to the button it explains.

### The focused field

`Sheet`, while open, listens to the visual viewport's `resize`. When the element that has focus is inside the sheet,
it scrolls that element into view with `block: "nearest"`, once the resize settles. That handles the order iOS uses
when the keyboard opens: focus first, then the visual viewport shrinks, then the sheet moves. A long Idea text keeps
the caret's line in view as it grows, through the text box's own scrolling inside the fields' box.

In ☰'s Add project, the path field has Add and Cancel beside it, so they come into view with it. Its folder list
opens under the field, positioned outside the form's box, so scrolling the field alone could leave the completions
behind the keyboard. `ProjectPathInput` handles that on the phone. While its field has focus and its list is open, it
scrolls the list into view and then the field, both with `block: "nearest"`. It does that when the list opens, when
its options change, and a frame after the visible screen changes size, so after `Sheet`'s own scroll. When both fit,
both show. When they don't, the field stays in view with the list's first rows under it.

## Open questions

- **Q:** If Safari pans the whole page when the card's or chat's reply box takes focus, the dock could end up a gap
  above the keyboard. Should the shells follow `--viewport-top` too? **Default:** no change. The dock already sits on
  the keyboard, and Try it's check of the reply box shows whether it still does.
- **Q:** The mockup drew a shadow over the pinned buttons while the fields scroll above them. Add it? **Default:** no.
  Knowing when the fields overflow their box would need a listener, just for a line.

## Alternatives considered

- **Lift the sheet by the keyboard's height** (`window.innerHeight − visualViewport.height`, the usual drawer
  approach). Rejected: it reads the layout viewport's height, which WebKit reports unreliably with the keyboard up and
  under iOS 26's floating bar.
- **Call `useViewportHeight` on Home, the Board, Ideas and every other page too.** Rejected: every new page would have
  to remember it. One writer at the root can't be forgotten.
- **Lock the document and scroll an inner container on every page**, so Safari's status bar keeps one color. Rejected:
  it reworks every page that scrolls the window, for what the strip does alone.
- **`theme-color` or `apple-mobile-web-app-status-bar-style`.** Rejected: Safari 26 doesn't tint from `theme-color`,
  and the status bar style reaches only the installed app.
- **The other look for the strip once a page has scrolled**, in the mockup. Rejected: you picked the header's color.
- **Measure the inset on the iPhone before sign-off,** through Safari's Web Inspector on the Mac. Dropped: too much
  work for what Try it shows anyway.
- **A fixed minimum top padding when the inset reads 0.** Rejected: a guessed height is wrong on every other phone, and
  the page can't tell for sure that it runs under the status bar.
- **For Add project, a bottom scroll margin on the path field sized to the folder list, or leaving the list to be
  reached by scrolling the sheet.** Rejected: you chose to scroll the field and its open list into view together.
- **Buttons floating over the fields (`position: sticky`), with the row's height measured as a scroll margin.**
  Rejected: you chose the fields' own scrolling box. A line you type in could still slip behind a floating row.
  Putting New idea's note inside the fields' box was rejected too.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5.** About a dozen small files on one thread: the writer, `Sheet`'s placement and its focus
  scroll, the forms' button rows and Add project's folder list depend on each other's geometry. The `(diverges)` placement has to be judged against iOS
  behavior nobody can run during the build, which is Opus work. No chunk is big enough to brief separately.
