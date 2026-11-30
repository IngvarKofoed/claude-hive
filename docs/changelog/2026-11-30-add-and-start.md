# Add & start in New idea and Make it an idea

The header's New idea form and a project chat's Make it an idea form have **Add & start** beside Add: one press adds
the idea and makes Start's own move to Refine. A start that fails leaves the idea in Ideas with its reason, and the
form stays open with Start and Close, so trying again never adds the idea twice.

## Detail
- One request, `POST /api/cards { …, start: true }`, runs `Hive.createAndStart`: the insert, then `moveCard(id,
  "refine")` in the same tick. Rejected: two calls from the page (the chat's note would be written before anyone knew
  whether it started, and a page closed between them leaves an idea that never started), and a 409 for a failed start
  (the add did happen, and the page would lose the card's id for Start). A failed start answers 200 with the card in
  Ideas and its `moveError`.
- The add is quiet: no `card.updated` and no chat note until the move has ended, so the idea doesn't flash into the
  Board's Ideas cell or the Ideas page while its worktree is made. A move that fails without storing a `moveError`
  itself (anything but git's and the role file's reasons) gets the error's message stored, so the reason always shows.
- A chat's failed start lives on the chat's draft, `status: "start-failed"` with the card's `cardId`, written in the
  insert's transaction with an empty `reason` (start under way). `ideaDraftBlock` greys Make it an idea with "Start or
  close the idea first" while it's open. `enterRefine` calls `ProjectChats.ideaStarted`, so a Start from anywhere
  closes the waiting form; it leaves any other draft alone. A restart gives an empty reason "The hive stopped before it
  started." and writes the chat's "Made an idea" note the cut-off move never wrote, so a later Start or Close doesn't
  leave the chat without a link to its card. The header form's failed state is page state only: leaving the page
  closes it, and the idea stays in Ideas with its reason.
- The header form locks Project, Title and Idea from the moment Add & start sends them (the request can wait up to
  60 s on `mainBase`'s fetch), so the failed state shows what was added, not what was typed meanwhile. Plain Add
  leaves them editable, as before. A preset from an Add an idea field that comes while any of the form's requests
  runs waits for its outcome, then opens as if it came just after: a form that closed opens again with it, a failed
  or no-answer state ends as Close does and takes it, and an open form takes it as any preset. The no-answer state
  keeps what was sent, and its Add & start sends that, never the fields.
- The server, not only the page, keeps a chat's idea from being added twice: an add from a chat whose draft is
  `start-failed` (waiting on a card, or a start still under way) is refused with 409 "Start or close the idea first"
  (`START_OR_CLOSE`, shared with `ideaDraftBlock`), for Add and Add & start alike. The chat form refetches after any
  failed add, so a lost answer or a second tab shows the waiting form with Start and Close.
- The header form can't add an idea twice when Add & start gets no answer either. Add & start gives the card an id
  of the page's own (`POST /api/cards { id }`, a UUID; a card that has it is refused with 409). Only a refusal (a
  4xx) means nothing was added and leaves the form editable. A failed fetch or a 5xx locks the form with "The hive
  didn't answer, so the idea may be added already", and its Add & start looks the card up first (`GET
  /api/cards/:id`): found in Ideas it makes Start's move, found further on it closes the form, and only a 404 adds it,
  under the same id. Found by the hive's events too: a `moveError` for the card switches the form to the failed start.
  This corrects the spec's "a thrown error (a 400 or 404, or the network) means nothing was added", which was false
  for an answer lost after the insert (the hive stopping during a start that waits up to 60 s on `mainBase`'s fetch).
  Rejected: matching the idea by its title and text in the project's Ideas, which could find an older idea.
  Plain Add sends no id, as before.
- Deleting the card doesn't clear a chat form waiting on it (the spec's open question, kept at its default): Start then
  says "No such card.", and Close closes the form. The header form does close on `card.deleted`.
- A later Start from a chat's failed form leaves its note as "Made an idea", not "…and started it"; a failed Start
  there shows its own error, since the draft's reason isn't rewritten by a plain move.
- Inherited from Start, not fixed: a start that fails after the worktree was made (a broken product-owner role file)
  leaves the worktree and branch behind, so the next Start fails on the branch that already exists.
