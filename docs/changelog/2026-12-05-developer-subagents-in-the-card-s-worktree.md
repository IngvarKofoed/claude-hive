# Developer subagents work in the card's worktree

The developer is told never to start a subagent with Agent's `isolation: "worktree"`: its subagents work in the
card's own worktree. Such a copy started from the card's last commit, without the developer's uncommitted work,
setup's copied local files or the dependencies, and the hive never removed it.

## Detail
- Found on "Licenses as received (phase 2.7)" in flux-manager: Ship removed the card's worktree, but
  `.claude/worktrees/agent-a935bef19bfd29d98` (branch `worktree-agent-a935bef19bfd29d98`) stayed after Done. The
  developer had made three isolated Agent calls; Claude Code removed the two that changed nothing and kept the one
  with uncommitted files, which the developer had copied into the card's worktree. Its files were all on main, and it
  was removed by hand.
- Only an instruction, like every role limit (ARCHITECTURE, Roles): nothing in the session runner stops an isolated
  Agent call. Rejected for now: stripping `isolation` in a PreToolUse hook, which is the parked per-role permissions
  policy; and recording each subagent worktree from the Agent result to remove it with the card's, which still leaves
  subagents working on a stale copy.
- Builds on `2026-11-26-one-developer-per-card`: one session committing in the card's worktree.
