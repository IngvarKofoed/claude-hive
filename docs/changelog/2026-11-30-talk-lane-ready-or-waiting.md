# Talk lanes say ready or waiting as each turn ends

The product owner, designer and spec writer end every turn with the `set_status` hive tool: `ready`, or `waiting`
with what they wait for. Home and the lane bar show it ("Brief ready" or "Waiting for your reply: …"), so a card
after Chat about this no longer reads as a bare "your turn". While a session waits, the move-on actions ask first,
and in Spec a `waiting` stops the card signing off by itself. Spec: `docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md`.

## Detail
- **Revisits `2026-11-29-review-and-sign-off`'s "asked you means a pending item opened"** (and
  `2026-11-29-send-and-sign-off`): a spec writer turn that ends cleanly with `waiting` now also ends a Review & sign off
  request, and takes over an open amendment you haven't taken over. It runs before the turn's handler, in
  `waitingEndsSignoff`, so neither path signs off; the amendment's own turn is taken over in `onAmendmentEnded`, only
  once its report arrived, so a missing or blocked report still fails with Retry. Only the last call in the turn counts. Rejected, after the spec's
  review raised it: letting the hive's own sign-off go ahead whatever the status says. A writer that settles a choice
  itself and says `waiting` would send the card to Plan before you replied, and the lane change would clear the status.
- **The session judges; plain code only shows it.** `ready` never moves a card, and the confirmation is the page
  asking (`LaneActionState.confirm`), never a server guard: `good()` and the rest still move a card whose session waits.
- **Cleared whenever it could go stale:** a talk role's next turn starting (not a keeper turn or setup), a question or
  permission opening, a talk turn that fails or stops, and any lane change (in `HiveDb.updateCard`, beside
  `waiting_since`). A call during a keeper turn (`judging` set) is answered "Not recorded" and stored nowhere.
- **A ready card is a new For you kind, `ready`,** under the "Ready for you" notification switch: a ready brief isn't
  your turn to reply. `waiting` stays `your-turn`. Spec's `sign-off` and `review-again` lines still win over the
  writer's status, so in those two states a `waiting` shows only in the lane bar and in Sign off's confirmation.
- **The Chat about this talk text gets one more sentence on cards only** (`sayWaiting`), appended by the hive's two
  card call sites. Project chats share `chatResult` and have no `set_status`, so the sentence isn't inside it, and
  `2026-11-30-chat-about-this-talk-wording`'s text is unchanged byte for byte.
- **Rejected:** a different readiness signal per lane (the brief's open points, the spec's Open questions: Mockup has
  nothing to read, and Open questions carry defaults); plain code inferring "talking" from a chatted-about question (it
  can't say `ready`, and misses talk you start yourself); a report schema for the talk roles (the final message is the
  reply you read). A turn that ends without `set_status` falls back quietly to Home's old line: no note, no log line.
- **The page:** one `ConfirmRow` (the `confirm` line, the action's own label as the button, Cancel, Escape cancels)
  is drawn by every place that presses: the lane bar, the Send row and Try it through `useLaneActionPress`, and Home's
  `ForYouEntry` through its own `press`. A row shows only while `stillAsking` finds the live action still enabled and
  still asking, so a live update that greys it or ends the wait takes the row down. The lane bar's status line
  (`TurnStatusLine`) shows only while the card waits on you, and in Spec sits above the review state line.
- **Known limits:** whether a session calls `set_status`, and calls it honestly, is the model's judgment, which no unit
  test covers. The role-file sentence reaches only new sessions; older ones have the tool and its description, and the
  Chat about this sentence. `waitingFor` is the session's own words on Home, a tool field like a question's text.
- **Not verified in a browser:** the person's live hive held port 4317, and they chose to skip the browser check. The
  confirm row and status line are covered by component tests only; Spec's two stacked state lines and the Send row's
  confirm row were checked by reading the code, with no test of their own.
