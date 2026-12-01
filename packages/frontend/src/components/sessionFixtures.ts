import type { FeedEntry, SessionFeed, SessionSummary } from "@hive/shared";

export const summary = (over: Partial<SessionSummary> = {}): SessionSummary => ({
  id: "s1",
  role: "reviewer",
  lane: "check",
  label: "round 2",
  kind: "work",
  startedAt: "2026-11-29T10:42:00",
  running: false,
  asking: false,
  title: "Review the printer font change",
  transcript: "there",
  turns: 1,
  rides: [],
  ...over,
});

export const feedOf = (entries: FeedEntry[], over: Partial<SessionFeed> = {}, session: Partial<SessionSummary> = {}): SessionFeed => ({
  session: summary(session),
  cwd: "/work/flux/.claude/worktrees/c1",
  model: "claude-opus-5-5",
  resumable: true,
  notResumable: null,
  entries,
  ...over,
});
