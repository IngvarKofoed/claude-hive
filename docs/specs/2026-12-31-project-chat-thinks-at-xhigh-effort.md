# Project chat thinks at xhigh effort

The project chat's role file goes from `effort: medium` to `effort: xhigh`, so every project chat turn asks the Agent
SDK for xhigh. The chat is where you dig into problems and diagnose things across the code, the cards and the hive's
data, and medium, set in `docs/specs/2026-12-30-set-effort-per-role.md` on the reasoning that its turns are short and
structured, is too shallow for that. The Make it an idea and Make it phases drafts, which ride in the chat's session
with role files of their own, stay at medium. Nothing in the code changes: the mechanism that spec built already
reads the level from the file.

## Outcome

**What you get:**

- Every project chat turn runs at xhigh effort, chats that already exist included from their next turn.
- Make it an idea and Make it phases drafts still run at medium.
- Role prompts shows "Xhigh effort" on the project chat's chip.

**How to verify:**

- Open Role prompts: the project chat's heading shows Xhigh effort; the idea draft and phases draft still show
  Medium effort.
- The test that pins every role's effort expects xhigh for the project chat, and passes.
- `docs/architecture/roles.md`'s role table says xhigh for `project-chat`, and `docs/changelog/` has an entry citing
  `2026-12-30-set-effort-per-role`.

**Nothing to try:**
The change is one line in a role file plus docs, easy to set back; Role prompts' chip and the level test are
checked before landing, and you judge the deeper, slower chat replies in daily use after it lands.

## Key decisions

- **Change only the role file's `effort:` line** (reuses). `roles/project-chat.md` says `effort: xhigh`.
  `parseRole` already reads it, the session runner already passes it as the SDK's `effort` option on every chat turn,
  and `GET /api/roles` already sends it to Role prompts. A resumed chat session takes the new level on its next turn,
  since effort is a per-`query()` option.
- **Drafts keep their own level** (reuses). `roles/idea-draft.md` and `roles/phases-draft.md` stay at `medium`; their
  turns already carry their own role's effort through `TurnRequest.effort`, which the runner prefers over the chat's.
  A draft is a short structured report, where the 2026-12-30 reasoning still holds.
- **xhigh, not max** (reuses). The same ceiling the 2026-12-30 spec chose for the roles that design or build: max
  costs far more for little gain.
- **The 2026-12-30 spec stays as written** (reuses). Per CLAUDE.md's changelog rule, a new entry cites
  `2026-12-30-set-effort-per-role` as the decision it revisits; the old spec and its changelog entry aren't edited.
- **The pinned level table moves with it** (extends). `roles.test.ts`'s "gives every file in roles/ the effort the
  spec sets for it" lists `"project-chat": "medium"`; it becomes `"xhigh"`, so the test keeps pinning the real table.

## Goals

- Let a project chat think deeply enough to diagnose problems across code, cards and the hive's data.
- Keep the drafts as cheap as they are today.

## Non-goals

- Changing any other role's effort, or the project chat's model (it stays Opus).
- Picking effort per chat or per message.
- Setting the effort of subagents the chat starts: they still run at their own default, as the 2026-12-30 changelog
  entry found.
- Editing the 2026-12-30 spec or its changelog entry.

## Design

Four files change, none of them code:

- **`roles/project-chat.md`:** `effort: medium` → `effort: xhigh` in the front matter. Nothing else in the file.
- **`packages/backend/src/roles.test.ts`:** in the level table test, `"project-chat": "medium"` → `"xhigh"`, moved
  to the xhigh row beside planner, developer and spec-writer. `chats.test.ts` builds its own role fixtures with its
  own levels and needs no change.
- **`docs/architecture/roles.md`:** the `project-chat` row's effort column, `medium` → `xhigh`.
- **`docs/changelog/2026-12-31-project-chat-at-xhigh-effort.md`:** the lead says the project chat now runs at xhigh
  because it's where you diagnose problems across the code, cards and the hive's data, and medium was too shallow,
  and that it revisits `2026-12-30-set-effort-per-role`, which put it at medium with the short structured turns. The
  Detail notes that the idea and phases drafts stay at medium, that subagents the chat starts still don't inherit the
  level, and that the level that runs can still be clamped lower by your settings, as that entry says.

Cost: chat turns spend more thinking tokens than before. A chat is something you drive turn by turn, so the extra
spend follows your own use; nothing hands-off starts more of them.

## Open questions

- **Q:** Should `CONCEPT.md` mention the chat's effort? **Default:** no; it names no role's effort today, and the role
  table in `docs/architecture/roles.md` is where levels live.

## Alternatives considered

- **Go through Try it, to judge the replies' depth and wait before landing.** Rejected by you: the change is one
  line and easy to set back, so you judge the chat in daily use after it lands.
- **Check the chat's effort with `echo $CLAUDE_EFFORT` in a project chat.** Rejected by you: the tester may have no
  project to chat in, your settings can clamp the level, and the 2026-12-30 card already checked live that the role's
  level reaches the session.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** A one-line role change, one test line and two doc edits, all transcribed from this
  spec with no design call left to interpret.
