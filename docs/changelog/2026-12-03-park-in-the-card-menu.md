# Park is a card control in the card's ☰

Park moved out of the lane actions into the card's ☰, above Delete card, from Refine through Try it, on the card page,
History, Sessions, Tokens and the phone's Card sheet. The lane bar, the Send and Send back rows, the phone's dock and
Home's entries no longer offer it, and a card waiting for Claude's API offers only Stop. The band asks Park's question,
word for word as before, where Delete card asks its own. Built to `docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md`.

## Detail
- **Revisits** `2026-12-03-park-a-card`, which made Park a lane action, last in every lane from Refine through Try it.
  What Park does, its route and the server's guards are unchanged.
- **Rejected:** keeping `park` a lane action and filtering it out of each place (bar, Send row, dock, Home), since every
  place would carry its own exception to the one definition; asking Park's question in Delete's red panel, since red
  reads as loss and Park keeps everything on the branch, so it keeps the neutral `ConfirmRow`; keeping Park on Home's
  entries, which the person chose to drop there too.
- **`canPark` mirrors the server's guard.** `shared/park.ts`'s `PARK_LANES` and backend `board/moves.ts`'s own
  `PARK_LANES` (behind `laneAfter(lane, "park")`) are two lists; backend `units.test.ts` checks they agree for every lane.
- **A waiting Try it card offers no lane action** now, where it offered Park: Stop isn't a Try it lane action, so its lane
  bar isn't drawn, and its Home entry carries no actions. Spec's early set, before the spec is written, is Stop and Retry.
- **A running Park keeps its question mounted through the lane change.** Park's own `card.updated` to Ideas usually
  arrives before `api.park` answers; closing the question then would lose the answer's back-to-Home. Only an idle
  question closes when the card leaves Refine through Try it (after Accept in another tab, say).
- **One question at a time in the band:** choosing Park closes an idle Delete question and the other way round. While
  either call runs, ☰ greys both Park and Delete card, so the running question stays up with "Parking…" or "Deleting…".
  `DeleteCard` reports its call through a new `onBusy`.
- **`useBackToHome`** (`frontend/src/components/fromForYou.ts`) is now the one back-to-Home step for lane actions and
  Park. It keeps the old guard: it compares the route's card (`useParams().id`) with the card the action was done to,
  so an answer that arrives after you moved to another page or card doesn't pull you away. It reads the route's id
  itself, so it works only under a card's route.
- **Park isn't greyed in ☰ while a turn runs or the card waits for Claude's API** (the spec's open question, its default
  taken): it works whatever the card is doing, and the server's refusals show under the question. The wide ☰'s Park
  carries the note "Back to Ideas, its work kept on its branch"; the phone's sheet item stays plain.
