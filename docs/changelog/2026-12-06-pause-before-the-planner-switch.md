# Pause before the planner is a switch every sign-off honours

Spec no longer has a Sign off & pause button. Each card has a **Pause before the planner** switch, shown wherever
Sign off is. With it on, any sign-off (Sign off, Review & sign off, Send & sign off, an amendment's own) leaves the card
in Plan, paused, and the switch turns off. Back to Spec from a pause inside an open amendment now takes the amendment
over, so Sign off is yours. Revisits `pause-before-the-planner`.

## Detail
Spec: `docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md`.

- **Rejected keeping Sign off & pause and adding Review, sign off & pause:** more buttons, and Send & sign off and an
  amendment's own sign-off would still never pause.
- **Rejected a switch that stays on until you turn it off:** a later sign-off could pause by surprise. It lasts one
  sign-off, and it's off again whenever the card leaves Spec.
- **Rejected each caller passing `pause`, as Sign off & pause did:** the hive's own sign-offs would each have to read
  the card and pass it on. `Hive.signoff` reads the card's switch itself, in one place.
- **Rejected Back to Spec leaving `takenOver` as it was:** an amendment you pulled back from a pause would sign off on
  its own again, past your hold.
- **Rejected the switch as a lane action of a toggle kind:** it moves nothing, never asks, never greys for the lane's
  reasons, and a lane action sends a card opened from Home back to Home. It has its own route,
  `PUT /api/cards/:id/pause-before-planner`, which refuses only a card outside Spec, and doesn't take `oneMoveAtATime`.
- **`Hive.signoff` reads the switch at the move,** after its last await, in the synchronous step that writes the move:
  a flip while the spec commits still counts, and one after the move is refused with 409, since the card is in Plan.
  An amendment's diff is read whatever the switch says, so a failed read now refuses a sign-off that would have paused.
- **A stale page's `{ pause }` is refused with 400,** not ignored: it would sign off without the pause the person asked for.
- **The card page reloads for `takenOver`:** `useCardLive` refetches after a hive note in Spec while the loaded
  amendment is open, not taken over and unsigned, since no event carries `detail.amendment`. Without it the review
  line's amendment note would stay true-looking after you write in the chat.
- **What verification didn't cover:** in the running app, on seeded cards, the switch was flipped in the lane bar and
  followed next to Send and on Home in another tab. Plain Sign off from Home then paused the card, and Back to Spec
  turned the switch off. The amendment's review line note and the 400s were checked too. Review & sign off, Send & sign
  off and an amendment's own sign-off pausing were checked only with the fake runner (`pause.test.ts`), not with real
  sessions. The phone dock was checked only in unit tests.
