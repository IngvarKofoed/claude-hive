# Text fields in a question stay above the iPhone keyboard

On the phone, a card's lane view and a project chat are fixed on the visible screen and their middle scrolls on its
own (`docs/specs/2026-12-08-reply-box-stays-on-the-ios-keyboard.md`). Nothing scrolls that middle back to a field that
takes the cursor there, so a question's "Or answer in your own words" field, or Chat about this's box, ends up hidden
under the stuck tabs bar or behind the dock once the keyboard opens. That spec named the gap and left it open. This card
closes it the way the sheets already do: once the visible screen settles, the focused field in the middle is scrolled
into view. It also stops Chat about this opening a second box on the phone where the dock already has a reply box that
does the same job. There, it puts the cursor in the dock's box.

## Outcome

**What you get:**

- On the phone, a text field in a card's or a project chat's scrolling middle comes into view between the header (or
  the card's tabs) and the dock once the keyboard has opened. This covers a question's own-words field and the Ideas
  lane's Edit fields, whether the keyboard was closed or already open when the field took the cursor, and the field
  stays in view as you type in it.
- On the phone, Chat about this on a card in Refine, Mockup or Spec, or in a project chat, opens no box of its own. It
  puts the cursor in the dock's reply box ("Talk it over: the question stays unanswered"), and the question card stays
  as it is: one box, one Send.
- The dock's reply box, the sheets, Home, the other pages and every window wider than 40rem behave as they do now.

**How to verify:**

- On the iPhone, open a card in Refine with a question waiting. Scroll the chat so the question's "Or answer in your
  own words" field sits near the bottom, just above the dock, and tap it. Once the keyboard is up, the field sits in
  view above the dock. Scroll it up under the tabs, then tap it again with the keyboard still open: it comes back into
  view below the tabs. Do the same in a project chat with a question waiting.
- In a 390×844 browser window, open the same card, scroll so the own-words field sits just above the dock, focus it,
  then resize the window to 390×450. A moment later the field is fully visible between the tabs and the dock. At
  1400 wide nothing scrolls.
- In a 390-wide window, press Chat about this on that question. No box opens in the question card, the cursor is in
  the dock's reply box, and its placeholder reads "Talk it over: the question stays unanswered". Type and Send: the
  question closes unanswered with the "Not answered, to talk it over:" note, as it does today. Do the same in a
  project chat.
- At 1400 wide, and in a question entry on Home at any width, Chat about this still opens its own box in the question
  card.

## Key decisions

- **One reveal hook for the shells' middle** (extends). `useRevealFocusedField(middle)` in `components/phone.ts`,
  beside `useRevealAboveKeyboard`, does for the shells what `components/ui/Sheet.tsx` does for a sheet: it waits for
  the visible screen to settle (`VISIBLE_SCREEN_SETTLE_MS`), then calls `scrollIntoView({ block: "nearest" })` on the
  focused field. `CardFrame` calls it with its phone scroller on the lane page, and `ChatLog` calls it with its own
  scroll box when it `fill`s (the phone's project chat). Fields in the dock and in sheets are outside both, and are
  left as they are.
- **What reveals a field** (new). A field reveals when it takes focus, both at once and again once the visible screen
  settles. It also reveals after a visual viewport `resize` while it has focus (the keyboard, its QuickType bar), once
  that settles, and a frame after each `input` from it. A visual viewport `scroll` on its own reveals nothing, outside the moment
  after a focus. So dragging the header or dock with the keyboard up never pulls the middle back to the field, the
  pull `2026-12-08` left to iOS in Settings.
- **The stuck tabs bar as scroll padding** (new). In the 40rem block, the lane page's `.main` in
  `CardFrame.module.css` gets a `scroll-padding-top` as tall as the stuck tabs bar, built from the same tokens the bar
  is built from (`--target-min`, `--space-3`). Both this card's reveal and the browser's own scroll on focus then stop
  below the tabs, not under them. It's a calc on tokens, not a measured length: the bar's height is itself those
  tokens.
- **The sheets keep their own code** (reuses). `Sheet.tsx` keeps its own settle listener. Moving it onto the new hook
  would add focus and input reveals to every sheet, and the brief keeps the sheets as they are.
- **Chat about this on the phone focuses the dock's box** (diverges). `2026-11-29-chat-about-this` gave every question
  card a box of its own. On the phone, where the dock has an open reply box, a new optional prop,
  `talkInReplyBox?: () => void`, makes the button call it instead. `Chat` and `ProjectChatPane` pass it through
  `ChatLog` to `PendingCard`. It focuses their reply box synchronously inside the click, since iOS raises the keyboard
  only for a focus made during the tap, with the caret at the end of whatever the box already holds.
- **Only where the dock has an open reply box** (new). A card in Refine, Mockup or Spec whose reply box isn't closed,
  and a project chat while no draft is being written. Plan, Build and Check have no reply box in the dock (it holds
  the lane bar), and the server refuses a message there ("Nobody to chat with in this lane."). Try it's dock holds the
  feedback form. Those keep the question card's own box, which the reveal hook now keeps in view. Home and every
  window wider than 40rem pass no `talkInReplyBox`, so they are unchanged.
- **No server change** (reuses). A message from the reply box while a question waits already talks it over:
  `Hive.sendMessage` and `ProjectChats`' send path close the question unanswered, with the same note and the same talk
  wording, and chatting still doesn't take an amendment over.

## Goals

- Keep a text field that takes the cursor in a shell's scrolling middle visible above the keyboard, as the sheets keep
  theirs.
- One box and one Send for talking a question over on the phone, where the dock already has one.
- Change nothing in the dock, the sheets, Home, the other pages or above 40rem.

## Non-goals

- Chat about this on the Mac, in wider windows and in Home's entries: it keeps its own box in the question card.
- Home's question entries on the phone, which scroll the whole page. A card of its own if their fields hide.
- Stopping the keyboard's slide (a page lock), or `overscroll-behavior` on the chat.
- The bottom sheets, which already reveal their focused field.
- Keeping the question's own text in view while you talk it over in the dock. The chat follows its bottom as it does
  now, and you can scroll it while you type.
- Landscape and the iPad.

## Design

### Revealing the focused field

`useRevealFocusedField(middle: HTMLElement | null)` does nothing while `middle` is null. Otherwise it listens on
`middle` and on `window.visualViewport`, and acts only on a **text field inside `middle`**: a `textarea`, or an `input`
you type in. `TextField` draws `type="text"`, and checkboxes and radios are left alone. The reveal is always
`field.scrollIntoView({ block: "nearest" })`, so it scrolls every scrolling box around the field (the card's `.main`,
or the project chat's `.log`) just far enough, and does nothing while the field is already in view. Neither shell lets
the window scroll, so nothing else moves.

- **`focusin`:** reveal now. Then reveal once more when the visible screen settles: `VISIBLE_SCREEN_SETTLE_MS` after
  the last visual viewport `resize` or `scroll` that follows the focus, or after the focus itself when none comes. This
  covers both a closed keyboard that slides up, and an open keyboard where iOS only pans to the new field.
- **Visual viewport `resize` while a field in the middle has focus:** reveal once it settles, as `Sheet` does. That's
  the keyboard opening, the QuickType bar coming and going, and the shell shrinking with it.
- **`input` from the focused field:** reveal a frame later (`requestAnimationFrame`), as `useRevealAboveKeyboard`
  defers its reveal, so it measures the layout after React has drawn what that keystroke changed. While you type in a
  field that's in view, this is a no-op. It brings the field back when the keystroke moved it, such as a hint line it
  makes appear above the field, or when a box you stretched has pushed it out. The image tray appears on a paste or a
  finished upload, which fires no `input`, so it doesn't reveal the field: the next keystroke does.
- **A `scroll` outside the focus window** reveals nothing. That's you dragging the header or the dock, or the chat
  passing its end-of-scroll on to the page.

`useRevealAboveKeyboard` (an open @ or `/` list below a box, with `reveal`) runs a frame after the settle, so an open
list still has the last word over where it and its field land, as it does in a sheet today.

**The card's lane view.** `CardFrame` already holds its phone scroller (`.main`, the `scroller` in
`CardDockProvider`). It calls the hook with that scroller when `phone && page === "lane"`, and with null otherwise. That
middle holds the band, the stuck tabs and both panes, so the question card on the chat tab and the Ideas lane's Edit
fields on the lane tab are both covered. `useFollowChat`'s observer still keeps the chat at its newest line when you were
there. The reveal runs after it, at settle, and moves nothing when the field is already in view.

**The tabs bar.** It is sticky at `top: calc(-1 * var(--space-3))`, with `--space-3` padding around tabs that are
`--target-min` tall. Its sticky `top` counts from inside `.main`'s own `--space-3` top padding, so stuck it sits flush
with the scroller's top and covers the bar's whole height: `--target-min` + 2 × `--space-3`. The lane page's `.main`
gets that, plus a small gap (`--space-2`), as `scroll-padding-top` in the 40rem block. A card with no tabs (a typed idea) gets the
same gap at the top of a revealed field, which is harmless.

**A project chat.** On the phone its middle is `ChatLog`'s `.log`, which scrolls on its own when the log `fill`s.
`ChatLog` calls the hook with that box when `fill` is set, which `ProjectChatPane` sets only on the phone, and with
null otherwise. Nothing inside the log sticks, so it needs no scroll padding. `ChatLog`'s own resize observer keeps
following the bottom as now, and a reveal that moves the log off its bottom stops the following, the same as your own
scroll does.

**A field taller than the room left** is revealed by its top, as `nearest` does. None is on the phone today: with the
keyboard up, the Ideas lane's 8-row text box still fits under the tabs. A longer box is left to WebKit's own caret
reveal.

### Chat about this on the phone

`PendingCard` takes `talkInReplyBox?: () => void`, and `ChatLog` passes it through beside `commands`. In
`QuestionCard`, when it's set, the Chat about this button calls it and leaves `chatting` false. Nothing else in the
question card changes: options, own-words fields, Send and Chat about this stay, and the question stays unanswered
until you send.

- **`Chat`** passes it when `docked`, the reply box is drawn (not `readOnly`, no `footer`) and not `closed`. Its
  function focuses `replyRef` and puts the caret at the end of the text the box holds. The dock folds to the box and
  Send, as it does when you tap the box.
- **`ProjectChatPane`** passes it when `phone` and not `drafting`, with the same function on its own `replyRef`.
- **`ForYouEntry`** (Home) and every non-phone caller pass nothing.

What you type then goes through the reply box's own send. The server already treats it as Chat about this while a
question waits. The box's `/` list is the dock's own, the Send row's actions and the folder's Claude Code commands,
where the card's box listed the lane's actions but Stop. In the three talk lanes these come to the same entries.

### Docs

- `docs/DESIGN-PRINCIPLES.md`, Phone: a bullet saying a text field in the card's lane view or a project chat is scrolled
  into view once the visible screen settles, as a sheet's is (`useRevealFocusedField`), clear of the stuck tabs. A
  second bullet saying that on the phone, Chat about this puts the cursor in the dock's reply box where the dock has
  one, and opens the question card's own box elsewhere.
- `docs/architecture/frontend.md`, the `files` paragraph that names Chat about this in a chat's history: it now says
  that on the phone this box opens only where the dock has no reply box.
- `docs/CONCEPT.md`, Where You Come In, "Any session's question": one clause saying that on the phone, Chat about this
  puts the cursor in the reply box when there is one.
- A changelog entry that revisits `2026-12-08-phone-shells-follow-the-keyboard-slide` (whose Other fields in the
  scrolling middle it closes) and `2026-11-29-chat-about-this` (the box of its own, now not on the phone where the dock
  has one). It says what was checked only in a narrow browser window, and what only on the iPhone in Try it.

## Open questions

- **Q:** In Plan, Build and Check on the phone, should Chat about this keep the question card's own box? **Default:**
  yes. Their dock has no reply box, and the server refuses a message in those lanes, so the card's own box is the only
  place to talk. The reveal hook now keeps that box in view.
- **Q:** When Chat about this moves the cursor to the dock, should the middle also scroll the whole question card into
  view? **Default:** no. The chat follows its bottom as it does now, which keeps the card's buttons and fields in view,
  and you can scroll up to the question's text while you type.

## Alternatives considered

- **Move `Sheet` onto the new hook.** One code path, but it would add focus and input reveals to every sheet, which the
  brief keeps as they are. Left for a later card.
- **Reveal on every visual viewport `scroll` too.** Simpler, but a drag on the header or the dock with the keyboard up
  would then pull the middle back to the field each time.
- **Measure the tabs bar** and set its height as a custom property, as `--card-band-height` is. Not needed: the bar's
  height is built from tokens, so a calc on the same tokens tracks it.
- **Find the dock's box by id** (`#reply`, `#chat-reply`) from `PendingCard`. Rejected for a callback from the
  component that owns the box, which also decides when the box is open.
- **Keep Chat about this's own box on the phone and only reveal it.** Rejected in Refine. It's two boxes and two Sends
  for one job.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Opus 5.5** (the hive's developer). One hook and its two callers, one CSS line, one prop threaded
  through `ChatLog` to `PendingCard`, and the doc lines. Both halves meet in `ChatLog`, and each is a few dozen lines,
  so a subagent would spend more on the brief than on the work. The real keyboard is checked only on the iPhone in Try
  it. In the build, the check is a narrow window resized while a field has focus.

## Amendments

- 2026-12-20: Design, The tabs bar, now says the stuck bar covers `--target-min` + 2 × `--space-3`, not `--target-min` + `--space-3`, and names the gap as `--space-2`. The bar's sticky top counts from inside the scroller's padding, so the build measured a field revealed with the old sum landing 2px under the tabs.
