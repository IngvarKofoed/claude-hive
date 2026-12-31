# Project chat at xhigh effort

The project chat now runs at xhigh effort, up from medium: it's where you diagnose problems across the code, the
cards and the hive's data, and medium was too shallow for that. It revisits `2026-12-30-set-effort-per-role`
(changelog `2026-12-30-effort-per-role`), which set medium on the reasoning that chat turns are short and structured.
Existing chats pick the level up on their next turn. Spec: `docs/specs/2026-12-31-project-chat-thinks-at-xhigh-effort.md`.

## Detail

- **The idea and phases drafts stay at medium,** through their own role files (`idea-draft`, `phases-draft`), since a
  draft turn is short and structured.
- **Subagents the chat starts still don't inherit the level:** they run at their own default, as
  `2026-12-30-effort-per-role` found.
- **The level that runs can still be lower:** your settings' `maxEffortLevel`, `CLAUDE_CODE_EFFORT_LEVEL` in the
  hive's environment, or the model can clamp it, as that entry says.
- **No live check** of a chat's effort was made, by choice: the option's path is the one the 2026-12-30 live check
  already covered, and `roles.test.ts` pins the file's level.
