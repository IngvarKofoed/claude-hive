import type { CardDetail, ChatItem } from "@hive/shared";
import type { CardLive } from "./cardState";

/** A complete card for tests: a Mockup card, needing you, with nothing produced yet. */
export const cardDetail = (over: Partial<CardDetail> = {}): CardDetail => ({
  id: "c1",
  projectId: "p1",
  projectName: "m",
  projectColor: "blue",
  projectIcon: null,
  title: "T",
  ideaTitle: "i",
  ideaText: "i",
  lane: "mockup",
  state: "needs-you",
  moveError: null,
  queuePlace: null,
  waiting: null,
  turnStatus: null,
  parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, parks: [], waitsFor: null,
  branch: null,
  worktreePath: null,
  brief: null,
  mockup: null, signedOff: false,
  spec: null,
  specPath: null,
  plan: null,
  build: null,
  check: null,
  checkRun: null,
  smallBugsSent: [],
  setup: null,
  seed: null,
  port: null,
  feedback: null,
  shipAfterCheck: false,
  checklist: null,
  apps: [],
  appStopped: false,
  issues: [],
  decisions: [],
  chat: [],
  pastChats: {},
  history: { plans: [], builds: [], checks: [], tryit: [] },
  pending: null,
  turnRunning: false,
  landed: null,
  landing: false,
  sendBack: null,
  amendment: null,
  fromChat: null,
  sessionCount: 0,
  waitedBy: [],
  ...over,
});

/** The card's live state as useCardLive gives it, nothing streaming. */
export const cardLive = (detail: CardDetail = cardDetail()): CardLive => ({
  detail,
  streaming: "",
  activity: null,
  activityWait: false,
});

/** A plan's wait line: the planner found code that lands with another card. A null `card` is a wait with no card to name. */
export const planWaitLine = (card: { id: string; title: string | null; lane: "build" | "done" | null } | null = { id: "w1", title: "Phase 1", lane: "build" }): ChatItem => ({
  kind: "error",
  id: "e1",
  at: "t",
  message: "The plan has to wait for code that isn't in this card's worktree. Missing the printer table.",
  actions: ["park", "retry", "back-to-spec"],
  wait: { missing: "Missing the printer table", card },
});
