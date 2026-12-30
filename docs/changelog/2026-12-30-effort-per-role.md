# Effort per role

A role file's `effort:` line (low, medium, high, xhigh or max) is passed as the Agent SDK's `effort` option on every
turn of that role, over your own settings' `effortLevel`. A role without the line passes nothing, as before. Turns
that ride in another role's session (spec keeper, feedback reader, spec amender; idea and phases drafts) use their
own role file's effort. Role prompts shows it as a chip after the model. Spec: `docs/specs/2026-12-30-set-effort-per-role.md`.

## Detail

- **The levels:** xhigh for planner, developer and spec-writer, the roles that design or build; high for
  product-owner, designer, reviewer, spec-reviewer, spec-keeper and spec-amender, the judging roles; medium for
  project-chat, tester, idea-draft, phases-draft and feedback-reader, short structured turns; low for committer, setup
  and seeder, mechanical work. `roles.test.ts` pins this table.
- **xhigh, not max, at the top:** max costs far more for little gain on these turns.
- **A misspelt level** makes the file a broken role ("use low, medium, high, xhigh or max"): Role prompts lists it as
  an error, and `loadRole` fails the turn before it starts. A riding role's file is read when its turn options are
  built (`Hive.effortOf`, the chat's `startTurn`), before the turn is marked running.
- **Checked live on 2026-12-30** (Agent SDK in this repo, Opus, user settings `effortLevel: xhigh`): `CLAUDE_EFFORT`
  in the session read `high` with `effort: "high"`, `low` with `"low"` and `xhigh` with `"xhigh"`. So the option
  wins over the settings' level, and Opus runs xhigh without a downgrade.
- **Subagents don't inherit the session's effort**, contrary to the spec's assumption: a Sonnet subagent started
  through the Agent tool read `CLAUDE_EFFORT=medium` under a session at low, high and xhigh alike. So the developer's
  chunk subagents and the Explore subagents run at their own default, not at the role's effort, and this card doesn't
  raise their cost. Setting their effort would need an agent definition with its own `effort` (the SDK's
  `AgentDefinition.effort`), which the spec leaves out of scope.
- **The level that runs can still be lower than the file's:** the SDK silently downgrades a level a model doesn't
  support, a `maxEffortLevel` in your settings or an organization cap clamps it, and `CLAUDE_CODE_EFFORT_LEVEL` in the
  hive's environment may override it. The hive doesn't check model against level and doesn't record the level a turn
  ran at.
- **Rejected:** setting `effortLevel` through the SDK's settings overlay, which mixes it into your settings layering
  (the `effort` option is the per-query knob); a default level for roles without the line; letting riding turns use
  the spec writer's effort.
