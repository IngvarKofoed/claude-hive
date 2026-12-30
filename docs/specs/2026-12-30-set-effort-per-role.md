# Set effort per role

A role file can say `effort:` beside `model:` (low, medium, high, xhigh or max). `parseRole` reads it into the
`Role`, and the session runner passes it to the Agent SDK's `effort` option on every turn of that role, so the
planner, developer and spec writer think harder and the committer, setup and seeder spend less, without touching
your own `~/.claude/settings.json`. A role without the line passes nothing and keeps today's behaviour. Turns that
ride in another role's session (the spec keeper, feedback reader and spec amender in the spec writer's; the idea and
phases drafts in a project chat's) use their own role file's effort. Role prompts shows the effort beside the model.

## Outcome

**What you get:**

- Every role file in `roles/` carries an `effort:` line, and each of its sessions asks for that effort (the SDK
  may run it lower, see Design → The role files); its subagents keep their own default effort: xhigh for the
  planner, developer and spec writer; high for the product owner, designer, reviewer, spec reviewer, spec keeper and
  spec amender; medium for the project chat, tester, idea draft, phases draft and feedback reader; low for the
  committer, setup and seeder.
- Role prompts shows each role's effort as a chip beside its model chip ("Opus", "Xhigh effort").
- A role file with a misspelt effort shows as a broken role on Role prompts, saying which values are allowed, and
  its turns don't start.

**How to verify:**

- Open Role prompts: the planner's heading reads Plan lane · Opus · Xhigh effort · Work session, and the committer's
  shows Low effort.
- Start a card and ask the product owner in Refine to run `echo $CLAUDE_EFFORT`: it reports `high`. The same check
  in a project chat reports `medium`.
- Ask the planner (or the developer) of a card to run `echo $CLAUDE_EFFORT`, on Opus: it reports `xhigh`, not a
  downgraded level.
- By hand, on your own checkout (a read-only tester leaves these two to the unit tests): remove the `effort:` line
  from a role file: Role prompts shows no effort chip for it, and its sessions run at your
  own settings' effort, as before.
- By hand, likewise: set `effort: huge` in a role file: Role prompts shows that role as an error naming the five allowed values.

## Key decisions

- **`effort` in the front matter, read by `parseRole`** (extends). Same place and shape as `model:`; `Role` gains
  `effort?: Effort`. An unknown value throws, as a missing `model:` does, so `listRoles` reports it and `loadRole`
  fails the turn before it starts. No line means `effort` is absent, never a default level.
- **The runner passes it only when set** (extends). `sdkRunner` spreads `effort` into `query()`'s options only when
  the request has one; absent, the SDK falls back to your settings' `effortLevel` or Claude Code's default, exactly
  today's behaviour. The SDK option wins over `effortLevel` from `settingSources`, which is the point.
- **Riding turns carry their own role's effort as an override** (new). `TurnRequest` gains `effort?: Effort`, which
  the runner prefers over `request.role.effort`. Keeper, feedback-reader and amender turns run with the spec writer's
  `Role` (that's how the session keeps its system prompt), so `keeperOptions` and `amendmentOptions` set `effort`
  from their own role file. A chat's draft turns do the same from `idea-draft` / `phases-draft`. Effort is a
  per-`query()` option, so a resumed session takes a different level on each turn without harm.
- **Levels named in the SDK's words** (reuses). `Effort` is `"low" | "medium" | "high" | "xhigh" | "max"`, the SDK's
  `EffortLevel` names; the SDK's integer form isn't accepted in role files.
- **xhigh, not max, at the top** (new). Chosen with you in Refine: max costs far more for little gain on these turns.
  Recorded with the full level table in the changelog entry.
- **Role prompts reads it through `RoleInfo.effort`** (extends). `GET /api/roles` sends `effort: string | null`
  beside `model`, as `model` is typed; `RolePanel` adds a chip after the model chip.
- **`/effort` stays hidden** (reuses). `HIDDEN_COMMANDS` already leaves it out of the `/` list as a per-process
  setting; nothing changes there.

## Goals

- Let each role set how hard its sessions think, in the same file that sets its model.
- Keep sessions of a role without an effort exactly as they run today.
- Make the setting visible on Role prompts and in `docs/architecture/roles.md`.

## Non-goals

- Effort for the developer's subagents per plan chunk.
- Changing effort from the page, or per card or project.
- Showing effort on Tokens, Stats or Sessions.
- Effort for sessions with no role file: the manager (planned), the trust probe and the `/usage` read.

## Design

### Reading it

`packages/backend/src/sessions/types.ts`:

```ts
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
// Role gains:  effort?: Effort;
// TurnRequest gains:  /** Overrides role.effort, for a turn that rides in another role's session. */ effort?: Effort;
```

`EFFORTS` lives in `@hive/shared` if the page needs it; it doesn't (it only shows the string), so it stays backend.

`parseRole` (`sessions/roles.ts`) reads `settings.effort`. Present and in `EFFORTS`: set on the role. Present and
not: `throw new Error(\`Role ${name} has effort "${v}"; use low, medium, high, xhigh or max\`)`. Absent or empty:
left out.

### Passing it

In `sdkRunner.ts`, beside `model: request.role.model`:

```ts
const effort = request.effort ?? request.role.effort;
...(effort ? { effort } : {}),
```

### Riding turns

- `hive.ts`'s `keeperOptions(judging)` adds `effort` from `this.deps.role(FEEDBACK_READER)` on a send-back pick and
  from `this.deps.role(SPEC_KEEPER)` on every other kind, `answers` included (its turn label is the spec keeper's).
- `amendmentOptions()` adds `effort` from `this.deps.role(SPEC_AMENDER)`.
- `TurnOptions` gains `effort?: Effort`; `startTurn` already spreads the options into the request.
- Every caller (start, Retry, the restart resume at `resumedAfterRestart`, the limit and API-wait resumes) already
  goes through `keeperOptions` or `amendmentOptions` for these turns, so they all get it. The spec writer's own
  turns, review-applying included, use the spec writer's effort through its `Role`.
- `chats/index.ts`'s `startTurn` adds `effort` from `this.deps.role(draft === "phases" ? PHASES_ROLE : DRAFT_ROLE)`
  on a draft turn; a chat turn uses `project-chat`'s through its `Role`.
- A broken riding role file now fails at option building, before the turn; the keeper already loads its role in
  `keeperMessage` for the same reason, so the failure path is the one it has.

### The role files

Each file in `roles/` gets `effort:` on the line after `model:`:

| Effort | Roles |
| --- | --- |
| xhigh | planner, developer, spec-writer |
| high | product-owner, designer, reviewer, spec-reviewer, spec-keeper, spec-amender |
| medium | project-chat, tester, idea-draft, phases-draft, feedback-reader |
| low | committer, setup, seeder |

`roles.test.ts` gains a case that every file in `roles/` has an effort, as it has for `description:`, and cases for
`parseRole` reading a valid level, leaving it out, and refusing an unknown one.

A role file sets the effort a session *asks for*. The level that runs can be lower with nothing on the page saying
so: the SDK silently downgrades a level the model doesn't support, a `maxEffortLevel` in your settings or an
organization cap clamps it, and a `CLAUDE_CODE_EFFORT_LEVEL` in the hive's environment may override it. That the
`effort` option wins over your settings' `effortLevel` is expected but untested. The hive doesn't check model against
level; the How-to-verify check of `CLAUDE_EFFORT` on an xhigh Opus role catches a downgrade before landing.

**Subagents don't inherit the session's effort.** Checked while building: a Sonnet subagent started through the
Agent tool read `CLAUDE_EFFORT=medium` under an Opus session at low, high and xhigh alike. So the developer's chunk
subagents and the planner's and reviewer's Explore subagents keep running at their own default, and this card
doesn't raise their cost. Nothing sets a subagent's effort (a Non-goal); the changelog entry records what was
observed and names the SDK's per-agent `effort` (`AgentDefinition.effort`) as the way to set it later.

### The page and docs

- `RoleInfo` (`packages/shared/src/index.ts`) gains `effort: string | null`, null for errored, planned and
  effort-less roles; `hive.ts`'s role listing fills it from `role.effort`.
- `RolePanel` (`pages/RolePrompts.tsx`): `{written && role.effort && <Chip>{capitalise(role.effort)} effort</Chip>}`
  right after the model chip.
- `docs/architecture/roles.md`: the front matter sentence names `effort`, and the table gets an Effort column beside
  Model (the manager's reads "—").
- A changelog entry, `docs/changelog/2026-12-30-effort-per-role.md`, records the table above and why: the roles that
  design or build think hardest, the judging roles high, short structured turns medium, mechanical ones low; and xhigh
  over max for cost. It also records that subagents keep their own default effort, so the chunks cost no more.

## Open questions

- **Q:** Should a role's effort reach a session that's already running, or only new sessions, as instructions do?
  **Default:** every turn reads the role file afresh through `loadRole`, so a changed effort reaches the next turn of
  every session, as a changed model does today. No extra work.

## Alternatives considered

- **Set `effortLevel` through the SDK's settings overlay** instead of the `effort` option. Rejected: the option is
  the documented per-query knob, and the overlay mixes it with your settings layering.
- **A default effort for roles without the line** (say, high). Rejected by the brief: no line keeps today's
  behaviour, so a new role file isn't silently changed.
- **Keep chunk subagents cheaper** (the developer passes a lower effort on Agent calls), or **the developer at
  high** so inherited effort costs less. Rejected after review; moot since the build found subagents don't inherit the session's effort.
- **Record the level a turn actually ran at and show a mismatch**, or **refuse at load a level the model doesn't
  support**. Rejected after review: the Outcome says "asks for", and a How-to-verify check on an xhigh role covers it.
- **Let riding turns use the spec writer's effort.** Rejected in Refine: each rides with its own role file's effort.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** A field threaded through one path (`parseRole` → `TurnRequest` → `sdkRunner`), two
  option builders, one chip and 17 one-line role-file edits; every decision is settled here and the edits depend on
  each other, so there's nothing worth handing off.

## Amendments

- 2026-12-30: Subagents keep their own default effort, not the session's; the Outcome, the Design's subagent note, the changelog line and the subagent verify step say so. The build found a Sonnet subagent at medium under low, high and xhigh sessions alike.
- 2026-12-30: The two How-to-verify bullets that edit a role file are marked as by-hand checks on your own checkout. A read-only tester can't edit role files; the unit tests cover both paths.
