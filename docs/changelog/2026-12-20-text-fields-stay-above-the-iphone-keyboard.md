# Text fields in the phone shells stay above the keyboard

On the phone, a text field that takes the cursor in the card's lane view or a project chat's log is scrolled into view
once the visible screen settles, below the card's stuck tabs, as a sheet's field is. Chat about this there puts the
cursor in the dock's reply box instead of opening a second box, where the dock has one.

## Detail
- Spec: `docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md`. Closes the gap
  `2026-12-08-phone-shells-follow-the-keyboard-slide` left open (Other fields in the scrolling middle): a question's
  own-words field or an Ideas Edit field near the bottom ended up under the tabs or behind the dock.
- Revisits `2026-11-29-chat-about-this`, which gave every question card a box of its own. On the phone that box now
  opens only where the dock has no reply box: Plan, Build, Check and Try it, a Spec box closed by its review, and a
  project chat while a draft is written. Home and every window wider than 40rem keep it.
- `useRevealFocusedField` reveals on focus (at once and after the settle), after a visual viewport resize while the
  field has focus, and a frame after each `input`. A visual viewport scroll counts only in the moment after a focus,
  so a drag on the header or the dock with the keyboard up never pulls the middle back to the field.
- `Sheet.tsx` keeps its own settle listener: moving it onto the new hook would add focus and input reveals to every
  sheet. Fields in a `<dialog>` inside the middle, such as the card's ☰ sheet, are left to it.
- The tabs' scroll padding is a calc on the tokens the stuck bar is built from, not a measured length:
  `--target-min` + 2 × `--space-3` + `--space-2`. The spec reckoned the stuck bar covers only `--target-min` +
  `--space-3`, but its sticky `top: calc(-1 * var(--space-3))` counts from inside `.main`'s `--space-3` padding, so
  it sticks flush with the scroller's top and covers its whole height; the narrow-window check found a field 2px
  under the tabs with the spec's sum.
- Checked only in jsdom and in a narrow desktop browser window resized while a field had focus. The real iPhone
  keyboard, the QuickType bar coming and going, and iOS's pan of the visual viewport to a field are left to Try it.
