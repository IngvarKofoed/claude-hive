# Talk lanes say ready or waiting

When a product owner, designer or spec writer ends a turn, the hive can't tell why. "The brief is ready" and "I'm
waiting for your reply" both end the same way: no turn running, no question open, and a card that reads "your turn"
on Home with Good enabled. The difference lives only in the session's last chat message. That's most confusing after
Chat about this: the questions close unanswered, the session replies and waits, and Home still offers Good as if
nothing were open. The fix is one small hive tool the three talk roles call as each turn ends, saying either `ready`
or `waiting` with what they wait for. Plain code stores it, shows it on Home and the card page, and asks before you
move a card on while its session says it's waiting. The session judges; only you move the card, as today.

## Outcome

**What you get:**

- When a Refine, Mockup or Spec turn ends, Home and the card page say either that the brief, mockup or spec is
  ready, or what the session is waiting for from you.
- Pressing Good, Keep or Don't keep, or Review, Review & sign off or Sign off while the session says it's waiting
  asks you first, naming what it's waiting for. Pressing it on a ready card moves on at once, as today.
- A ready brief, mockup or spec notifies under Settings' "Ready for you" switch. A waiting one stays under "Your
  turn in a chat".
- In Spec, a writer that ends its turn `waiting` stops the card signing off by itself, after Review & sign off or
  for an amendment. The card stays in Spec with a note that Sign off is yours.
- A turn that ends without saying either keeps today's line and no confirmation.

**How to verify:**

- On a Refine card, answer the product owner's questions until it says the brief is ready. Home reads "Brief ready.
  Say Good, or reply to the product owner." Good moves the card to Mockup without asking.
- On a Refine card with a question waiting, press Chat about this and write "What does the second option mean?".
  After the reply, Home and the card's lane bar read "Waiting for your reply: …" with the session's words. Pressing
  Good opens a confirmation that names them, and Cancel leaves the card in Refine.
- Do the same in Mockup (Keep asks first) and in Spec (Review asks first).
- Restart the hive while a card shows "Waiting for your reply". It still shows it afterwards.

## Key decisions

- **One hive tool for the three talk roles** (new). `set_status` joins `write_brief` and `set_mockup` in
  `packages/backend/src/sessions/hiveTools.ts`, offered to `product-owner`, `designer` and `spec-writer` through
  `ROLE_TURNS`. It's the same signal in every lane, so Home and the card page read one field and not three
  lane-specific ones.
- **The session judges, and plain code only shows it** (reuses). This matches ARCHITECTURE's split ("plain code
  decides where things go, and Claude sessions do the work and the judging") and CONCEPT's "the agent may say it
  thinks the card is ready, but only you move it on". A `ready` never moves a card. A `waiting` never stops you
  moving one, though it does stop the hive moving one by itself (see the last decision below).
- **Stored on the card, and cleared whenever it could go stale** (new). `Card.turnStatus` is written by the tool and
  cleared when the role's next turn starts, when a question opens on the card, and when the card changes lane. So
  whatever Home shows comes from the turn that just ended, never from an earlier one.
- **A ready card is a new For you kind, `ready`** (extends). In `whatItWants` (`packages/backend/src/board/forYou.ts`),
  a `ready` status gives the new kind `ready`, which `NOTIFY_KIND_OF` files under the "Ready for you" switch, beside
  a spec to sign off or an app to try. A ready brief isn't your turn to reply, so "Your turn in a chat" would be the
  wrong switch for it. A `waiting` status, or none, stays `your-turn` with the status's words. The notification text
  follows Home's line as it already does. The `waitingFor` words are
  the session's own, which bends forYou.ts's "the hive's own sentence" rule the way `questionLine` already does: a
  structured tool field, never a reading of chat prose.
- **The confirmation is decided in `laneActions`, shared by both pages** (extends). `LaneActionState` gains a
  `confirm` line. `useLaneActionPress` on the card page and `ForYouEntry`'s own `press` on Home both open a confirm
  row when it's set, in the shape of `LandConfirm` and `DeleteCard`. The server's guards stay as they are: a confirmation is the page asking, not a rule.
- **No call means today's behaviour** (reuses). A session that ends its turn without `set_status` leaves the field
  empty. Home shows today's line and nothing asks. There is no nudge, retry or error, because a missing status
  should never make a card worse than it is now.
- **A `waiting` ends the hive's own sign-off** (extends). When a spec writer turn ends `waiting`, plain code ends a
  Review & sign off request, as an opened question does today, and takes over an open amendment, as writing in its
  chat does today. So the card never leaves Spec by itself while its writer says it's waiting on you.

## Goals

- Show you, without opening the chat, whether a talk lane's session thinks its work is ready or is waiting on you.
- Stop you moving a card on by accident while its session is still waiting for your reply.
- Work the same whether you answered the questions, chatted about them, or wrote in the chat.

## Non-goals

- Moving a card on by itself when its session says `ready`.
- Blocking Good or Review in code while a session says `waiting`.
- Project chats. They have no lane to move on to.
- Plan, Build, Check and the other hands-off lanes, which already route on reports.
- The spec keeper's turns, which run in the spec writer's session with their own report.
- Reading readiness from the brief's open points or the spec's Open questions section (see Alternatives considered).

## Design

### The tool

`set_status` takes `{ status: "ready" | "waiting", waitingFor?: string }`. Its description tells the session to
call it last in every turn: `ready` when it thinks the person can move the card on, and `waiting` with what it needs
from them, in a few words, when it wants their reply first. Each call replaces the one before. Like `write_brief`,
it answers in text and never throws:

- `waiting` without `waitingFor` is refused in text: "Say what you're waiting for."
- `waitingFor` is cut to one line of at most 120 characters. It's dropped for `ready`.
- A call during a spec keeper turn (`Card.judging` set) is ignored and answered "Not recorded during a keeper turn."

`hiveToolsFor` and `hiveToolList` / `hiveToolNames` in `sdkRunner.ts` gain it as they did `set_mockup`. Tools are
given per turn, so a session already running gets the tool on its next turn. It doesn't get the role file's new
sentence, though, because a session keeps its first turn's system prompt. The tool's description carries the
instruction on its own, so an older session can still use it, and one that doesn't falls back to today's line.

### The role files

`roles/product-owner.md`, `roles/designer.md` and `roles/spec-writer.md` each replace their "when you think it's
ready, say so" line with one that says to end every turn with `set_status`. The product owner and the designer use
`ready` when Good is the next step. The spec writer uses `ready` when Review is. Each of them uses `waiting`, with
what they need, when they want the person's reply first, as after Chat about this. "Leave moving the card on to the
person" stays as it is. The talk text from Chat about this (`chatResult(…, "talk")` in `hive.ts`) adds "Call
set_status with waiting before you end your turn", so sessions started before this change get it too.

### What it's stored as, and when it's cleared

The card gets `turnStatus: { status: "ready" | "waiting"; waitingFor: string | null } | null`, in a new `cards`
column like `judging`. It's cleared:

- when `startTurn` starts a turn in a session whose role has `set_status`, but not for the background setup or a
  keeper turn;
- when `canUseTool` opens a question or permission on the card, because a status said before a question doesn't
  hold once the question is open. Answering or chatting resumes the turn, and the session says it again before it
  ends;
- when a turn ends in an error or is stopped, because then the card is waiting on that error line, not on the
  status, and a leftover `waiting` would still make Good ask;
- when the card changes lane.

It survives a restart. A turn cut off by a restart was cleared when it started, so it shows today's line.

### Home

`WaitInput` gains `turnStatus`. A pending question, a permission and an error line still come first, unchanged.
Only the `your-turn` lines change:

| Lane | `ready` | `waiting` |
| --- | --- | --- |
| Refine | Brief ready. Say Good, or reply to the product owner. | Waiting for your reply: *waitingFor* |
| Mockup | Mockup ready. Say Good, or reply to the designer. | Waiting for your reply: *waitingFor* |
| Spec | Spec ready. Press Review, or reply to the spec writer. | Waiting for your reply: *waitingFor* |

A `ready` line is a `ready` entry, labelled "ready" on Home. "Ready for you"'s description in
`packages/shared/src/notifications.ts` adds "a brief, mockup or spec its session calls ready". A `waiting` line stays
a `your-turn` entry. With no status, each lane keeps its line from today, and nothing in the hive says the status is
missing. Spec's `sign-off` and `review-again` entries don't change:
they already come from the review's state, which says more than the writer's status does.

### The card page

The lane bar's `state` slot holds a status line in all three lanes while the card waits: "Brief ready" (or "Mockup
ready" or "Spec ready"), or "Waiting for your reply: *waitingFor*". In Spec it sits above the review state line.
It's a state line like the review's, never a prompt, so the lane bar's rule holds.

### The confirmation

When `turnStatus.status` is `waiting`, `laneActions` sets `confirm` on `good`, `skip-mockup`, `keep`, `dont-keep`,
`review`, `review-signoff` and `signoff`: "The product owner is waiting for your reply: *waitingFor*" (or the
designer, or the spec writer). Pressing one opens a confirm row with that line, the action's own label as the
button, and Cancel. Home and the card page show the same row, since both read `laneActions`. Retry and Stop never
ask. A greyed action stays greyed, with its reason, as today. A sign-off the hive makes by itself is covered in the
next section.

There are two press paths, and both ask. On the card page, `useLaneActionPress`
(`packages/frontend/src/components/laneActions.ts`) returns the pending confirmation beside `press`, and each place
that uses it draws the row under its own buttons: the lane bar, the Send row in `Card.tsx`, and `TryItFeedback`.
Home's `ForYouEntry` has its own `press`, which already opens `LandConfirm` for Land on main. It opens this row the
same way for an action with `confirm` set. Both read `confirm` from `laneActions`, so the two pages can't disagree
about when to ask.

### The hive's own sign-off

In Spec the hive can sign a card off with nobody pressing anything: after Review & sign off (or a Send & sign off
answer) once the review is applied and the writer asked nothing, and for an open amendment you haven't taken over.
A `waiting` from the writer stops both, as a question stops Review & sign off today. When a spec writer turn ends,
plain code reads `turnStatus`. If it's `waiting`:

- an open sign-off request ends: `signoffAfterReview` and `signoffAfterAnswers` are cleared, as `canUseTool` clears
  them when a question opens;
- an open amendment you haven't taken over is taken over (`takenOver: true`), as writing in its chat does today;
- one note goes in the Spec chat: "The spec writer is waiting for your reply, so Sign off is yours."

It's read when the turn ends, not when the tool is called, so a `waiting` the writer replaces with `ready` later in
the same turn doesn't count. The card stays in Spec, and Sign off asks first as long as the status is `waiting`.

### Docs

CONCEPT's Refine and Mockup paragraph and the Spec paragraph gain a sentence about the status. ARCHITECTURE's hive
tool list and `Card` fields gain `set_status` and `turnStatus`.

## Alternatives considered

- **A different readiness signal per lane:** the brief's `openPoints` in Refine, the spec's Open questions in Spec.
  Rejected because Mockup has nothing to read, and Open questions carry defaults, so an open one doesn't mean the
  spec isn't ready. That makes three signals with three different weak spots.
- **Plain code alone, reading Chat about this:** mark a card "talking" after a question is chatted about and no new
  one is asked. It's exact for that case, but it can't say `ready`, and it misses talk you start yourself in the
  chat.
- **Letting the hive's own sign-off go ahead whatever the status says** (raised by the spec's review): you asked for
  it with Review & sign off, so only a question would stop it. Rejected because a writer that settles a choice
  itself and says `waiting` would send the card to Plan before you'd replied, and the lane change would clear the
  status, so nothing would show it.
- **A report schema (`outputFormat`) for the talk roles:** the final message is the reply you read in the chat, and
  a schema would turn it into JSON.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 1 chunk.** The lead builds the tool, `Card.turnStatus` and when it's cleared, the
  sign-off rule, the For you lines, the `confirm` field in `packages/shared/src/laneActions.ts`, the role files and
  the docs. Then one subagent builds the confirm row in `useLaneActionPress` and in `ForYouEntry`, and the lane
  bar's status line, in `packages/frontend/src/components/` against the settled shared types.
- **Opus 5.5 lead, Sonnet 5.5 for the frontend chunk.** The clearing rules, the sign-off rule and the keeper
  exception need judgment.
  The UI follows `LandConfirm` and `ReviewStateLine`.
