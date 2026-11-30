# Card page: talk on the left, the lane's work on the right, its actions in one bar

Every card-page view but Done follows one rule, now written in `docs/DESIGN-PRINCIPLES.md` (Card page): the left is
where you talk, the right is what the lane is about. A lane bar at the top of the right column holds every lane action
on offer, and the same actions follow Send (Refine, Mockup, Spec) and Send back (Try it). Try it's feedback box moved
to the left and its app and test guide to the right; Ship's Landing chat moved to the left. Prompt lines such as
"Happy with the brief? …" are gone. Spec: `docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md`.

## Detail
- **Replaces `ReviewBar`, `GoodBar` and `MockupBar`** with `LaneBar`, and the lane-action buttons inside `IdeaPanel`,
  `TryItPanel` and `ShipPanel`. Revisits `2026-11-28-lane-actions`: each lane view calls `laneActionsFor` once and
  hands that list to the bar, the Send row and Chat's Stop and error line, so they can't disagree.
  `useLaneActionPress` is the one press; Start and Send back get their calls from the view, which holds the typed idea
  and feedback words.
- **Start** is now primary and greys with "The idea needs a title and a text." through a new `ideaFilled` extra in the
  shared rule. A missing extra reads as filled, so For you and the server are unchanged.
- **Spec's review buttons wait for written spec text,** not for `detail.spec`: a Spec card has its spec path from the
  start, so `detail.spec` is never null there and the plan's check would never have hidden them. Until the text exists,
  the bar and the Send row offer only Stop and Retry, and the bar isn't drawn without them.
- **Extends `2026-11-28-card-columns-scroll`:** the bar is `position: sticky` in a right column that scrolls, with a band
  of the page color under it so content never shows right under it. Spec's right column still doesn't scroll: the bar,
  the panel's title and head stay put while only the spec scrolls. Below 60rem the bar is in the flow.
- **Revisits `2026-11-27-card-lane-artifacts`** for Try it's look-back: "Your call" on the left (the chat, Accepted, and
  each Feedback and Amendment round's words), "Try it" on the right (the test guide, then each amendment's summary and
  sign-off through `AmendmentView words={false}`). Still nothing to press.
- **Ship's Landing chat is framed** now that it's alone in its column, like Plan's, Build's and Check's (the planner's
  call). "Queued · 2nd: it lands once …" and "Landing…" under the buttons are gone; the bar's reason line says
  "Queued to land on main." or "Landing…", and the top band keeps "Queued · 2nd".
- **Land on main's reasons are now visible** on the reason line; before, they were only a tooltip.
- **Try it's chat lines show** for the first time, in "Your call": the reading note and a failed pick's error line with
  Retry, Back to Build and Back to Spec. The spec keeper's text streams there as `spec-keeper`. While the keeper
  reads, the form shows only your words in the box's place: the old panel's own "reading your feedback…" status line
  was dropped, since the log's note already says it (the spec keeper's verdict after Check).
- **Retry can show three times** after a failed turn: on the error line, next to Send and in the bar. The brief asked
  for this.
- **A place disables all its own buttons** while its own call runs (bar, Send row, Try it's form); the other places stay
  live, each with its own error line.
- The Mockup lane's "The hive can't open this link …" hint is about the mockup, so it moved into `MockupPanel`.
- Checked in Chromium through Playwright on a scratch database at 1440×900, each lane seeded:
  - Refine: both Goods in the bar above the brief and after Send; with an injected `turn.started`, both places show
    Stop and greyed Goods with "Wait for the product owner to finish".
  - Spec: review state and the three buttons in the bar outside the Spec panel and after Send; the bar and the panel
    title stay put while a 15,000px spec scrolls 4,000px; an unwritten spec shows only Retry.
  - Try it: chat lines, box, Send back and Accept on the left; bar, app link, test guide, Check, Build and Plan on the
    right; typing turns Send back on in both places; a failed pick shows its error line, the stored words with Edit,
    and Accept's reason.
  - Ship: Landing chat left; Land on main and Back to Try it, then "Land on main will:" right; a queued card's bar says
    "Queued to land on main."; the Try it look-back has no bar and no buttons.
  - Ideas: Start in the bar, greyed with its reason for an empty title; Start saved the edited title before the move
    (the move itself was stubbed). Mockup, Plan, Build and Check draw the bar first; Build waiting on a question draws
    none; the bar sticks while Build's checklist scrolls. At 900 wide the columns stack and the bar scrolls away.
- Not checked: a real session's turn (Stop pressed, a busy button greyed in flight), a real landing, Safari, and the
  bar with a long Spec state line wrapping beside four buttons on a narrow right column.
