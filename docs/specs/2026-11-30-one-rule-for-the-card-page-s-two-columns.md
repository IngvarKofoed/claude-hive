# One rule for the card page's two columns

The card page puts things on different sides from lane to lane. In Mockup the mockup you check is on the right, but in
Try it the app and the test guide are on the left. Lane actions are scattered too: Good sits after Send, Spec's
Review and Sign off sit inside the Spec panel, and Ship's Land on main sits above its chat. This change writes one
rule into `docs/DESIGN-PRINCIPLES.md` and makes every card-page view but Done follow it. **Left is where you talk**:
the lane's chat, or in Try it your feedback box. **Right is what the lane is about**: the idea, brief, mockup, spec,
plan, checklist, app and test guide, or what Land on main will do. Every lane action on offer shows in a **lane bar**
at the top of the right column. Where the left has a Send, the same actions also show next to it.

## Outcome

**What you get:**

- The same layout in every lane: the chat on the left and the thing you check on the right. Try it changes most. Your
  feedback box moves to the left, and the app and the test guide move to the right.
- A lane bar at the top of the right column in every lane. It shows every lane action on offer and stays in view
  while the column scrolls. In Refine, Mockup, Spec and Try it, the same actions also show next to Send or Send back.
- No more prompt lines like "Happy with the brief? …". A greyed button's reason still shows, in the bar and under the
  Send row.
- A "Card page" section in `docs/DESIGN-PRINCIPLES.md` that states the rule, with each lane as an example.

**How to verify:**

- Open a Refine card. Good · on to Mockup and Good · skip to Spec show at the top of the right column, above the
  brief, and again after Send. Send a message. While the turn runs, both places show Stop and grey out Good, with
  "Wait for the product owner to finish".
- Open a Spec card. The review state, Review, Review & sign off and Sign off sit in the bar above the Spec panel, no
  longer inside it, and also follow Send. Scroll a long spec: the bar and the panel's title stay put.
- Open a Try it card. The left column has Try it's notes, the feedback box, Send back and Accept. The right column has
  the bar, the app with its link, the test guide, then Check, Build and Plan. Type in the box, and Send back turns on
  in both places.
- Open a Ship card. The Landing chat is on the left. The right column has Land on main and Back to Try it in the bar,
  then "Land on main will:". From Ship, look back at Try it: your feedback is on the left, the test guide and the
  amendments are on the right, and there is no bar and nothing to press.

## Key decisions

- **One lane bar for every lane** (extends `ReviewBar`). A new `components/LaneBar.tsx` copies ReviewBar's look: a
  muted box, compact buttons, and a reason line on its own row. It renders every action `laneActionsFor` offers. It
  replaces `ReviewBar`, `GoodBar` and `MockupBar`, and the lane-action buttons inside `IdeaPanel`, `TryItPanel` and
  `ShipPanel`. Spec's review state (`REVIEW_TEXT` and its sign-off notes) moves into it. No other lane gets a state
  sentence.
- **One action list per view, shown in two places** (extends `components/laneActions.ts`). Each lane view calls
  `laneActionsFor` once, with its extras, and gives the same list to the bar and the Send row, so the two can't
  disagree. A shared `useLaneActionPress` runs an action's call, reloads the card and reports through
  `useLaneActionDone`, as each bar does today. Start and Send back need what you typed, so the lane view passes in
  their calls. Start's greying comes from one new extra, `ideaFilled`, read by the shared `start` rule (see Ideas).
- **The lane view owns the input that actions read** (diverges). Today each panel keeps its own state. Now Try it's
  feedback words, Ship's read of what landing will do, and Ideas' unsaved title and text live one level up. The bar's
  Send back, Land on main and Start can then act on them.
- **Try it splits across the two columns** (extends `Chat`). The left is a framed `Chat` panel, "Your call". It shows
  Try it's own chat lines, which today never show, and a new `footer` prop puts the feedback form where the reply box
  would be. The right is a slimmer `TryItPanel` with only the app and the test guide.
- **Reasons stay, prompts go** (diverges from `GoodBar` and `MockupBar`). One `greyedReason(actions)` rule picks the
  line under the bar and under the Send row (see Design). The Mockup lane's "The hive can't open this link …" hint is
  about the mockup, not about an action, so it moves into `MockupPanel`.
- **The bar sticks, and Spec keeps its own scroll** (extends `2026-11-28-card-columns-scroll`). In a column that
  scrolls, the bar is `position: sticky` at the top. Spec's right column still scrolls only the spec: the bar, the
  panel's title, the Keep it after all line and the amendment band stay put, as Sign off does today.
- **Try it's look-back follows the rule** (diverges from `2026-11-27-card-lane-artifacts`). Your words move to the
  left. The test guide and what each amendment changed go on the right. A look-back has no bar, because nothing in it
  can be pressed.

## Goals

- One written rule for which side holds what, so later card-page work has something to follow.
- The lane actions in the same place on every lane, and next to Send wherever you type.

## Non-goals

- Rearranging Done. The landed commit stays on the left.
- Changing the even split, the narrow-window stacking, or the look of panels.
- Changing which lane actions a lane offers. In `packages/shared/src/laneActions.ts`, only Start changes: one new
  input, one reason, and the primary style (see Ideas). Nothing on the server changes.
- For you, Sessions, Tokens and other pages.

## Design

### The rule, lane by lane

This is the table that goes into the new section of `docs/DESIGN-PRINCIPLES.md`, together with the bullets under
"Where lane actions show":

| Lane | Left: where you talk | Right: what the lane is about, under the lane bar |
| --- | --- | --- |
| Ideas | The project chat the idea came from, if any | The idea, with Save |
| Refine | Product owner | The brief |
| Mockup | Designer | The mockup, then the brief |
| Spec | Spec writer | The spec |
| Plan | Planner | The plan |
| Build | Developer | What sent it back, Check's bugs, the checklist |
| Check | Reviewer | The Check round, the build |
| Try it | Your call: Try it's notes and your feedback box | Try it: the app and the test guide; then Check, Build, Plan |
| Ship | Landing | Ship: what Land on main will do; then Check, Build, Plan |
| Done | The exception: the landed commit | The spec, Check, Build, Plan |

Refine through Check already match the table, so they only gain the bar. The only change in Ideas is that Start
moves from the Idea panel into the bar. Try it and Ship are rearranged.

### Where lane actions show

- **The lane bar,** at the top of the right column, shows every action on offer in `LANE_ACTIONS` order, Stop
  included. It's drawn while it has anything to show, and otherwise not: Build waiting on a question, for example,
  has nothing to press. Spec has its own rule, below.
- **Next to Send** (Refine, Mockup, Spec): the row reads Send, then Stop while a turn runs, then the lane's other
  actions at the row's end, where Good sits today. That's `Chat`'s existing `sendRowEnd`, now filled by a shared
  `LaneActionButtons` and not by `GoodBar` or `MockupBar`. In Spec it adds Review, Review & sign off, Sign off and,
  after a failed turn, Retry, once there's a spec (see Spec).
- **Next to Send back** (Try it): Send back, then Accept and any of Retry, Back to Build and Back to Spec.
- **Under a chat with no reply box** (Plan, Build, Check, Ship): Stop stays where `Chat` puts it today, next to the
  turn it stops.
- **The error line** keeps its own buttons, unchanged. After a failed turn, Retry can show three times: on the error
  line, next to Send and in the bar. The brief asks for this.
- **Not lane actions,** so they stay where they are: Save in the Idea panel, Keep it after all in the Spec panel's
  head, the app's own Start, Stop, Restart and Prepare it in the Try it panel, and Edit beside your stored Send back
  words.

Each place keeps its own error line for a refused press, and its buttons are disabled while its own call is still
running, as `TryItPanel`'s are today. The bar's buttons are compact, as ReviewBar's are. Next to Send they are full
size, as Good's are today. Primary actions keep the primary style in both places.

### The reason line

`greyedReason(actions)` in `components/laneActions.ts` gives one line, shown under the bar's buttons and under the
Send row:

- **While the primary action is enabled,** the line is empty.
- **While the primary action is greyed,** the line is its reason. If it's greyed only because the box is empty, which
  gives no reason, the line is the first other greyed action's reason instead.
- **When no primary action is on offer,** the line is the first greyed action's reason.

That matches what the bars show today: Good's wait, Keep's "needs a mockup", Sign off's review reasons, and Try it's
keeper wait and "Send your feedback, or edit it away first." It adds Land on main's reasons, which today show only as
a tooltip. Spec's `replyHint` under the reply box stays as it is.

### Spec

The right column is a column that doesn't scroll: the `LaneBar`, then the Spec panel. The panel keeps `.specPanel`'s
fixed head (Keep it after all, the amendment band) and scrolling body. The bar's state line is ReviewBar's, unchanged.
`ReviewBar.tsx` is deleted, and its tests move to `LaneBar`.

Review, Review & sign off and Sign off are always on offer in Spec, but they mean nothing before the spec is written.
So the bar and the Send row share one rule:

- **Before the spec writer has written the spec** (the spec has no text yet), neither place draws the review state
  line or the three review buttons. Only Stop and Retry show, when they're on offer, and the bar isn't drawn when
  neither is. A Spec card has its spec's path from the moment it enters Spec, so "no text yet" is the test, not "no
  spec". This differs from ReviewBar, which showed "No review yet" and the greyed review buttons while the spec was
  being written.
- **Once the spec has text,** both places show everything on offer, and the bar shows the review state.

### Ideas

`IdeaPanel` loses Start and keeps Save. The Ideas view holds the title and text, and passes Start's call to the bar.
Start does what it does today: it saves a changed title and text first, then moves the card.

Start's state comes from the shared definition, so the list stays the one `laneActionsFor` returns:

- **A new extra, `ideaFilled`,** goes beside `hasFeedback` in `LaneActionInput` and `LaneActionExtras`. The Ideas
  view sets it from its fields.
- **The `start` rule** greys Start while `ideaFilled` is false, with the reason "The idea needs a title and a text."
  The reason line then shows it. A missing extra reads as filled, so `Hive.forYou()` and the server see no change.
- **`start` joins `PRIMARY`,** so it keeps the primary look `IdeaPanel` gives it today. Only the card page draws Start
  from the list, so nothing else changes look.
- **While Start's own call runs,** the shared press disables it, as it does any button with a call in flight.

### Try it

`TryItPanel` splits in two. The Try it view holds the feedback words and gives them to both halves.

- **Left, "Your call":** a framed `Chat` for the Try it lane. The log shows Try it's chat lines ("The spec keeper is
  reading your feedback.", a failed pick's error line with its buttons). The new `footer` prop puts the feedback form
  where the reply box would be. The form holds your stored Send back words with Edit when a pick failed, the box, or,
  while the keeper reads, your words in its place. Then come Send back and the other actions, the reason line, and
  "Your earlier feedback".
- **Right:** the bar, then the Try it panel with the app and the test guide, then Check, Build and Plan as today.

### Ship

A `useShipPlan(detail)` hook takes over `ShipPanel`'s fetch of `GET /api/cards/:id/ship`, with the same refetch
triggers. Its plan feeds both `laneActionsFor(detail, { shipPlan })` and the panel. The left column is the Landing
chat, with Stop under it. The right column is the bar, then the Ship panel, which now holds only `ShipPlanView` and
any error from reading the plan, then Check, Build and Plan. The queued line "Queued · 2nd: it lands once …" is
dropped. The bar's reason says "Queued to land on main.", and the top band keeps "Queued · 2nd".

When reading the plan fails, the plan stays unread: Land on main stays greyed, and the bar's reason line keeps the
shared reason "Reading what landing will do…", while the Ship panel shows the read's error and nothing else. The read
runs again on the same triggers. The shared rule isn't given a separate reason for a failed read: it's rare, the
error shows right under the bar, and Start stays the only change to the shared definition.

### Look-back

`PastLaneView` already follows the rule in every lane except Try it. Try it's look-back becomes:

- **Left, "Your call":** the lane's past chat, then your feedback rounds as `Rounds` (each Feedback n's words, and an
  amendment's words), and "Accepted".
- **Right, "Try it":** the test guide from the spec's Outcome, then for each amendment what it changed and how it
  signed off. That's `AmendmentView` without the words, through a new `words={false}`.

### Layout and docs

`Card.module.css`: the right column becomes a stack with the bar first. `.lane-bar` sticks with `top: 0` and the page
background behind it. Below 60rem the columns stack as today and the bar doesn't stick. `PAST_CHAT_TITLE.tryit`
becomes "Your call".

`docs/DESIGN-PRINCIPLES.md` gets a "Card page" section: the two-column rule, the table above, the "Where lane actions
show" bullets in short form, and "the bar holds buttons, Spec's review state and the reason, never a prompt". The
Card bullet in `docs/CONCEPT.md`'s "The Page" gains one clause: every lane action on offer sits at the top of the
right column, and next to Send.

## Open questions

- **Q:** Should the bar have a state sentence in every lane, as the mockup did ("The planner is writing the plan.",
  "Round 2 still found a bug.")? **Default:** no. Only Spec keeps its review state. The other sentences repeat the
  chat's own lines and the badge, add about 15 strings to keep true, and your one comment on the mockup was to cut
  text from the bar.
- **Q:** In Try it's look-back, should your feedback show as chat bubbles in the log, as the mockup guessed?
  **Default:** no. Your words aren't chat lines on the card, so they show as rounds under the log.

## Alternatives considered

- **Lane actions only at the top of the right column.** Rejected in Refine: you wanted them next to Send as well,
  where your hands already are.
- **Leaving Spec's bar inside the Spec panel.** Rejected: it's the one lane whose actions would sit somewhere else,
  which is what this card removes.
- **Hiding the error line's buttons when the bar shows them.** Rejected: the brief keeps them, and the server only
  acts on that line's actions while it's the lane's last line.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds every code change on one thread: `LaneBar`,
  `LaneActionButtons`, `useLaneActionPress`, `greyedReason`, `Chat`'s `footer`, the Try it split, `useShipPlan`, and
  `Card.tsx` and its CSS. The lead also writes the two doc edits and checks every lane in the browser. Once those
  components settle, a subagent ports the deleted bars' tests (`GoodBar`, `MockupBar`, `ReviewBar`) and rewrites
  `TryItPanel`, `ShipPanel`, `IdeaPanel` and `Card` tests against the Outcome bullets.
- **Opus 5.5 lead, Sonnet 5.5 for the tests.** The lead interprets the rule lane by lane. The test port has a settled
  input and its own files.

## Amendments

- 2026-11-30: Spec's review buttons and state wait for the spec's text, not for a spec, and the claim that this matches ReviewBar is gone. A Spec card always has its spec's path, so "no spec" never happens, and ReviewBar did draw "No review yet" while the spec was written.
- 2026-11-30: Ship says what a failed read of the plan shows: the bar keeps "Reading what landing will do…" and the panel shows the error. The spec was silent, and a separate reason would mean a second change to the shared rules for a rare case.
