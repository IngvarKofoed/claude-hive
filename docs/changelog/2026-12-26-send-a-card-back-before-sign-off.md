# Back to Refine and Back to Mockup before sign-off

A card in Mockup can go back to Refine, and a card in Spec that hasn't been signed off in this start back to Mockup
(when it had one) or Refine, keeping its brief, chats, mockup folder and worktree. Leaving Spec drops the draft spec and
undoes Keep's commit; the next spec writer is given your earlier Spec words. Stop on a waiting question now closes it.

## Detail
- No turn starts on going back. `sessions.back_note` holds one paragraph the resumed product owner or designer reads at
  the top of its next turn; every lane change clears unread notes (in `HiveDb.updateCard`), and a command message keeps
  the note for the turn after. Rejected starting a turn on arrival: it spends tokens on a step you may take only to say
  Good again.
- The spec writer's session row is superseded, never deleted: `enterSpec` makes a newer one and `getSessionFor` reads the
  newest. Rejected deleting it, which would take its tokens and transcript off Tokens, Sessions and History.
- Keep is undone with a mixed reset when the branch's head is the `Mockup: <title>` commit touching only the folder, else
  with a committed `git rm -r --cached` (`Mockup taken back: <title>`), so the squash nets out. Rejected `git revert`,
  which deletes the pages from the worktree. The index-only removal is committed without a pathspec, so anything else
  already staged in the worktree would go into that commit; nothing in the hive stages outside a checkpoint today.
- Rejected a one-press "stop and go back": the move would have to wait for the abort to settle. Stop, then Back, reuses
  what's there, which is why Spec's before-the-spec-is-written filter lets both actions through.
- "Wait for the review" is checked before "Wait for the spec writer to finish", in the rule and in `Hive.goBack`: the
  review's own turn, and the writer's applying it, count as running turns, so the spec's order would never show it.
- Good · on to Mockup resumes an existing designer of this start instead of making a new one (diverges from
  `docs/changelog/2026-11-28-mockup-lane-and-designer-role.md`, where Good always reset `Card.mockup`); Good · skip to
  Spec on a card with a mockup sets `kept: false`, as Don't keep.
- The Stop fix: `canUseTool`'s waiter withdraws its pending row on abort, unless the card is being parked or binned,
  which close the row themselves so History keeps "Not answered" lines.
- The leaving note from Spec says "The draft spec is dropped." for Back to Mockup too, though the spec's example line for
  it is only "Back to Mockup.".
- An answer that arrives after Stop aborted its question is now refused ("That has already been answered."); before, it
  was pushed into the still-running turn. `hive.test.ts`'s test for that race now checks the refusal.
