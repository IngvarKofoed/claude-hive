# Ideas that wait for another card, and Make it phases

An idea can wait for one card of its project that isn't on main yet. Start and the drag to Refine are refused until
it lands; then the idea joins Home as ready, with Start and a notification, and its product owner reads the earlier
card's spec and Try it feedback first. A project chat's **Make it phases** adds the phases it settled as ideas that
each wait for the one before. Deleting a card that isn't on main takes its waiting ideas, named in the question.
Spec: `docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md`.

## Detail
- **The link is one column, `cards.waits_for`, with no foreign key,** like `chat_id`. Readiness is worked out from the
  named card's lane every time (`stillWaits`), never stored. Rejected: a `readySince` flag written at landing, one more
  thing to keep true through edits and deletes; `waiting_since`, restarted by `HiveDb.restartWaiting` in
  `finishLanding`'s transaction, already gives Home its order and the Notifier a new `card:<id>@<since>` key.
- **The invariant everything leans on:** only a card in Done can be deleted without its waiting ideas, so a link to a
  missing card always means one that landed, and reads ready ("✓ The card it waited for is on main").
- **One pick check, `waitPickRefusal` in `backend/src/board/waits.ts`,** serves the add, the edit, Make it phases' Add
  and `GET /api/projects/:id/wait-options`' `loop` flags, so the greyed option and the 409 can't disagree. Rejected:
  working out loops on the page, since only New idea holds the board, and it would be a second copy of the refusal.
  First match wins: gone (or being deleted), another project, Done, then the idea itself or its chain. An edit naming
  the idea's current card is never checked, so a ready idea saves as it is.
- **Start is refused in `Hive.moveCard`, before `oneMoveAtATime`,** so no `moveError` is written and no worktree made;
  every Start path (tile, Ideas page, lane bar, Home, drag, Add & start) reaches it. Add & start with a Waits for is
  refused before anything is added, in `createAndStart` and `createPhases`.
- **`emitCard(id)` also sends every card whose link names `id`, one level only,** so a waiting idea's lane chip and
  greyed Start follow the card it waits for. A chain deeper than one level doesn't need more: an idea waiting through
  another idea waits on an idea, whose own lane doesn't change while it waits.
- **Delete needs `also`.** `DELETE /api/cards/:id?also=a,b` must name exactly the card's chain (`waitingChain` over
  every card not being deleted), or 409 "The ideas that wait for this card changed. Look again before you delete.".
  Rejected: Delete without the check, which would erase an idea another tab made wait after the question was drawn. The
  card's rows and the chain's go in one `deleteCards` transaction, after the card's worktree and branch, with a
  `card.deleted` for each. Project removal passes no chain: it deletes every card anyway.
- **Make it phases is a second kind of the chat's draft** (`IdeaDraft.kind`, `phases`), with its own `phases-draft`
  role and `PHASES_DRAFT_SCHEMA`; a stored draft without a kind reads as an idea's. Its Add is one request and one
  transaction (`POST /api/chats/:id/phases`). Rejected: one `POST /api/cards` per phase from the page, which a page
  closed halfway would leave as half a chain.
- **A ready idea stays on Home until Start, Delete or Waits for set to Nothing.** Rejected: a Not now action, and
  notifying once without a Home entry.
- **Drop and Park aren't built.** The docs state their rule: Drop takes the waiting ideas, as Delete does; Park doesn't,
  since a parked card isn't on main.
- **A card page deleted with its chain stops refetching.** `useCardLive` refetches when an idea in `waitedBy` changes,
  so the chain's own `card.deleted` events used to fetch the card that had just gone (two 404s in the console). Once the
  card's own `card.deleted` arrives, it ignores the rest.
- **The card page follows a link that changes under it.** The Ideas view keeps the Idea panel's pick, but reads the
  saved one from the live card (`detail.waitsFor`), so Start ungreys when the card it waits for lands while the page is
  open. `WaitsForPicker` takes the live link as `current` for its note, and fetches its options again when that lane
  changes. `useCardLive` also refetches when an idea's `card.updated` names this card, or an idea in its chain, as what
  it waits for: a new idea joins the chain, and Delete must name it. Only ideas count, so a started card that once
  waited doesn't refetch the page on every update. A refused Delete fetches the card again, so looking again shows the
  chain as it is.
- **Verified in the browser** with the built page on port 5200, a scratch database and a throwaway repo, with
  notifications switched off so nothing reached Notification Center. No Claude session ran: the two project chats and
  their drafts (a ready list of three phases, and a failed one with its reason) were put in the database by hand.
  - **Seen:** Make it phases' list, with ↑ on phase 1 and ↓ on phase 3 greyed. ↓ swapped phases 2 and 3, and Add
    made three ideas in that order, with a note for each in the chat. The second and third said "Waits for …" with a
    lane chip on the tiles and the Ideas page, and Start was greyed with "Start waits until “…” is on main.". A drag
    to Refine left the card in Ideas, and the move answered 409 with those words and made no branch.
  - **Seen:** with phase 1 put in Done by hand (lane and `waiting_since`, as `finishLanding` writes them), phase 2 was
    on Home as "Ideas · ready" with the spec's line, The idea panel, Start and Open the card, and its tile showed
    "✓ … is on main" with ● needs you.
  - **Seen:** Delete card on a Build card named both ideas, the second marked "(waits for …)", and removed all
    three. Deleting the Done card left its idea, which then read "✓ The card it waited for is on main".
  - **Seen:** A's picker greyed both ideas that wait for it with "· waits for this idea", and a PATCH making A wait for
    B answered 409 "That would make the ideas wait for each other.". A chat with no phases showed its reason above
    one empty phase.
  - **Not driven live, covered by tests only:** a real landing (`ship.test.ts`), the notification (`notifications.test.ts`
    with the FakeSender), the phases-draft turn itself (`phases.test.ts`), pressing Start on a ready idea, and the
    product owner's first message about the earlier card (`waits.test.ts` reads it). Whether a live product owner's
    first reply mentions what the earlier phase changed depends on the model and wasn't checked.
