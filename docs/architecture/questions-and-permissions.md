# Architecture — Questions and Permissions

`canUseTool` catches **questions** (`AskUserQuestion`). Permission requests are decided by Claude Code's auto mode, which every session runs in.

- **In a chat lane,** a question goes straight to the page as part of the conversation.
- **In a hands-off lane,** a question goes to the manager ladder. Until the manager exists, the planner's, the developer's and the reviewer's questions come straight to you on the card page, like a chat lane's. The setup's questions are refused: it runs in the background with nobody to ask. So are the tester's: an app running with nobody watching shouldn't wait on a person, and what it would ask is a `cant-verify` or a spec issue. So are the seeder's: Check's tester or Try it waits for it, so it decides, or reports `blocked` saying what it made. So are the spec keeper's, during its turns, and the feedback reader's. A question the spec keeper's judgment raises in Check goes straight to the page, like a blocked build's in Build. It isn't a session's question, so the manager never sees it. An amendment's spec writer may ask you: the card is in Spec, so its questions are Spec chat.
- **In a project chat,** a question goes to the chat's page, kept on the chat's row, and puts a ● on the project's Chat, on the Board and on the project's heading on Home. It never becomes a Home entry or counts in the header's count. A permission request auto mode passes on is denied, since a chat never needs to change anything.
- **Chat about this** (`docs/specs/2026-11-29-chat-about-this.md`, `docs/specs/2026-11-30-chat-about-this-works-like-claude-code-s.md`, `docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md`) is its own request, `{ talk: true }` with no words, beside `{ chat }`, `{ answers }` and `{ allow }`; `Hive.talkAbout` and `ProjectChats.talkAbout` take it, and `chatNote` goes into the chat at the press. Where the wording is `talk` the question closes at once: the waiting `canUseTool` call returns `{ behavior: "deny", message: talkResult() }` (plus `sayWaiting("talk")` on a card), no `interrupt`, telling the session to say in one line that it's listening, end its turn, and not ask again until the talk has settled it; your next message is ordinary. With no turn waiting (a restart) nothing is delivered, and the card stays needs-you with Home's usual line. Where the wording is `ask-again` the row is stamped `talking` (the `pending_items.talking` column, `talking: true` on the item) and stays open, its waiter waiting: the page shows no question card but a talk box under the chat, the card stays needs-you and Home's entry reads "Not answered, to talk it over: …", and your words come as `{ chat }` on that row, the path below minus its note. A second press on a `talking` row is refused with a 409, and so are `{ answers }`, since there's no way back to the question. Your words (`{ chat }`, from the reply box, or the talk box) close a question unanswered and give the session your words. The waiting `canUseTool` call returns `{ behavior: "deny", message }` with no `interrupt`, so the turn carries on and reads your words as the question's result: a Plan, Build or Check turn doesn't end without its report. The message says what to do with them. The **talk** wording (Refine, Mockup, Spec, project chats) follows Claude Code's own: reply to your words in plain words, end the turn and wait for you, and ask again, reformulated, only once the talk has settled it. Nothing in code holds a re-ask back. The **ask-again** wording (Plan, Build, Check, and an amendment's own turn) says to ask again with `AskUserQuestion` with its reply in the question, or carry on if your words settle it, and not to end the turn to wait. The reply box takes the same path while a question waits, on cards and in project chats, so typing there no longer answers. Excluded: the spec keeper's questions (`issueIds`), permissions, and a question the spec writer asks while a review is applied, stamped `duringReview` when it opens, which the reply box still answers. The server refuses `{ chat }` on those with a 400, and shared `canChatAbout` decides for both server and page. A question whose turn is gone gets `chatAsMessage` as a new turn, as a late answer gets `answerAsMessage`. A command (`docs/specs/2026-12-14-commands-in-all-chats.md`), from the reply box or Chat about this, talks nothing over and answers nothing: the question stays open, with no note and no `canUseTool` result, the command shows as your line and waits in the follow-ups for the turn that asked to end, after you answer. When that turn is gone, it starts a turn of its own at once and the question still waits. Where the wording is `ask-again` a command is refused, since that turn must end with its report.
- **A permission request auto mode passes on** to `canUseTool` instead of deciding goes to the page in a chat lane, and becomes an Approve item in a hands-off lane. None was passed on in our tests, so in practice the only Approve item is the push at Ship.

```
    Build session          Session runner          Manager session                Page
    (a developer)                                   (short-lived)                 (you)
          │                       │                       │                         │
          │ AskUserQuestion       │                       │                         │
          │ "Round font size      │                       │                         │
          │ up or down?"          │                       │                         │
          │──────────────────────>│                       │                         │
          │                       │ canUseTool():         │                         │
          │                       │ Build is hands-off    │                         │
          │                       │──────────────────────>│                         │
          │                       │                       │ 1 rulebook, spec,       │
          │                       │                       │   earlier answers       │
          │                       │                       │ 2 spec? → spec keeper   │
          │                       │                       │ 3 minor, invisible?     │
          │                       │                       │ 4 otherwise: ask        │
          │                       │<──────────────────────│                         │
          │                       │ verdict, source,      │                         │
          │                       │ recommendation        │                         │
          │                       │                       │                         │
  ── steps 1-3: answered ───────────────────────────────────────────────────────────│
          │<──────────────────────│                       │                         │
          │ tool result,          │                       │                         │
          │ carries on            │                       │                         │
          │                       │ logged on the card    │                         │
          │                       │                       │                         │
  ── step 4: forwarded ─────────────────────────────────────────────────────────────│
          │                       │────────────────────────────────────────────────>│
          │                       │                       │                         │ question, original options,
          │                       │                       │                         │ card and lane, recommendation
          │                       │<────────────────────────────────────────────────│
          │                       │ your answer,          │                         │
          │                       │ logged on the card    │                         │
          │<──────────────────────│                       │                         │
          │ carries on            │                       │                         │
```

- **Options are never retyped.** The runner keeps the session's original question and options, and the manager's reply only adds a recommendation.
- **When you answer a forwarded question,** a one-off manager session suggests a rule from your answer. The suggestion waits for you to accept or drop.
