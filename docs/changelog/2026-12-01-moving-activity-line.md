# The activity line moves while a session works

While a session works, its activity line ("Thinking…" or a tool's line) has the hive's logo in front, its cells
lighting up in turn, and a lighter band sweeping the words. Card chats, project chats and the Sessions feed share one
`ActivityLine`. A wait's line stays still, and so does the line while the session waits for your answer to a question
or permission. Reduce motion shows the logo at full strength and plain grey words.
Spec: `docs/specs/2026-12-01-a-thinking-line-that-moves.md`.

## Detail
- Two flags tell a wait from work: `chat.activity` `wait: true`, sent only with the committer's retry line (kept as
  `CardLive.activityWait`), and `SessionSummary.asking`. A card chat reads its own `pending` instead: a question
  clears the activity, but a permission leaves the tool's line above its card, and that line stands still too.
- Rejected an `@media (prefers-reduced-motion)` query (the hook is the one place that decides, so a `data-still`
  attribute carries it), styling `HiveMark` from outside (the cells need their own classes, so `HIVE_CELLS` is shared
  instead), a canvas, and tying the motion to the event stream's connection.
- A page that lost the hive keeps its last line moving: the motion marks a working line, not a live connection.
- jsdom can't run CSS animations, so tests read the module's and the tokens' source; the motion itself isn't covered by tests.
- Settings' Animation switch stays the comb's alone.
- Builds on `2026-11-28-thinking-line`, which made the line appear; this changes only how it looks.
