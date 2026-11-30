# The idle activity line reads "Thinking…"

Card chats, project chats and the Sessions feed now say "Thinking…" while a turn runs and nothing else shows. The word
comes from one exported constant, `WORKING` in `components/ChatLog.tsx`, which `SessionFeed`'s `activityLine` reads
too, so the two places can't drift apart again. Revisits `2026-11-28-thinking-line`, which named the label.
Spec: `docs/specs/2026-11-30-capital-t-on-the-thinking-line.md`.

## Detail
- Tool lines ("reading src/x.ts…", "running npm test…") stay lower case: they are the backend's activity text,
  shown as it comes.
- Tests look for the literal "Thinking…", never the imported constant, so changing the constant fails them. Flipped
  back to "thinking…", six presence cases failed: three in `Chat.test.tsx`'s "Chat working line", the running feed in
  `SessionFeed.test.tsx`, "▶ turn running" in `Sessions.test.tsx`, and a new project-chat case in
  `ProjectChat.test.tsx`.
- `ProjectChat.test.tsx`'s drafting check, that a draft turn shows no line, matches `/thinking/i` now; the
  case-sensitive `/thinking/` would have stopped catching the capitalized line.
- Rejected capitalizing with CSS `::first-letter`: it would capitalize tool lines too, and the DOM would still say
  "thinking…".
- Rejected moving the word to a module of its own (an `activityWords.ts`): one word and two readers don't earn a file.
- Earlier specs and changelog entries that quote "thinking…" are left as written: they record what was true then.
- Checked in Chromium on a scratch hive with real sessions: a project chat's log showed "Thinking…" before the reply
  streamed; a Refine card's log went "running ls -la && git log --stat -1…" (lower case), then "Thinking…", then
  nothing as text streamed; the product owner's running feed on Sessions ended with "Thinking…" while it waited on its
  question. Not checked: the dark theme, which changes the font, not the word.
