// SQLite through better-sqlite3. This slice creates only the tables it uses (spec: Data).
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { titleFromIdea } from "./titleFromIdea";
import { isProjectColor, nextProjectColor } from "./projectColor";
import type {
  Brief, Bug, BuildReport, CardState, ChatItem, ChecklistItem, CheckRound, CheckRun, Decision, TesterRound, IssueAnswer, IssueJudgment, IssueStatus,
  IdeaDraft, Landed, MockupRef, SeedRun, SetupReport, SkippedTryIt, ErrorAction, Lane, PendingItem, Plan, ProjectColor, ProjectSummary, SendBackPoint,
  SpecIssue, TurnStatus, ProjectIcon,
} from "@hive/shared";
import { parseProjectIcon } from "@hive/shared";
import type { TurnUsage } from "../sessions/types";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  trust_warning INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  idea_text TEXT NOT NULL,
  lane TEXT NOT NULL,
  state TEXT NOT NULL,
  branch TEXT,
  worktree_path TEXT,
  brief TEXT,
  move_error TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  lane TEXT NOT NULL,
  role TEXT NOT NULL,
  kind TEXT NOT NULL,
  started_at TEXT NOT NULL,
  turn_running INTEGER NOT NULL DEFAULT 0,
  exists_yet INTEGER NOT NULL DEFAULT 0,
  last_message TEXT
);
CREATE TABLE IF NOT EXISTS pending_items (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  answer TEXT,
  created_at TEXT NOT NULL,
  talking INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_card ON events(card_id, at);
CREATE INDEX IF NOT EXISTS events_type ON events(type, at);
CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  found_in TEXT NOT NULL,
  spec_section TEXT NOT NULL,
  problem TEXT NOT NULL,
  guess TEXT NOT NULL,
  verdict TEXT,
  level TEXT,
  reason TEXT,
  flips INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS amendments (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  n INTEGER NOT NULL,
  words TEXT NOT NULL,
  points TEXT NOT NULL,
  base TEXT NOT NULL,
  step TEXT NOT NULL,
  taken_over INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  review INTEGER,
  reason TEXT,
  skipped_hash TEXT,
  signed_off TEXT,
  reviewed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  lane TEXT NOT NULL,
  what TEXT NOT NULL,
  alternative TEXT NOT NULL,
  session_id TEXT,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  session_id TEXT NOT NULL,
  exists_yet INTEGER NOT NULL DEFAULT 0,
  turn_running INTEGER NOT NULL DEFAULT 0,
  last_message TEXT,
  pending TEXT,
  draft TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_events (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id),
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_events_chat ON chat_events(chat_id, at);
CREATE TABLE IF NOT EXISTS turns (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  n INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  origin TEXT NOT NULL,
  label TEXT,
  outcome TEXT
);
CREATE INDEX IF NOT EXISTS turns_session ON turns(session_id, n);
CREATE TABLE IF NOT EXISTS lane_visits (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  lane TEXT NOT NULL,
  n INTEGER NOT NULL,
  entered_at TEXT NOT NULL,
  left_at TEXT,
  amendment_id TEXT,
  outcome TEXT
);
CREATE INDEX IF NOT EXISTS lane_visits_card ON lane_visits(card_id, entered_at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  owner_kind TEXT,
  owner_id TEXT,
  media_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS images_owner ON images(owner_kind, owner_id);
`;

/** Columns added after the first slice; added to an existing database on open. */
const ADDED_COLUMNS: { table: string; column: string; type: string }[] = [
  // An attached file's stored name (null for an image) and its PDF check's result
  // (docs/specs/2026-12-27-attach-files-that-aren-t-images.md, Storing).
  { table: "images", column: "name", type: "TEXT" },
  { table: "images", column: "inline", type: "INTEGER" },
  // An image's unshrunk original, kept beside the picture, and whether the picture is a shrunk copy with no original
  // (docs/specs/2026-12-30-pasted-images-reach-sessions-as-files-th.md, Storing).
  { table: "images", column: "original_type", type: "TEXT" },
  { table: "images", column: "original_bytes", type: "INTEGER" },
  { table: "images", column: "shrunk", type: "INTEGER" },
  // The board order of the projects (docs/specs/2026-12-02-project-sorting-order.md).
  { table: "projects", column: "position", type: "INTEGER" },
  { table: "cards", column: "idea_title", type: "TEXT" },
  { table: "cards", column: "spec_path", type: "TEXT" },
  { table: "cards", column: "reviewed_spec_hash", type: "TEXT" },
  { table: "cards", column: "review_applying", type: "INTEGER NOT NULL DEFAULT 0" },
  { table: "cards", column: "plan", type: "TEXT" },
  { table: "cards", column: "build", type: "TEXT" },
  { table: "cards", column: "check_round", type: "TEXT" },
  { table: "cards", column: "setup", type: "TEXT" },
  { table: "cards", column: "port", type: "INTEGER" },
  { table: "cards", column: "feedback", type: "TEXT" },
  { table: "cards", column: "app_stopped", type: "INTEGER NOT NULL DEFAULT 0" },
  { table: "cards", column: "landing", type: "TEXT" },
  { table: "cards", column: "landed", type: "TEXT" },
  { table: "cards", column: "ship_after_check", type: "INTEGER NOT NULL DEFAULT 0" },
  { table: "cards", column: "waiting_since", type: "TEXT" },
  { table: "cards", column: "checklist", type: "TEXT" },
  { table: "cards", column: "judging", type: "TEXT" },
  { table: "cards", column: "keeper_fixes", type: "TEXT" },
  { table: "cards", column: "keeper_rounds", type: "INTEGER NOT NULL DEFAULT 0" },
  { table: "cards", column: "block_judged", type: "INTEGER NOT NULL DEFAULT 0" },
  { table: "cards", column: "mockup", type: "TEXT" },
  { table: "cards", column: "send_back", type: "TEXT" },
  { table: "cards", column: "amendment", type: "TEXT" },
  { table: "cards", column: "signoff_after_review", type: "INTEGER NOT NULL DEFAULT 0" },
  { table: "cards", column: "signoff_after_answers", type: "INTEGER NOT NULL DEFAULT 0" },
  // No foreign key: deleting the chat sets it to null, and the card keeps its copy of the chat.
  { table: "cards", column: "chat_id", type: "TEXT" },
  { table: "cards", column: "queue_ticket", type: "INTEGER" },
  // The card waits for Claude's API, as JSON (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md).
  { table: "cards", column: "waiting", type: "TEXT" },
  // What the talk lane's session said as its turn ended, as JSON (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md).
  { table: "cards", column: "turn_status", type: "TEXT" },
  // The Check round under way, as JSON (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
  { table: "cards", column: "check_run", type: "TEXT" },
  // The card an idea waits for (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md). No foreign key, like
  // chat_id: a card deleted from Done leaves its waiting ideas naming it, and a missing card means one that landed.
  { table: "cards", column: "waits_for", type: "TEXT" },
  // When the card was last parked (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md): every row of the card at or
  // before it belongs to an earlier start, and the per-card reads that serve the card page and the roles cut it off.
  { table: "cards", column: "parked_at", type: "TEXT" },
  // The seeder's run for Try it's test data, as JSON (docs/specs/2026-12-03-test-data-for-try-it.md). Park clears it, so a
  // new start seeds afresh.
  { table: "cards", column: "seed", type: "TEXT" },
  // The small bugs that went to the developer with the card's current trip to Build, as JSON
  // (docs/changelog/2026-12-03-small-bugs-in-check.md). Written at every entry to Build.
  { table: "cards", column: "small_bugs_sent", type: "TEXT" },
  // Signed off with Pause before the planner on: the card waits in Plan for Resume (docs/specs/2026-12-03-pause-before-build.md).
  { table: "cards", column: "paused", type: "INTEGER NOT NULL DEFAULT 0" },
  // Pause before the planner: the next sign-off pauses the card (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
  { table: "cards", column: "pause_before_planner", type: "INTEGER NOT NULL DEFAULT 0" },
  // Why the card went from Check straight to Ship, as JSON `{ reason, movedOn }`
  // (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md). Cleared when the card enters Try it or is parked.
  { table: "cards", column: "skipped_try_it", type: "TEXT" },
  // The Check line Move on was pressed on, until the card's next lane change copies it into skipped_try_it or drops it.
  { table: "cards", column: "moved_on", type: "TEXT" },
  // The card is in the bin, as JSON `{ at, with, stopped }` (docs/specs/2026-12-14-bin-for-deleted-cards.md): the card
  // itself has `with` null, each idea that went with it the card's id. Readers leave a stamped card out by default.
  { table: "cards", column: "binned", type: "TEXT" },
  { table: "issues", column: "status", type: "TEXT NOT NULL DEFAULT 'open'" },
  { table: "issues", column: "recommendation", type: "TEXT" },
  { table: "issues", column: "repeats", type: "TEXT" },
  { table: "issues", column: "answer", type: "TEXT" },
  // The keeper's plain words for you, as JSON (docs/specs/2026-11-29-readable-spec-keeper-questions.md); null before them.
  { table: "issues", column: "plain", type: "TEXT" },
  { table: "projects", column: "color", type: "TEXT" },
  // The folder the session's first turn ran in, where Claude Code files its transcript; backfilled on arrival.
  { table: "sessions", column: "cwd", type: "TEXT" },
  // The round or review a session belongs to: "round 2", "review 1" (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md).
  { table: "sessions", column: "label", type: "TEXT" },
  // Its cards notify you on macOS (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md): on unless switched off.
  // No longer read since notify_off (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md), but kept, so a
  // revert finds every switch as it was.
  { table: "projects", column: "notify", type: "INTEGER NOT NULL DEFAULT 1" },
  // Its cards notify your iPhone too, under the iPhone's own switches
  // (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md): on unless switched off. Kept unread, as notify.
  { table: "projects", column: "notify_phone", type: "INTEGER NOT NULL DEFAULT 1" },
  // The lane visit open when the turn started, and what it used, as JSON; null when not recorded
  // (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, What the hive stores).
  { table: "turns", column: "visit_id", type: "TEXT" },
  { table: "turns", column: "usage", type: "TEXT" },
  { table: "turns", column: "test_ms", type: "INTEGER" },
  // A talk, setup or chat turn that hit the plan's usage limit runs again by itself once the limit lifts: the ISO time
  // of the hit, or null (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md).
  { table: "sessions", column: "retry_on_lift", type: "TEXT" },
  // A paragraph the session's next turn starts with, once: the card came back to its lane
  // (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md)
  { table: "sessions", column: "back_note", type: "TEXT" },
  { table: "chats", column: "retry_on_lift", type: "TEXT" },
  // The project's Lucide icon as drawn, JSON `{ name, node }`, or null for none; no backfill
  // (docs/specs/2026-12-15-icons-for-projects.md).
  { table: "projects", column: "icon", type: "TEXT" },
  // The ids of the devices switched off for the project's cards, as a JSON array; null reads as none
  // (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md).
  { table: "projects", column: "notify_off", type: "TEXT" },
  // 1 once Chat about this stamped an ask-again question: it stays open, its waiter waits for your words
  // (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md).
  { table: "pending_items", column: "talking", type: "INTEGER NOT NULL DEFAULT 0" },
  // When the chat's open question was asked: stamped as `pending` turns from null to an item, kept while it's replaced,
  // cleared with it; null on a row that waited from before the column (docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md).
  { table: "chats", column: "pending_since", type: "TEXT" },
];

/** The worktree setup's role name. */
export const SETUP_ROLE = "setup";

/**
 * The lanes a setup's pending retry lives on in: a lane change to any other drops it, since the developer goes ahead on
 * the failed setup there, and two sessions mustn't install into one worktree at once
 * (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, Setup's pending retry lasts until Build).
 */
export const SETUP_RETRY_LANES: readonly Lane[] = ["refine", "mockup", "spec", "plan", "tryit"];

/**
 * The spec keeper's turn under way, kept until it succeeds so Retry and a restart can tell what it was judging
 * (docs/specs/2026-11-28-spec-keeper.md, The batch). `answers` changes the spec after your answers; the others judge.
 */
export interface KeeperJudging {
  /** `send-back` reads your Try it feedback and picks its lane (docs/specs/2026-11-28-try-it-send-back.md). */
  kind: "batch" | "as-built" | "blocking" | "answers" | "send-back";
  /** The issues the turn is about. */
  issueIds: string[];
}

/**
 * A card that waits for Claude's API (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, The wait). The card
 * stays `working` while it waits.
 *
 * - `limit`: the plan's usage limit stopped its turn (`started`), or held it back before it ran (`started` false). It
 *   carries on when the limit hold lifts. `what` says how: the same session's turn, the blind review, or the landing.
 * - `api`: a passing API failure, tried again at `at`, `attempt` of 3. `running` while the retried turn runs; the count
 *   and the first failure's time stay until a turn ends without one.
 */
export type CardWait =
  | { kind: "limit"; what: "turn" | "review" | "landing"; sessionId: string | null; started: boolean; since: string }
  | {
      kind: "api"; what: "turn" | "review"; sessionId: string; attempt: 1 | 2 | 3; at: string; firstAt: string;
      cause: string; running: boolean;
    };

/**
 * Where an amendment is on its trip (docs/specs/2026-11-28-try-it-send-back.md): `amending` while the spec writer's
 * amendment turn runs or waits for Retry; `spec` once it has reported, while a review runs or you have taken over;
 * `plan` once it's signed off; `build` once its plan is done and the developer hasn't had it; `after` once it has.
 */
export type AmendmentStep = "amending" | "spec" | "plan" | "build" | "after";

/** A change to a signed-off spec from your Send back: one row per amendment, kept after it's closed for Try it's history. */
export interface AmendmentRow {
  id: string;
  cardId: string;
  n: number;
  /** Your Try it words. */
  words: string;
  points: SendBackPoint[];
  /** The branch's head when the amendment started: diffs of the spec "since the amendment started" are taken from it. */
  base: string;
  step: AmendmentStep;
  /** You wrote in the Spec chat while it was open: from then on Sign off is yours. */
  takenOver: boolean;
  summary: string | null;
  /** The spec writer's choice in its report; null until it reports. */
  review: boolean | null;
  reason: string | null;
  /** The spec's hash when the spec writer reported `review: false`: Sign off is open while the file matches it. */
  skippedHash: string | null;
  signedOff: "auto" | "you" | null;
  reviewed: boolean;
}

/** Issues going to the developer as code fixes, and the lane they come from; cleared on its next `done` report. */
export interface KeeperFixes {
  from: Lane;
  ids: string[];
}

/** A landing under way: stored before the push, so a hive restart can finish it or undo it. */
export interface Landing {
  base: string;
  commit: string;
  pushed: boolean;
}

/**
 * The card's mockup as stored (docs/specs/2026-11-28-mockup-lane-and-designer-role.md). The folder is stored, not
 * derived, so a landed card with no worktree still knows its path; `MockupInfo.files` is read from disk on each fetch.
 */
export interface MockupState {
  /** "docs/mockups/<card>", relative to the worktree. */
  folder: string;
  current: MockupRef | null;
  /** Your choice at Good; null while the card is in Mockup. */
  kept: boolean | null;
}

/**
 * A project chat as stored (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md, Data). A chat has one
 * session for its whole life, so the session lives on its row.
 */
export interface ChatRow {
  id: string;
  projectId: string;
  /** The first message's first sentence; fixed. */
  title: string;
  /** Chosen by the hive, so the first turn can be resumed. */
  sessionId: string;
  /** A first turn created the session, so later turns resume it. */
  existsYet: boolean;
  turnRunning: boolean;
  /** What the last turn was started with. */
  lastMessage: string | null;
  /** The ISO time a chat turn hit the plan's usage limit, while it waits to run again once the limit lifts; or null. */
  retryOnLift: string | null;
  /** The open question, or null. */
  pending: PendingItem | null;
  /**
   * When the open question was asked (ISO time), or null with no question, or for one asked before the hive stored it
   * (read `updatedAt` then). Written only by `updateChat`'s `pending`.
   */
  pendingSince: string | null;
  /** Make it an idea's draft while its form is open, or null. */
  draft: IdeaDraft | null;
  createdAt: string;
  /** Moves with every message; the list sorts on it, newest first. */
  updatedAt: string;
}

export interface ProjectRow {
  id: string;
  name: string;
  path: string;
  trustWarning: boolean;
  /** A palette key; every row has one once the database has opened. */
  color: ProjectColor;
  /** The ids of the devices whose notifications are off for its cards. */
  notifyOff: string[];
  /** The Lucide icon you picked, as stored; null for none, and for a stored value that doesn't read. */
  icon: ProjectIcon | null;
}

export interface CardRow {
  id: string;
  projectId: string;
  title: string;
  /** The idea's title as you typed it; `title` starts as this and the brief's title replaces it. */
  ideaTitle: string;
  ideaText: string;
  lane: Lane;
  state: CardState;
  branch: string | null;
  worktreePath: string | null;
  brief: Brief | null;
  moveError: string | null;
  /** Relative to the worktree; set when the card enters Spec. */
  specPath: string | null;
  /** The hash of the text the last finished review produced; Sign off needs the file to match it. */
  reviewedSpecHash: string | null;
  /** A review's findings were sent to the spec writer and haven't been applied in full yet. */
  reviewApplying: boolean;
  /**
   * Review & sign off: the current review signs the card off by itself once it's fresh, if it asked you nothing.
   * Written at every review start; a question, a Stop or a failure clears it. A restart that cuts off the apply turn
   * keeps it; one that cuts off the review itself clears it once the cut-off line is written
   * (docs/specs/2026-11-29-review-sign-off.md).
   */
  signoffAfterReview: boolean;
  /**
   * Why the request is set: you answered the review's question with Send & sign off. Read only while
   * `signoffAfterReview` is set; every review start writes it false, so none of the request's other writes touch it
   * (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md).
   */
  signoffAfterAnswers: boolean;
  plan: Plan | null;
  /** The developer's last `done` report. */
  build: BuildReport | null;
  /** Check's last finished round since the last plan. */
  check: CheckRound | null;
  /**
   * The Check round under way, while the reviewer's part waits for the tester's
   * (docs/specs/2026-12-02-tester-in-check-for-web-apps.md); cleared here whenever the lane changes.
   */
  checkRun: CheckRun | null;
  /** The worktree's setup, once one has started. */
  setup: SetupReport | null;
  /**
   * The seeder's run for this start, before Check's tester or as the card first entered Try it: running, ready, didn't
   * finish, or none prepared (docs/specs/2026-12-03-test-data-for-try-it.md,
   * docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md). Park clears it.
   */
  seed: SeedRun | null;
  /**
   * The small bugs of Check's last round that went to the developer with the card's current trip to Build, so the
   * next round's reviewer checks them (docs/changelog/2026-12-03-small-bugs-in-check.md). Written at every entry to
   * Build, empty for a fresh build.
   */
  smallBugsSent: Bug[];
  /** The first of the card's ports, once it has them. */
  port: number | null;
  /** Your Try it feedback, while the developer works on it. */
  feedback: string | null;
  /** You stopped the card's app in Try it, so a hive restart or a finished setup leaves it stopped. */
  appStopped: boolean;
  /** A landing under way (docs/specs/2026-11-27-ship-lane.md). */
  landing: Landing | null;
  /** Where the card landed. */
  landed: Landed | null;
  /** Ship sent the card back to Build: after Check it returns to Ship, not Try it. */
  shipAfterCheck: boolean;
  /**
   * The developer session's own task list, null until it starts one; emptied only when a new developer session
   * starts (docs/specs/2026-11-28-build-lane-checklist.md).
   */
  checklist: ChecklistItem[] | null;
  /** The spec keeper's turn under way, or one that failed and waits for Retry. */
  judging: KeeperJudging | null;
  /** Code fixes the developer is to make, from the spec keeper or your held answers. */
  keeperFixes: KeeperFixes | null;
  /** Keeper fix rounds since sign-off; capped by KEEPER_FIX_ROUNDS. */
  keeperRounds: number;
  /** This Build visit has had its keeper turn for a blocked report. */
  blockJudged: boolean;
  /** The card's mockup, set when it enters Mockup; null for a card that never did. */
  mockup: MockupState | null;
  /** Your Send back words while the keeper reads them, or after its pick failed; cleared when the card leaves Try it. */
  sendBack: { text: string } | null;
  /** The id of the amendment the card carries, from Send back until it next enters Try it. */
  amendment: string | null;
  /** The project chat the card was made from; null for a typed idea, and once the chat is deleted. */
  chatId: string | null;
  /**
   * When the card started waiting for you: set by the database whenever the card becomes `needs-you` or changes lane
   * while it is (docs/specs/2026-11-27-for-you.md). Meaningless while the card is working.
   */
  waitingSince: string;
  /** When the card was made (ISO time): nothing changes it, Park included. */
  createdAt: string;
  /**
   * The card's ticket in its project's Land on main queue: held only in Ship, while it waits its turn, never while it
   * lands. Lower lands first (docs/specs/2026-11-29-queue-land-on-main.md).
   */
  queueTicket: number | null;
  /** The card waits for Claude's API; null otherwise. */
  waiting: CardWait | null;
  /**
   * What the talk lane's session said through `set_status` as its last turn ended. Cleared when the role's next turn
   * starts, when a question opens, when a turn fails or stops, and here whenever the lane changes.
   */
  turnStatus: TurnStatus | null;
  /**
   * The id of the card this one waits for; kept after Start. An idea still waits while that card exists and isn't in
   * Done (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md).
   */
  waitsFor: string | null;
  /**
   * When the card was last parked, or null for a card never parked (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md,
   * The current start). Rows at or before it belong to an earlier start: see `CUT`.
   */
  parkedAt: string | null;
  /**
   * Signed off with Pause before the planner on: the card waits in Plan with no planner started, until Resume or Back
   * to Spec (docs/specs/2026-12-03-pause-before-build.md). Set with sign-off's move to Plan, and cleared here on any
   * lane change.
   */
  paused: boolean;
  /**
   * Pause before the planner (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md): set in Spec, read by
   * `Hive.signoff` at the move. Cleared here on any lane change, so sign-off's move to Plan turns it off.
   */
  pauseBeforePlanner: boolean;
  /**
   * The card went from Check straight to Ship because its spec says there's nothing to try
   * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md): the spec's reason, and the Check line you
   * pressed Move on on, or null when Check passed. Kept from the skip through trips from Ship to Build and back and at
   * Done; cleared here when the card enters Try it, and by Park.
   */
  skippedTryIt: SkippedTryIt | null;
  /**
   * The Check line Move on was pressed on, which the move into Ship by the skip copies into `skippedTryIt.movedOn`.
   * Cleared here on every lane change that doesn't set it.
   */
  movedOn: string | null;
  /**
   * The card is in the bin (docs/specs/2026-12-14-bin-for-deleted-cards.md): when Delete stamped it, the card it went
   * with (null on the card itself, the card's id on each idea that went with it), and the roles whose turns Delete
   * stopped. Null for a card that isn't binned. Never written by `insertCard`.
   */
  binned: BinnedStamp | null;
}

/** One `landed` event with its card, as `landedSince` reads it. */
export interface LandedEventRow {
  cardId: string;
  projectId: string;
  title: string;
  at: string;
  commit: string;
}

/** See `CardRow.binned`. */
export interface BinnedStamp {
  at: string;
  with: string | null;
  stopped: string[];
}

/** Readers of cards leave binned ones out unless `binned` is set: only the bin's own code asks for them. */
export interface CardReadOptions {
  binned?: boolean;
}

export interface SessionRow {
  id: string;
  cardId: string;
  lane: Lane;
  role: string;
  kind: string;
  /** ISO time the row was inserted. */
  startedAt: string;
  turnRunning: boolean;
  existsYet: boolean;
  lastMessage: string | null;
  /** The folder the session ran in, where Claude Code files its transcript; null for a card that never had a worktree. */
  cwd: string | null;
  /** The round or review the session belongs to: "round 2", "review 1", "Amendment 1 review". */
  label: string | null;
  /** The ISO time a talk or setup turn hit the plan's usage limit, while it waits to run again once it lifts; or null. */
  retryOnLift: string | null;
  /**
   * What the session's next turn starts with, then clears: the hive sent the card back to this lane
   * (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md). Null when there's nothing to tell.
   */
  backNote: string | null;
}

/** Who started a turn: your message or answer, or the hive (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md). */
export type TurnOrigin = "you" | "hive";

/** One turn the hive ran in a session, numbered from 1 per session. */
export interface TurnRow {
  id: string;
  sessionId: string;
  n: number;
  startedAt: string;
  endedAt: string | null;
  origin: TurnOrigin;
  /** A turn that rode in another role's session ("Spec keeper · batch"), or one resumed after a restart. */
  label: string | null;
  /** How it ended: "report: done", "no report", "stopped", "failed: …", "ended", "cut off"; null while it runs. */
  outcome: string | null;
  /** The card's lane visit that was open when the turn started; null for a turn from before visits were recorded. */
  visitId: string | null;
  /** What the turn used; null while it runs, and for a turn that ended without a count (before counting, or cut off). */
  usage: TurnUsage | null;
}

// ---------- The Stats page's rows (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md) ----------
// Read across every card outside the bin, in projects still on the hive, and every start of each: a parked card's
// earlier work cost what it cost. No CUT.

/** A card session, with its card's project. */
export interface StatsSessionRow {
  id: string;
  cardId: string;
  projectId: string;
  role: string;
  lane: Lane;
  startedAt: string;
  /** When the card's first lane visit began, any start's; null for a card with none. */
  firstVisitAt: string | null;
}

/** A turn of a card session. */
export interface StatsTurnRow {
  sessionId: string;
  startedAt: string;
  endedAt: string | null;
  outcome: string | null;
  /** A turn that rode in another role's session ("Spec keeper · batch"), or one resumed after a restart. */
  label: string | null;
  usage: TurnUsage | null;
  /** Of the turn's time, the ms its runs of the setup's tests took; null when not recorded. */
  testMs: number | null;
}

/** A card event, with its data parsed. */
export interface StatsEventRow {
  cardId: string;
  projectId: string;
  type: string;
  at: string;
  data: any;
}

/** A spec issue Check found. */
export interface StatsIssueRow extends SpecIssue {
  cardId: string;
  projectId: string;
  createdAt: string;
}

/** A note the hive left in a card's Spec chat. */
export interface StatsNoteRow {
  cardId: string;
  projectId: string;
  at: string;
  text: string;
}

/**
 * One visit of a card to a lane: a round on the Tokens page
 * (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, What the hive stores).
 */
export interface VisitRow {
  id: string;
  cardId: string;
  lane: Lane;
  /** 1, 2… per card and lane. */
  n: number;
  enteredAt: string;
  leftAt: string | null;
  /** The amendment the card carried when the visit opened. */
  amendmentId: string | null;
  /** Unused for now: the Lane history page will fill it. */
  outcome: string | null;
}

export interface PendingRow {
  id: string;
  cardId: string;
  sessionId: string;
  item: PendingItem;
  answered: boolean;
}

const now = () => new Date().toISOString();

/** A read of every row of the card, earlier starts' too: History, Tokens, Sessions and Delete. */
export interface AllRows {
  all?: boolean;
}

/**
 * The current start's cut (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, The current start): a row belongs
 * to it when its time column is strictly after the card's `parked_at`. A card never parked cuts nothing, since every
 * ISO time is after ''. Read in SQL, so no caller passes the stamp and a forgotten one is safe by default. Binds the
 * card's id once more.
 */
const CUT = "(SELECT COALESCE(parked_at, '') FROM cards WHERE id = ?)";

export class HiveDb {
  readonly db: Database.Database;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA);
    for (const { table, column, type } of ADDED_COLUMNS) {
      const has = (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some(
        (c) => c.name === column,
      );
      if (has) continue;
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      // Sessions already there take the card's worktree as their folder: a card without one now (Done, parked) had
      // it at <repo>/.claude/worktrees/<branch without hive/>, where git service always makes it.
      if (table === "sessions" && column === "cwd") {
        this.db.exec(`UPDATE sessions SET cwd = (
          SELECT COALESCE(cards.worktree_path,
            CASE WHEN cards.branch IS NOT NULL
              THEN projects.path || '/.claude/worktrees/' ||
                CASE WHEN substr(cards.branch, 1, 5) = 'hive/' THEN substr(cards.branch, 6) ELSE cards.branch END
            END)
          FROM cards JOIN projects ON projects.id = cards.project_id
          WHERE cards.id = sessions.card_id)`);
      }
      // Cards already there when the column arrives take their newest history row as the start of their wait.
      if (column === "waiting_since") {
        this.db.exec(`UPDATE cards SET waiting_since = COALESCE(
          (SELECT MAX(at) FROM events WHERE events.card_id = cards.id), created_at)`);
      }
    }
    // Every card has an idea title: older ones take the first sentence of their text.
    const untitled = this.db.prepare("SELECT id, idea_text FROM cards WHERE idea_title IS NULL").all() as
      { id: string; idea_text: string }[];
    const fill = this.db.prepare("UPDATE cards SET idea_title = ? WHERE id = ?");
    for (const row of untitled) fill.run(titleFromIdea(row.idea_text), row.id);
    this.backfillProjectColors();
    this.backfillProjectPositions();
    this.backfillVisits();
  }

  /**
   * Every card outside Ideas and Done has an open lane visit: one from before visits were recorded gets one for its
   * current lane, from now. Its turns count from then on; its older ones have no visit. Idempotent, so every startup
   * runs it.
   */
  private backfillVisits(): void {
    const cards = this.db
      .prepare(
        `SELECT id, lane, amendment FROM cards WHERE lane NOT IN ('ideas', 'done')
           AND NOT EXISTS (SELECT 1 FROM lane_visits v WHERE v.card_id = cards.id AND v.left_at IS NULL)`,
      )
      .all() as { id: string; lane: Lane; amendment: string | null }[];
    if (cards.length === 0) return;
    this.transaction(() => {
      for (const c of cards) this.openVisit(c.id, c.lane, c.amendment);
    });
  }

  /** Opens the card's next visit to a lane, numbered after its earlier visits there. */
  private openVisit(cardId: string, lane: Lane, amendmentId: string | null): void {
    this.db
      .prepare(
        `INSERT INTO lane_visits (id, card_id, lane, n, entered_at, amendment_id)
         VALUES (?, ?, ?, (SELECT COALESCE(MAX(n), 0) + 1 FROM lane_visits WHERE card_id = ? AND lane = ?), ?, ?)`,
      )
      .run(randomUUID(), cardId, lane, cardId, lane, now(), amendmentId);
  }

  /** The card's visits, oldest first. */
  visitsFor(cardId: string): VisitRow[] {
    return (this.db.prepare("SELECT * FROM lane_visits WHERE card_id = ? ORDER BY entered_at, rowid").all(cardId) as any[])
      .map(toVisit);
  }

  /**
   * Every project has a palette color: one without a valid key gets one in `created_at` order, counting every valid
   * key already stored and the ones assigned earlier in this pass, so the backfill never repeats a color that an
   * all-valid table would have avoided (docs/specs/2026-11-28-project-colors-on-a-new-projects-page.md, Backend).
   */
  private backfillProjectColors(): void {
    const rows = this.db.prepare("SELECT id, color FROM projects ORDER BY created_at, rowid").all() as
      { id: string; color: string | null }[];
    const taken: ProjectColor[] = rows.map((r) => r.color).filter(isProjectColor);
    const fill = this.db.prepare("UPDATE projects SET color = ? WHERE id = ?");
    this.transaction(() => {
      for (const row of rows) {
        if (isProjectColor(row.color)) continue;
        const color = nextProjectColor(taken);
        taken.push(color);
        fill.run(color, row.id);
      }
    });
  }

  /**
   * Every project has a position: one without gets one in `created_at` order, after the highest stored, so a second
   * run changes nothing (docs/specs/2026-12-02-project-sorting-order.md, Storage).
   */
  private backfillProjectPositions(): void {
    const rows = this.db.prepare("SELECT id FROM projects WHERE position IS NULL ORDER BY created_at, rowid").all() as
      { id: string }[];
    if (rows.length === 0) return;
    const fill = this.db.prepare(
      "UPDATE projects SET position = (SELECT COALESCE(MAX(position), -1) + 1 FROM projects) WHERE id = ?");
    this.transaction(() => {
      for (const row of rows) fill.run(row.id);
    });
  }

  close(): void {
    this.db.close();
  }

  // ---------- settings ----------

  /** A hive-wide setting, stored as JSON (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md); undefined when unset. */
  getSetting<T>(key: string): T | undefined {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
    if (!row) return undefined;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return undefined;
    }
  }

  setSetting(key: string, value: unknown): void {
    this.db
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, JSON.stringify(value));
  }

  deleteSetting(key: string): void {
    this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }

  // ---------- projects ----------

  listProjects(): ProjectRow[] {
    return (this.db.prepare("SELECT * FROM projects ORDER BY position, created_at, rowid").all() as any[]).map(toProject);
  }

  getProject(id: string): ProjectRow | undefined {
    const r = this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    return r ? toProject(r) : undefined;
  }

  getProjectByPath(path: string): ProjectRow | undefined {
    const r = this.db.prepare("SELECT * FROM projects WHERE path = ?").get(path);
    return r ? toProject(r) : undefined;
  }

  /** A new project, with no icon, its cards notifying every device. */
  insertProject(p: Omit<ProjectRow, "notifyOff" | "icon">): void {
    this.db
      .prepare("INSERT INTO projects (id, name, path, trust_warning, color, created_at, position) " +
        "VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM projects))")
      .run(p.id, p.name, p.path, p.trustWarning ? 1 : 0, p.color, now());
  }

  /** Rewrites the position of every named project as 0…n−1, in the order given. */
  setProjectOrder(ids: string[]): void {
    const set = this.db.prepare("UPDATE projects SET position = ? WHERE id = ?");
    this.transaction(() => ids.forEach((id, i) => set.run(i, id)));
  }

  setTrustWarning(id: string, warning: boolean): void {
    this.db.prepare("UPDATE projects SET trust_warning = ? WHERE id = ?").run(warning ? 1 : 0, id);
  }

  setProjectColor(id: string, color: ProjectColor): void {
    this.db.prepare("UPDATE projects SET color = ? WHERE id = ?").run(color, id);
  }

  /** Stores the icon as drawn, or clears it with null. */
  setProjectIcon(id: string, icon: ProjectIcon | null): void {
    this.db.prepare("UPDATE projects SET icon = ? WHERE id = ?").run(icon ? JSON.stringify(icon) : null, id);
  }

  /**
   * The projects whose old iPhone switch is off (`notify_phone = 0`): only the notifications upgrade reads the column,
   * to carry the switch over to the migrated iPhone (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md).
   */
  listProjectIdsWithPhoneOff(): string[] {
    return (this.db.prepare("SELECT id FROM projects WHERE notify_phone = 0").all() as { id: string }[]).map((r) => r.id);
  }

  /** The ids of the devices switched off for the project's cards, deduped; an empty list is stored as null. */
  setProjectNotifyOff(id: string, ids: readonly string[]): void {
    const unique = [...new Set(ids)];
    this.db.prepare("UPDATE projects SET notify_off = ? WHERE id = ?").run(unique.length ? JSON.stringify(unique) : null, id);
  }

  /** Deletes the project row. Its cards must be deleted first: their rows reference it. */
  deleteProject(id: string): void {
    this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  }

  // ---------- cards ----------

  /** Every card, oldest first; binned cards only with `{ binned: true }`. */
  listCards(opts?: CardReadOptions): CardRow[] {
    return (this.db.prepare(`SELECT * FROM cards${unbinned(opts, "WHERE")} ORDER BY created_at, rowid`).all() as any[])
      .map(toCard);
  }

  /** Every card in the bin, its ideas included, oldest stamp first. */
  listBinned(): CardRow[] {
    return (this.db.prepare("SELECT * FROM cards WHERE binned IS NOT NULL ORDER BY created_at, rowid").all() as any[])
      .map(toCard);
  }

  /**
   * Stamps the card and the ideas that go with it as binned, in one transaction: the card gets `with: null`, each idea
   * the card's id. Null clears the stamp on all of them (Restore).
   */
  setBinned(cardId: string, ideaIds: readonly string[], stamp: { at: string; stopped: string[] } | null): void {
    const stmt = this.db.prepare("UPDATE cards SET binned = ? WHERE id = ?");
    this.transaction(() => {
      stmt.run(stamp ? JSON.stringify({ at: stamp.at, with: null, stopped: stamp.stopped }) : null, cardId);
      for (const id of ideaIds) {
        stmt.run(stamp ? JSON.stringify({ at: stamp.at, with: cardId, stopped: [] }) : null, id);
      }
    });
  }

  /** One more than the highest queue ticket any card holds: pressing order across the whole hive. */
  nextQueueTicket(): number {
    const r = this.db.prepare("SELECT COALESCE(MAX(queue_ticket), 0) + 1 AS n FROM cards").get() as { n: number };
    return r.n;
  }

  /** The card, unless it's binned; a binned one only with `{ binned: true }`. */
  getCard(id: string, opts?: CardReadOptions): CardRow | undefined {
    const r = this.db.prepare(`SELECT * FROM cards WHERE id = ?${unbinned(opts, "AND")}`).get(id);
    return r ? toCard(r) : undefined;
  }

  /**
   * A new card has no checklist (only a developer session gives it one) and no mockup (only Mockup does). `chatId` is
   * the project chat it was made from, if any.
   */
  insertCard(
    c: Omit<
      CardRow,
      | "waitingSince" | "createdAt" | "checklist" | "judging" | "keeperFixes" | "keeperRounds" | "blockJudged" | "mockup" | "sendBack"
      | "amendment" | "chatId" | "signoffAfterReview" | "signoffAfterAnswers" | "queueTicket" | "waiting" | "turnStatus"
      | "waitsFor" | "checkRun" | "parkedAt" | "seed" | "smallBugsSent" | "paused" | "skippedTryIt" | "movedOn"
      | "pauseBeforePlanner" | "binned"
    > & { chatId?: string | null; waitsFor?: string | null },
  ): void {
    const at = now();
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO cards (id, project_id, title, idea_title, idea_text, lane, state, branch, worktree_path, brief, move_error,
             spec_path, reviewed_spec_hash, review_applying, plan, build, check_round, setup, port, feedback, app_stopped,
             landing, landed, ship_after_check, waiting_since, created_at, chat_id, waits_for)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(c.id, c.projectId, c.title, c.ideaTitle, c.ideaText, c.lane, c.state, c.branch, c.worktreePath,
          c.brief ? JSON.stringify(c.brief) : null, c.moveError, c.specPath, c.reviewedSpecHash,
          c.reviewApplying ? 1 : 0, c.plan ? JSON.stringify(c.plan) : null, c.build ? JSON.stringify(c.build) : null,
          c.check ? JSON.stringify(c.check) : null, c.setup ? JSON.stringify(c.setup) : null, c.port, c.feedback,
          c.appStopped ? 1 : 0, c.landing ? JSON.stringify(c.landing) : null, c.landed ? JSON.stringify(c.landed) : null,
          c.shipAfterCheck ? 1 : 0, at, at, c.chatId ?? null, c.waitsFor ?? null);
      // Its first round: Ideas, always, today.
      this.openVisit(c.id, c.lane, null);
    });
  }

  /**
   * Writes the patch. A patch that leaves the card `needs-you` after it was working, or in another lane than before,
   * also restarts `waiting_since`: every state change goes through here, restart recovery included, so none can miss it.
   * A patch that changes the lane also closes the card's open visit and opens the next, in the same transaction; the
   * new visit takes the card's `amendment` as it stands after the patch.
   */
  updateCard(id: string, patch: Partial<Omit<CardRow, "id" | "projectId" | "waitingSince" | "createdAt">>): void {
    const cols: Record<string, string> = {
      title: "title", ideaTitle: "idea_title", ideaText: "idea_text", lane: "lane", state: "state", branch: "branch",
      worktreePath: "worktree_path", brief: "brief", moveError: "move_error", specPath: "spec_path",
      reviewedSpecHash: "reviewed_spec_hash", reviewApplying: "review_applying", plan: "plan", build: "build",
      check: "check_round", setup: "setup", port: "port", feedback: "feedback", appStopped: "app_stopped",
      landing: "landing", landed: "landed", shipAfterCheck: "ship_after_check", checklist: "checklist",
      judging: "judging", keeperFixes: "keeper_fixes", keeperRounds: "keeper_rounds", blockJudged: "block_judged",
      mockup: "mockup", sendBack: "send_back", amendment: "amendment", signoffAfterReview: "signoff_after_review",
      signoffAfterAnswers: "signoff_after_answers", queueTicket: "queue_ticket", waiting: "waiting",
      turnStatus: "turn_status", waitsFor: "waits_for", checkRun: "check_run", parkedAt: "parked_at", seed: "seed",
      smallBugsSent: "small_bugs_sent", paused: "paused", skippedTryIt: "skipped_try_it", movedOn: "moved_on",
      pauseBeforePlanner: "pause_before_planner", binned: "binned",
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, value] of Object.entries(patch)) {
      const col = cols[key];
      if (!col) continue;
      sets.push(`${col} = ?`);
      if (["brief", "plan", "build", "check", "setup", "landing", "landed", "checklist", "judging", "keeperFixes", "mockup",
        "sendBack", "waiting", "turnStatus", "checkRun", "seed", "smallBugsSent", "skippedTryIt", "binned"].includes(key)) {
        values.push(value ? JSON.stringify(value) : null);
      }
      else if (["reviewApplying", "appStopped", "shipAfterCheck", "blockJudged", "signoffAfterReview",
        "signoffAfterAnswers", "paused", "pauseBeforePlanner"].includes(key)) {
        values.push(value ? 1 : 0);
      }
      else values.push(value);
    }
    if (sets.length === 0) return;
    let laneChanged = false;
    if (patch.state !== undefined || patch.lane !== undefined) {
      const before = this.db.prepare("SELECT state, lane FROM cards WHERE id = ?").get(id) as
        { state: CardState; lane: Lane } | undefined;
      const state = patch.state ?? before?.state;
      const lane = patch.lane ?? before?.lane;
      if (before && state === "needs-you" && (before.state !== "needs-you" || before.lane !== lane)) {
        sets.push("waiting_since = ?");
        values.push(now());
      }
      laneChanged = !!before && patch.lane !== undefined && patch.lane !== before.lane;
      // A session's ready or waiting is about the lane it said it in (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md).
      if (laneChanged && !("turnStatus" in patch)) sets.push("turn_status = NULL");
      // A Check round under way belongs to Check (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
      if (laneChanged && !("checkRun" in patch)) sets.push("check_run = NULL");
      // A pause holds the card in Plan only: any lane change ends it (docs/specs/2026-12-03-pause-before-build.md).
      if (laneChanged && !("paused" in patch)) sets.push("paused = 0");
      // Pause before the planner lasts one Spec visit at most (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
      if (laneChanged && !("pauseBeforePlanner" in patch)) sets.push("pause_before_planner = 0");
      // Move on's line is read only by the move it makes; entering Try it ends a skip
      // (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md).
      if (laneChanged && !("movedOn" in patch)) sets.push("moved_on = NULL");
      if (laneChanged && patch.lane === "tryit" && !("skippedTryIt" in patch)) sets.push("skipped_try_it = NULL");
    }
    const newLane = patch.lane;
    if (!laneChanged) {
      this.db.prepare(`UPDATE cards SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
      return;
    }
    // A savepoint when the caller already holds a transaction (amend()), so the move and its visits land together.
    this.transaction(() => {
      this.db.prepare(`UPDATE cards SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
      this.db.prepare("UPDATE lane_visits SET left_at = ? WHERE card_id = ? AND left_at IS NULL").run(now(), id);
      // A lane change is moving on from a turn that hit the limit, so its pending retry goes; a setup's lasts until Build
      // (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, What clears it).
      const setupKeeps = SETUP_RETRY_LANES.includes(newLane!);
      this.db
        .prepare(
          "UPDATE sessions SET retry_on_lift = NULL WHERE card_id = ? AND retry_on_lift IS NOT NULL AND NOT (role = ? AND ?)",
        )
        .run(id, SETUP_ROLE, setupKeeps ? 1 : 0);
      // A back note never outlives the visit it was written for: any move out of a lane clears what's unread. Back to
      // Refine and Back to Mockup write the new lane's after the move (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
      this.db.prepare("UPDATE sessions SET back_note = NULL WHERE card_id = ? AND back_note IS NOT NULL").run(id);
      const after = this.db.prepare("SELECT amendment FROM cards WHERE id = ?").get(id) as { amendment: string | null };
      this.openVisit(id, patch.lane!, after.amendment);
    });
  }

  /**
   * Deletes a card and every row that belongs to it, in one transaction and children first, since they reference the
   * card (docs/specs/2026-11-27-delete-a-card.md).
   */
  deleteCard(id: string): void {
    this.deleteCards([id]);
  }

  /**
   * Deletes several cards and every row of each in one transaction, children first: a card and the ideas that wait for
   * it go together, so none is left naming a card that never landed
   * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Delete). Returns the ids of the images the cards
   * owned, whose files the caller unlinks once this has committed (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md).
   */
  deleteCards(ids: readonly string[]): string[] {
    return this.transaction(() => {
      const images: string[] = [];
      for (const id of ids) {
        images.push(...this.deleteImagesOf("card", id));
        // A session's turns reference it, so they go first.
        this.db.prepare("DELETE FROM turns WHERE session_id IN (SELECT id FROM sessions WHERE card_id = ?)").run(id);
        for (const table of ["pending_items", "events", "issues", "amendments", "decisions", "sessions", "lane_visits"]) {
          this.db.prepare(`DELETE FROM ${table} WHERE card_id = ?`).run(id);
        }
        this.db.prepare("DELETE FROM cards WHERE id = ?").run(id);
      }
      return images;
    });
  }

  /** The cards whose link names `id`, oldest first: the ideas that wait, or waited, for it. Binned ones only with `binned`. */
  cardsWaitingFor(id: string, opts?: CardReadOptions): CardRow[] {
    return (this.db.prepare(`SELECT * FROM cards WHERE waits_for = ?${unbinned(opts, "AND")} ORDER BY created_at, rowid`)
      .all(id) as any[]).map(toCard);
  }

  /**
   * Sets `waiting_since` to now on these cards: the ideas that turn ready when the card they wait for lands, so Home
   * sorts them by when they became ready. `updateCard` never writes it, since their state and lane don't change.
   */
  restartWaiting(ids: readonly string[]): void {
    const at = now();
    const stmt = this.db.prepare("UPDATE cards SET waiting_since = ? WHERE id = ?");
    this.transaction(() => {
      for (const id of ids) stmt.run(at, id);
    });
  }

  // ---------- amendments (docs/specs/2026-11-28-try-it-send-back.md) ----------

  /** A new amendment, numbered after the card's earlier ones. Returns it. */
  insertAmendment(a: { id: string; cardId: string; words: string; points: SendBackPoint[]; base: string }): AmendmentRow {
    const { n } = this.db.prepare("SELECT COUNT(*) + 1 AS n FROM amendments WHERE card_id = ?").get(a.cardId) as { n: number };
    this.db
      .prepare(
        `INSERT INTO amendments (id, card_id, n, words, points, base, step, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'amending', ?)`,
      )
      .run(a.id, a.cardId, n, a.words, JSON.stringify(a.points), a.base, now());
    return this.getAmendment(a.id)!;
  }

  getAmendment(id: string): AmendmentRow | undefined {
    const r = this.db.prepare("SELECT * FROM amendments WHERE id = ?").get(id);
    return r ? toAmendment(r) : undefined;
  }

  /**
   * The card's amendments, oldest first: the current start's, or with `all` every start's. Numbers keep counting
   * across starts (insertAmendment counts them all).
   */
  amendmentsFor(cardId: string, opts: AllRows = {}): AmendmentRow[] {
    const rows = opts.all
      ? this.db.prepare("SELECT * FROM amendments WHERE card_id = ? ORDER BY n").all(cardId)
      : this.db.prepare(`SELECT * FROM amendments WHERE card_id = ? AND created_at > ${CUT} ORDER BY n`).all(cardId, cardId);
    return (rows as any[]).map(toAmendment);
  }

  updateAmendment(
    id: string,
    patch: Partial<Pick<AmendmentRow, "step" | "takenOver" | "summary" | "review" | "reason" | "skippedHash" | "signedOff" | "reviewed">>,
  ): void {
    const cols: Record<string, string> = {
      step: "step", takenOver: "taken_over", summary: "summary", review: "review", reason: "reason",
      skippedHash: "skipped_hash", signedOff: "signed_off", reviewed: "reviewed",
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, value] of Object.entries(patch)) {
      sets.push(`${cols[key]} = ?`);
      values.push(typeof value === "boolean" ? (value ? 1 : 0) : value);
    }
    if (sets.length) this.db.prepare(`UPDATE amendments SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
  }

  // ---------- sessions ----------

  /**
   * A new session row. Its `cwd` is the card's worktree path, taken in the same INSERT, so no caller can forget it: the
   * first turn runs there, and Claude Code files the transcript under it.
   */
  insertSession(s: { id: string; cardId: string; lane: Lane; role: string; kind: string; label?: string | null }): void {
    this.db
      .prepare(
        `INSERT INTO sessions (id, card_id, lane, role, kind, started_at, label, cwd)
         VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT worktree_path FROM cards WHERE id = ?))`,
      )
      .run(s.id, s.cardId, s.lane, s.role, s.kind, now(), s.label ?? null, s.cardId);
  }

  /** Every session of a card, in the order they started: refine and setup can start in the same millisecond. */
  sessionsFor(cardId: string): SessionRow[] {
    return (this.db.prepare("SELECT * FROM sessions WHERE card_id = ? ORDER BY started_at, rowid").all(cardId) as any[])
      .map(toSession);
  }

  /**
   * The card's session in a lane with a role (one per card per lane and role), the newest if there are several. Only
   * the current start's: a card started again after a Park never finds an earlier start's session.
   */
  getSessionFor(cardId: string, lane: Lane, role: string): SessionRow | undefined {
    const r = this.db
      .prepare(
        `SELECT * FROM sessions WHERE card_id = ? AND lane = ? AND role = ? AND started_at > ${CUT}
         ORDER BY started_at DESC, rowid DESC LIMIT 1`,
      )
      .get(cardId, lane, role, cardId);
    return r ? toSession(r) : undefined;
  }

  getSession(id: string): SessionRow | undefined {
    const r = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    return r ? toSession(r) : undefined;
  }

  listRunningSessions(): SessionRow[] {
    return (this.db.prepare("SELECT * FROM sessions WHERE turn_running = 1").all() as any[]).map(toSession);
  }

  /** The sessions whose turn hit the limit and waits to run again once it lifts, the oldest hit first. */
  sessionsRetryingOnLift(): SessionRow[] {
    return (this.db.prepare("SELECT * FROM sessions WHERE retry_on_lift IS NOT NULL ORDER BY retry_on_lift, rowid")
      .all() as any[]).map(toSession);
  }

  updateSession(
    id: string,
    patch: {
      turnRunning?: boolean; existsYet?: boolean; lastMessage?: string | null; retryOnLift?: string | null; backNote?: string | null;
    },
  ): void {
    if (patch.backNote !== undefined)
      this.db.prepare("UPDATE sessions SET back_note = ? WHERE id = ?").run(patch.backNote, id);
    if (patch.turnRunning !== undefined)
      this.db.prepare("UPDATE sessions SET turn_running = ? WHERE id = ?").run(patch.turnRunning ? 1 : 0, id);
    if (patch.existsYet !== undefined)
      this.db.prepare("UPDATE sessions SET exists_yet = ? WHERE id = ?").run(patch.existsYet ? 1 : 0, id);
    if (patch.lastMessage !== undefined)
      this.db.prepare("UPDATE sessions SET last_message = ? WHERE id = ?").run(patch.lastMessage, id);
    if (patch.retryOnLift !== undefined)
      this.db.prepare("UPDATE sessions SET retry_on_lift = ? WHERE id = ?").run(patch.retryOnLift, id);
  }

  // ---------- turns (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md) ----------

  /**
   * A new turn of a session, numbered after its earlier ones. Returns it. Its visit is the card's open one, taken in the
   * same INSERT, so a turn always counts in the lane the card was in when it started.
   */
  insertTurn(sessionId: string, origin: TurnOrigin, label: string | null): TurnRow {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO turns (id, session_id, n, started_at, origin, label, visit_id)
         VALUES (?, ?, (SELECT COALESCE(MAX(n), 0) + 1 FROM turns WHERE session_id = ?), ?, ?, ?,
           (SELECT v.id FROM lane_visits v JOIN sessions s ON s.card_id = v.card_id
             WHERE s.id = ? AND v.left_at IS NULL ORDER BY v.entered_at DESC, v.rowid DESC LIMIT 1))`,
      )
      .run(id, sessionId, sessionId, now(), origin, label, sessionId);
    return toTurn(this.db.prepare("SELECT * FROM turns WHERE id = ?").get(id));
  }

  /**
   * Ends a turn with how it ended, what it used and how long its test runs took; null usage or test time means not
   * recorded. A turn whose row is gone (its card deleted) is no error.
   */
  endTurn(id: string, outcome: string, usage: TurnUsage | null, testMs: number | null = null): void {
    this.db
      .prepare("UPDATE turns SET ended_at = ?, outcome = ?, usage = ?, test_ms = ? WHERE id = ? AND ended_at IS NULL")
      .run(now(), outcome, usage ? JSON.stringify(usage) : null, testMs === null ? null : Math.round(testMs), id);
  }

  /** Every turn of every session of the card, oldest first. */
  turnsForCard(cardId: string): TurnRow[] {
    return (this.db
      .prepare(
        `SELECT t.* FROM turns t JOIN sessions s ON s.id = t.session_id
         WHERE s.card_id = ? ORDER BY t.started_at, t.rowid`,
      )
      .all(cardId) as any[]).map(toTurn);
  }

  // ---------- The Stats page: every card outside the bin, every start (see StatsSessionRow) ----------

  /** Every card session. */
  statsSessions(): StatsSessionRow[] {
    return (this.db.prepare(
      `SELECT s.id, s.card_id, c.project_id, s.role, s.lane, s.started_at,
         (SELECT MIN(v.entered_at) FROM lane_visits v WHERE v.card_id = s.card_id) AS first_visit_at
       FROM sessions s JOIN cards c ON c.id = s.card_id JOIN projects p ON p.id = c.project_id
       WHERE c.binned IS NULL ORDER BY s.started_at, s.rowid`,
    ).all() as any[]).map((r) => ({
      id: r.id, cardId: r.card_id, projectId: r.project_id, role: r.role, lane: r.lane, startedAt: r.started_at,
      firstVisitAt: r.first_visit_at ?? null,
    }));
  }

  /** Every turn of every card session, oldest first. */
  statsTurns(): StatsTurnRow[] {
    return (this.db.prepare(
      `SELECT t.session_id, t.started_at, t.ended_at, t.outcome, t.label, t.usage, t.test_ms FROM turns t
       JOIN sessions s ON s.id = t.session_id JOIN cards c ON c.id = s.card_id JOIN projects p ON p.id = c.project_id
       WHERE c.binned IS NULL ORDER BY t.started_at, t.rowid`,
    ).all() as any[]).map((r) => ({
      sessionId: r.session_id, startedAt: r.started_at, endedAt: r.ended_at ?? null, outcome: r.outcome ?? null,
      label: r.label ?? null, usage: r.usage ? JSON.parse(r.usage) : null, testMs: r.test_ms ?? null,
    }));
  }

  /** Every card event of the given types, oldest first, with its data parsed. */
  statsEvents(types: string[]): StatsEventRow[] {
    if (types.length === 0) return [];
    return (this.db.prepare(
      `SELECT e.card_id, c.project_id, e.type, e.at, e.data FROM events e
       JOIN cards c ON c.id = e.card_id JOIN projects p ON p.id = c.project_id
       WHERE c.binned IS NULL AND e.type IN (${types.map(() => "?").join(", ")}) ORDER BY e.at, e.rowid`,
    ).all(...types) as any[]).map((r) => ({
      cardId: r.card_id, projectId: r.project_id, type: r.type, at: r.at, data: JSON.parse(r.data),
    }));
  }

  /** Every spec issue found in Check, oldest first. */
  statsIssues(): StatsIssueRow[] {
    return (this.db.prepare(
      `SELECT i.*, c.project_id FROM issues i
       JOIN cards c ON c.id = i.card_id JOIN projects p ON p.id = c.project_id
       WHERE c.binned IS NULL AND i.found_in = 'check' ORDER BY i.created_at, i.rowid`,
    ).all() as any[]).map((r) => ({ ...toIssue(r), cardId: r.card_id, projectId: r.project_id, createdAt: r.created_at }));
  }

  /** Every amendment's points, by its id: an older Send back's reading. */
  statsAmendments(): Map<string, SendBackPoint[]> {
    const rows = this.db.prepare(
      `SELECT a.id, a.points FROM amendments a
       JOIN cards c ON c.id = a.card_id JOIN projects p ON p.id = c.project_id WHERE c.binned IS NULL`,
    ).all() as { id: string; points: string }[];
    return new Map(rows.map((r) => [r.id, JSON.parse(r.points) as SendBackPoint[]]));
  }

  /**
   * The hive's own Spec notes that start "The review found": the blind review's notes. GLOB, since LIKE ignores case.
   */
  statsReviewNotes(): StatsNoteRow[] {
    return (this.db.prepare(
      `SELECT e.card_id, c.project_id, e.at, json_extract(e.data, '$.text') AS text FROM events e
       JOIN cards c ON c.id = e.card_id JOIN projects p ON p.id = c.project_id
       WHERE c.binned IS NULL AND e.type = 'chat' AND json_extract(e.data, '$.from') = 'hive'
         AND json_extract(e.data, '$.lane') = 'spec' AND json_extract(e.data, '$.text') GLOB 'The review found*'
       ORDER BY e.at, e.rowid`,
    ).all() as any[]).map((r) => ({ cardId: r.card_id, projectId: r.project_id, at: r.at, text: r.text }));
  }

  /** The session's newest turn, if it has any. */
  lastTurnFor(sessionId: string): TurnRow | undefined {
    const r = this.db.prepare("SELECT * FROM turns WHERE session_id = ? ORDER BY n DESC LIMIT 1").get(sessionId);
    return r ? toTurn(r) : undefined;
  }

  /** The session's turns, oldest first. */
  turnsFor(sessionId: string): TurnRow[] {
    return (this.db.prepare("SELECT * FROM turns WHERE session_id = ? ORDER BY n").all(sessionId) as any[]).map(toTurn);
  }

  /** Ends every turn that has no end yet: at startup, no turn is live. Returns how many it ended. */
  endOpenTurns(outcome: string): number {
    return this.db.prepare("UPDATE turns SET ended_at = ?, outcome = ? WHERE ended_at IS NULL").run(now(), outcome).changes;
  }

  // ---------- pending items ----------

  insertPending(p: { item: PendingItem; cardId: string; sessionId: string }): void {
    const { id, kind, ...payload } = p.item;
    this.db
      .prepare("INSERT INTO pending_items (id, card_id, session_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, p.cardId, p.sessionId, kind, JSON.stringify(payload), now());
  }

  getPending(id: string): PendingRow | undefined {
    const r = this.db.prepare("SELECT * FROM pending_items WHERE id = ?").get(id);
    return r ? toPending(r) : undefined;
  }

  /** The card's unanswered item, if any. */
  openPendingFor(cardId: string): PendingRow | undefined {
    const r = this.db
      .prepare("SELECT * FROM pending_items WHERE card_id = ? AND answer IS NULL ORDER BY created_at DESC LIMIT 1")
      .get(cardId);
    return r ? toPending(r) : undefined;
  }

  /**
   * The card's answered questions and permissions in its current start, oldest first, each with the answer as stored:
   * what an earlier spec writer was told carries over to the next (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
   */
  answeredPendingFor(cardId: string): (PendingRow & { answer: unknown })[] {
    const rows = this.db
      .prepare(`SELECT * FROM pending_items WHERE card_id = ? AND answer IS NOT NULL AND created_at > ${CUT} ORDER BY created_at, rowid`)
      .all(cardId, cardId) as any[];
    return rows.map((r) => ({ ...toPending(r), answer: JSON.parse(r.answer) }));
  }

  /** Stamps a question `talking`: Chat about this in an ask-again lane, the row left open. */
  setPendingTalking(id: string): void {
    this.db.prepare("UPDATE pending_items SET talking = 1 WHERE id = ?").run(id);
  }

  setPendingAnswer(id: string, answer: unknown): void {
    this.db.prepare("UPDATE pending_items SET answer = ? WHERE id = ?").run(JSON.stringify(answer), id);
  }

  /**
   * Closes every unanswered item of the card with `{ withdrawn: true }`, as a withdrawn question is, and returns the
   * items it closed, oldest first (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, One transaction).
   */
  withdrawOpenPending(cardId: string): PendingRow[] {
    const open = (this.db
      .prepare("SELECT * FROM pending_items WHERE card_id = ? AND answer IS NULL ORDER BY created_at, rowid")
      .all(cardId) as any[]).map(toPending);
    for (const p of open) this.setPendingAnswer(p.id, { withdrawn: true });
    return open;
  }

  // ---------- events ----------

  /**
   * The `landed` events at or after `cutoffIso` whose card is in Done and not in the bin, oldest first: what the notifier
   * reads as "landed on main" waits (docs/specs/2026-12-25-notification-when-a-card-lands-on-main.md). The commit is the
   * event's, else the card's own `landed.commit`; served by the `events_type` index.
   */
  landedSince(cutoffIso: string): LandedEventRow[] {
    const rows = this.db.prepare(
      `SELECT e.card_id AS card_id, c.project_id AS project_id, c.title AS title, e.at AS at, e.data AS data, c.landed AS landed
         FROM events e JOIN cards c ON c.id = e.card_id
        WHERE e.type = 'landed' AND e.at >= ? AND c.lane = 'done' AND c.binned IS NULL
        ORDER BY e.at, e.rowid`,
    ).all(cutoffIso) as { card_id: string; project_id: string; title: string; at: string; data: string; landed: string | null }[];
    const commitOf = (json: string | null): string => {
      try {
        const c = (JSON.parse(json ?? "null") as { commit?: unknown } | null)?.commit;
        return typeof c === "string" ? c : "";
      } catch {
        return "";
      }
    };
    return rows.map((r) => ({
      cardId: r.card_id, projectId: r.project_id, title: r.title, at: r.at, commit: commitOf(r.data) || commitOf(r.landed),
    }));
  }

  addEvent(cardId: string, type: string, data: unknown, id: string, at: string = now()): void {
    this.db
      .prepare("INSERT INTO events (id, card_id, at, type, data) VALUES (?, ?, ?, ?, ?)")
      .run(id, cardId, at, type, JSON.stringify(data));
  }

  /**
   * One lane's chat as stored: messages, the hive's notes and error lines, oldest first. Rows the first slice wrote
   * carry no lane and count as Refine's.
   */
  chatFor(cardId: string, lane: Lane): ChatItem[] {
    return this.chatsByLane(cardId, [lane])[lane] ?? [];
  }

  /**
   * The chat of each of `lanes` that has any, read in one pass over the card's history: the current start's, or with
   * `all` every start's. The Ideas lane's chat is never cut, since it's the idea's and not a start's.
   */
  chatsByLane(cardId: string, lanes: Lane[], opts: AllRows = {}): Partial<Record<Lane, ChatItem[]>> {
    const wanted = new Set<Lane>(lanes);
    const rows = (opts.all
      ? this.db
        .prepare("SELECT * FROM events WHERE card_id = ? AND type IN ('chat', 'error') ORDER BY at, rowid")
        .all(cardId)
      : this.db
        .prepare(
          `SELECT * FROM events WHERE card_id = ? AND type IN ('chat', 'error')
             AND (json_extract(data, '$.lane') = 'ideas' OR at > ${CUT}) ORDER BY at, rowid`,
        )
        .all(cardId, cardId)) as any[];
    const chats: Partial<Record<Lane, ChatItem[]>> = {};
    for (const r of rows) {
      const d = JSON.parse(r.data);
      const lane: Lane = d.lane ?? "refine";
      if (!wanted.has(lane)) continue;
      const item: ChatItem =
        r.type === "chat"
          ? {
            kind: "message", id: r.id, at: r.at, from: d.from, text: d.text,
            // A card session's "Made an idea" note links to its card (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
            ...(typeof d.cardId === "string" ? { cardId: d.cardId } : {}),
          }
          : { kind: "error", id: r.id, at: r.at, message: d.message, actions: errorActions(d), ...storedWait(d) };
      (chats[lane] ??= []).push(item);
    }
    return chats;
  }

  /** A card's events of the given types, oldest first, with their data parsed: the current start's, or with `all` every one. */
  eventsOf(cardId: string, types: string[], opts: AllRows = {}): { type: string; at: string; data: any }[] {
    if (types.length === 0) return [];
    const cut = opts.all ? "" : ` AND at > ${CUT}`;
    const rows = this.db
      .prepare(
        `SELECT type, at, data FROM events WHERE card_id = ? AND type IN (${types.map(() => "?").join(", ")})${cut} ` +
          "ORDER BY at, rowid",
      )
      .all(cardId, ...types, ...(opts.all ? [] : [cardId])) as { type: string; at: string; data: string }[];
    return rows.map((r) => ({ type: r.type, at: r.at, data: JSON.parse(r.data) }));
  }

  /** The last item in a lane's chat, in the current start. */
  lastChatItem(cardId: string, lane: Lane): ChatItem | undefined {
    return this.chatFor(cardId, lane).at(-1);
  }

  /** How many times each parked card was parked, from its `park` events; a card never parked isn't in the map. */
  parkCounts(): Map<string, number> {
    const rows = this.db.prepare("SELECT card_id, COUNT(*) AS n FROM events WHERE type = 'park' GROUP BY card_id")
      .all() as { card_id: string; n: number }[];
    return new Map(rows.map((r) => [r.card_id, r.n]));
  }

  /** How many times the card was parked: 0 for a card never parked. */
  parkCount(cardId: string): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM events WHERE card_id = ? AND type = 'park'").get(cardId) as { n: number };
    return r.n;
  }

  // ---------- spec issues and decisions ----------

  /** Runs `fn` in one SQLite transaction: all of its writes land, or none do. */
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  /** A new issue, open for the spec keeper; returns its id. */
  addIssue(cardId: string, issue: Pick<SpecIssue, "foundIn" | "where" | "problem" | "guess">): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO issues (id, card_id, found_in, spec_section, problem, guess, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
      )
      .run(id, cardId, issue.foundIn, issue.where, issue.problem, issue.guess, now());
    return id;
  }

  /** The card's spec issues, oldest first: the current start's, or with `all` every start's. */
  issuesFor(cardId: string, opts: AllRows = {}): SpecIssue[] {
    const rows = opts.all
      ? this.db.prepare("SELECT * FROM issues WHERE card_id = ? ORDER BY created_at, rowid").all(cardId)
      : this.db.prepare(`SELECT * FROM issues WHERE card_id = ? AND created_at > ${CUT} ORDER BY created_at, rowid`)
        .all(cardId, cardId);
    return (rows as any[]).map(toIssue);
  }

  /** The keeper's judgment of an issue, the status it leads to, and how many repeats its chain has had. */
  judgeIssue(id: string, judgment: IssueJudgment, status: IssueStatus, flips: number): void {
    this.db
      .prepare(
        `UPDATE issues SET verdict = ?, level = ?, reason = ?, recommendation = ?, repeats = ?, plain = ?, status = ?,
         flips = ? WHERE id = ?`,
      )
      .run(
        judgment.verdict, judgment.level, judgment.reason, judgment.recommendation, judgment.repeats,
        judgment.plain ? JSON.stringify(judgment.plain) : null, status, flips, id,
      );
  }

  setIssueStatus(ids: string[], status: IssueStatus): void {
    const set = this.db.prepare("UPDATE issues SET status = ? WHERE id = ?");
    for (const id of ids) set.run(status, id);
  }

  answerIssue(id: string, answer: IssueAnswer, status: IssueStatus): void {
    this.db.prepare("UPDATE issues SET answer = ?, status = ? WHERE id = ?").run(JSON.stringify(answer), status, id);
  }

  /** How many repeats the chain an issue belongs to has had: 0 for an issue that repeats nothing. */
  flipsOf(id: string): number {
    const r = this.db.prepare("SELECT flips FROM issues WHERE id = ?").get(id) as { flips: number } | undefined;
    return r?.flips ?? 0;
  }

  addDecision(cardId: string, decision: Omit<Decision, "id">, sessionId: string | null): void {
    this.db
      .prepare(
        `INSERT INTO decisions (id, card_id, lane, what, alternative, session_id, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(randomUUID(), cardId, decision.lane, decision.what, decision.alternative, sessionId, decision.source, now());
  }

  /** The decisions made without you in the current start, oldest first. */
  decisionsFor(cardId: string): Decision[] {
    return (
      this.db.prepare(`SELECT * FROM decisions WHERE card_id = ? AND created_at > ${CUT} ORDER BY created_at, rowid`)
        .all(cardId, cardId) as any[]
    ).map((r) => ({ id: r.id, lane: r.lane, what: r.what, alternative: r.alternative, source: r.source }));
  }

  // ---------- project chats ----------

  insertChat(c: { id: string; projectId: string; title: string; sessionId: string }): void {
    const at = now();
    this.db
      .prepare(
        `INSERT INTO chats (id, project_id, title, session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(c.id, c.projectId, c.title, c.sessionId, at, at);
  }

  getChat(id: string): ChatRow | undefined {
    const r = this.db.prepare("SELECT * FROM chats WHERE id = ?").get(id);
    return r ? toChat(r) : undefined;
  }

  /** Every chat, or one project's, the most recently active first. */
  listChats(projectId?: string): ChatRow[] {
    const rows = projectId === undefined
      ? this.db.prepare("SELECT * FROM chats ORDER BY updated_at DESC, rowid DESC").all()
      : this.db.prepare("SELECT * FROM chats WHERE project_id = ? ORDER BY updated_at DESC, rowid DESC").all(projectId);
    return (rows as any[]).map(toChat);
  }

  updateChat(
    id: string,
    patch: Partial<Pick<ChatRow,
      "existsYet" | "turnRunning" | "lastMessage" | "retryOnLift" | "pending" | "draft" | "updatedAt">>,
  ): void {
    const cols: Record<string, string> = {
      existsYet: "exists_yet", turnRunning: "turn_running", lastMessage: "last_message", retryOnLift: "retry_on_lift",
      pending: "pending", draft: "draft", updatedAt: "updated_at",
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, value] of Object.entries(patch)) {
      const col = cols[key];
      if (!col) continue;
      if (key === "pending") {
        // Stamped on null → item only, so a replaced question keeps its first time; cleared with the question.
        sets.push("pending_since = CASE WHEN ? IS NULL THEN NULL WHEN pending IS NULL THEN ? ELSE pending_since END");
        values.push(value ? 1 : null, now());
      }
      sets.push(`${col} = ?`);
      if (key === "pending" || key === "draft") values.push(value ? JSON.stringify(value) : null);
      else if (key === "existsYet" || key === "turnRunning") values.push(value ? 1 : 0);
      else values.push(value);
    }
    if (sets.length === 0) return;
    this.db.prepare(`UPDATE chats SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
  }

  /** A chat row: a message or an error line. It moves the chat's `updated_at`, so the list's order follows the talk. */
  addChatEvent(chatId: string, type: "chat" | "error", data: unknown, id: string, at: string = now()): void {
    this.db
      .prepare("INSERT INTO chat_events (id, chat_id, at, type, data) VALUES (?, ?, ?, ?, ?)")
      .run(id, chatId, at, type, JSON.stringify(data));
    this.db.prepare("UPDATE chats SET updated_at = ? WHERE id = ?").run(at, chatId);
  }

  /** A chat's messages, notes and error lines, oldest first, in the shape of a card's lane chat. */
  chatItems(chatId: string): ChatItem[] {
    const rows = this.db
      .prepare("SELECT * FROM chat_events WHERE chat_id = ? ORDER BY at, rowid")
      .all(chatId) as any[];
    return rows.map((r): ChatItem => {
      const d = JSON.parse(r.data);
      return r.type === "chat"
        ? {
            kind: "message", id: r.id, at: r.at, from: d.from, text: d.text, ...(typeof d.cardId === "string" ? { cardId: d.cardId } : {}),
            ...(Array.isArray(d.files) && d.files.length ? { files: d.files.filter((f: unknown) => typeof f === "string") } : {}),
          }
        : { kind: "error", id: r.id, at: r.at, message: d.message, actions: [] };
    });
  }

  /**
   * The scratch files a turn made or changed, written onto its last reply at the turn's end, inside the row's `data`
   * (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Files per reply). False when the row is gone.
   */
  setChatEventFiles(id: string, files: string[]): boolean {
    const row = this.db.prepare("SELECT data FROM chat_events WHERE id = ? AND type = 'chat'").get(id) as { data: string } | undefined;
    if (!row) return false;
    const data = JSON.parse(row.data);
    this.db.prepare("UPDATE chat_events SET data = ? WHERE id = ?").run(JSON.stringify({ ...data, files }), id);
    return true;
  }

  /** The cards made from a chat, oldest first, binned ones left out. */
  cardsFromChat(chatId: string): CardRow[] {
    return (this.db.prepare(`SELECT * FROM cards WHERE chat_id = ?${unbinned(undefined, "AND")} ORDER BY created_at, rowid`)
      .all(chatId) as any[]).map(toCard);
  }

  /**
   * Deletes a chat in one transaction: its rows, then the chat, then the link from the cards made from it. Those cards
   * keep their copy of the chat, with images of their own. Returns the ids of the chat's images, for the caller to
   * unlink once this has committed.
   */
  deleteChat(id: string): string[] {
    return this.transaction(() => {
      const images = this.deleteImagesOf("chat", id);
      this.db.prepare("DELETE FROM chat_events WHERE chat_id = ?").run(id);
      this.db.prepare("DELETE FROM chats WHERE id = ?").run(id);
      this.db.prepare("UPDATE cards SET chat_id = NULL WHERE chat_id = ?").run(id);
      return images;
    });
  }

  // ---------- images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Storing) ----------

  /** A new image, or an attached file with its `file` name, pending until a send claims it. */
  insertImage(id: string, mediaType: string, bytes: number, file?: AttachedFileFields, extra?: ImageExtraFields): void {
    this.db
      .prepare(
        "INSERT INTO images (id, owner_kind, owner_id, media_type, bytes, created_at, name, inline, original_type, original_bytes, shrunk) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, mediaType, bytes, now(), file?.name ?? null, inlineColumn(file), ...extraColumns(extra));
  }

  /** A new image or file owned from the start: a clone for a chat's copy on a card. */
  insertOwnedImage(
    id: string, owner: ImageOwner, mediaType: string, bytes: number, file?: AttachedFileFields, extra?: ImageExtraFields,
  ): void {
    this.db
      .prepare(
        "INSERT INTO images (id, owner_kind, owner_id, media_type, bytes, created_at, name, inline, original_type, original_bytes, shrunk) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, owner.kind, owner.id, mediaType, bytes, now(), file?.name ?? null, inlineColumn(file), ...extraColumns(extra));
  }

  getImage(id: string): ImageRow | null {
    const r = this.db.prepare("SELECT * FROM images WHERE id = ?").get(id) as any;
    return r
      ? {
          id: r.id, owner: r.owner_kind ? { kind: r.owner_kind, id: r.owner_id } : null, mediaType: r.media_type,
          bytes: r.bytes, createdAt: r.created_at, name: r.name ?? null,
          inline: r.inline === null || r.inline === undefined ? null : r.inline === 1,
          original: r.original_type ? { mediaType: r.original_type, bytes: r.original_bytes } : null,
          shrunk: r.shrunk === 1,
        }
      : null;
  }

  /**
   * Forgets the originals of the owner's images: their original columns go null and `shrunk` is set. Returns each
   * image's id and its original's type, for the caller to unlink the files.
   */
  dropImageOriginals(owner: ImageOwner): { id: string; originalType: string }[] {
    return this.transaction(() => {
      const rows = this.db
        .prepare("SELECT id, original_type FROM images WHERE owner_kind = ? AND owner_id = ? AND original_type IS NOT NULL")
        .all(owner.kind, owner.id) as { id: string; original_type: string }[];
      const clear = this.db.prepare("UPDATE images SET original_type = NULL, original_bytes = NULL, shrunk = 1 WHERE id = ?");
      for (const r of rows) clear.run(r.id);
      return rows.map((r) => ({ id: r.id, originalType: r.original_type }));
    });
  }

  /** Gives a pending image its owner. */
  setImageOwner(id: string, owner: ImageOwner): void {
    this.db.prepare("UPDATE images SET owner_kind = ?, owner_id = ? WHERE id = ?").run(owner.kind, owner.id, id);
  }

  /** Deletes the owner's image rows; returns their ids, for the caller to unlink once the transaction commits. */
  deleteImagesOf(kind: ImageOwner["kind"], ownerId: string): string[] {
    const rows = this.db
      .prepare("SELECT id FROM images WHERE owner_kind = ? AND owner_id = ?")
      .all(kind, ownerId) as { id: string }[];
    this.db.prepare("DELETE FROM images WHERE owner_kind = ? AND owner_id = ?").run(kind, ownerId);
    return rows.map((r) => r.id);
  }

  /** Deletes the pending images made before `before` (an ISO time); returns their ids. */
  deletePendingImages(before: string): string[] {
    return this.transaction(() => {
      const rows = this.db
        .prepare("SELECT id FROM images WHERE owner_kind IS NULL AND created_at < ?")
        .all(before) as { id: string }[];
      this.db.prepare("DELETE FROM images WHERE owner_kind IS NULL AND created_at < ?").run(before);
      return rows.map((r) => r.id);
    });
  }

  /** Deletes one image's row while it's still pending; true when it did. */
  deletePendingImage(id: string): boolean {
    return this.db.prepare("DELETE FROM images WHERE id = ? AND owner_kind IS NULL").run(id).changes > 0;
  }

  /** Every image id there is a row for. */
  imageIds(): Set<string> {
    return new Set((this.db.prepare("SELECT id FROM images").all() as { id: string }[]).map((r) => r.id));
  }
}

/** Who an image belongs to: a card, or a project chat. */
export interface ImageOwner {
  kind: "card" | "chat";
  id: string;
}

export interface ImageRow {
  id: string;
  /** Null while the image is pending: uploaded, not yet sent. */
  owner: ImageOwner | null;
  mediaType: string;
  bytes: number;
  createdAt: string;
  /** An attached file's stored name; null for an image. */
  name: string | null;
  /** A PDF's check: true when it may go to a session inline; null for anything but a PDF. */
  inline: boolean | null;
  /** The image's unshrunk original, kept beside the picture; null when there's none. */
  original: { mediaType: string; bytes: number } | null;
  /** The picture is a shrunk copy and no original was kept, or it was dropped at landing. */
  shrunk: boolean;
}

/** What an image's row may hold beyond its picture. */
export interface ImageExtraFields {
  original?: { mediaType: string; bytes: number } | null;
  shrunk?: boolean;
}

function extraColumns(extra: ImageExtraFields | undefined): [string | null, number | null, number | null] {
  return [extra?.original?.mediaType ?? null, extra?.original?.bytes ?? null, extra?.shrunk ? 1 : null];
}

/** What a file's row holds beyond an image's. */
export interface AttachedFileFields {
  name: string;
  inline?: boolean | null;
}

function inlineColumn(file: AttachedFileFields | undefined): number | null {
  return file?.inline === undefined || file.inline === null ? null : file.inline ? 1 : 0;
}

function toChat(r: any): ChatRow {
  return {
    id: r.id, projectId: r.project_id, title: r.title, sessionId: r.session_id, existsYet: !!r.exists_yet,
    turnRunning: !!r.turn_running, lastMessage: r.last_message ?? null, retryOnLift: r.retry_on_lift ?? null,
    pending: r.pending ? JSON.parse(r.pending) : null, pendingSince: r.pending_since ?? null,
    draft: r.draft ? toDraft(JSON.parse(r.draft)) : null, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

/** A stored draft; one from before Make it phases has no kind and no phases, and reads as an idea's. */
function toDraft(d: any): IdeaDraft {
  return { ...d, kind: d.kind === "phases" ? "phases" : "idea", phases: Array.isArray(d.phases) ? d.phases : [] };
}

function toProject(r: any): ProjectRow {
  return {
    id: r.id, name: r.name, path: r.path, trustWarning: !!r.trust_warning, color: r.color,
    notifyOff: parseNotifyOff(r.notify_off), icon: parseProjectIcon(r.icon),
  };
}

/** A project's notify_off: a JSON array of strings; null, or anything else, reads as none. */
function parseNotifyOff(stored: unknown): string[] {
  if (typeof stored !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function toIssue(r: any): SpecIssue {
  return {
    id: r.id, foundIn: r.found_in, where: r.spec_section, problem: r.problem, guess: r.guess,
    status: r.status ?? "open",
    judgment: r.verdict
      ? {
          verdict: r.verdict, level: r.level, reason: r.reason ?? "", recommendation: r.recommendation ?? "",
          repeats: r.repeats ?? null, plain: r.plain ? JSON.parse(r.plain) : null,
        }
      : null,
    answer: r.answer ? JSON.parse(r.answer) : null,
  };
}

/**
 * A Check round as stored: one from before the tester has no `tester`, read as null, and one from before small bugs
 * has no `smallBugs`, read as none.
 */
export function checkRound<T extends Omit<CheckRound, "tester" | "smallBugs"> & { tester?: unknown; smallBugs?: Bug[] }>(
  round: T,
): T & { tester: CheckRound["tester"]; smallBugs: Bug[] } {
  return { ...round, smallBugs: round.smallBugs ?? [], tester: testerOf(round.tester) };
}

/** The Check round under way as stored: a reviewer's part from before small bugs has none. */
function checkRunOf(stored: CheckRun): CheckRun {
  return stored.reviewer ? { ...stored, reviewer: { ...stored.reviewer, smallBugs: stored.reviewer.smallBugs ?? [] } } : stored;
}

/** A round's tester part as stored, or null for a round from before the tester; one stored without `issues` has none. */
export function testerOf(stored: unknown): TesterRound | null {
  if (!stored || typeof stored !== "object") return null;
  const tester = stored as TesterRound;
  return { ...tester, issues: tester.issues ?? [] };
}

function toCard(r: any): CardRow {
  return {
    id: r.id, projectId: r.project_id, title: r.title, ideaTitle: r.idea_title, ideaText: r.idea_text, lane: r.lane, state: r.state,
    branch: r.branch, worktreePath: r.worktree_path, brief: r.brief ? JSON.parse(r.brief) : null,
    moveError: r.move_error, specPath: r.spec_path ?? null, reviewedSpecHash: r.reviewed_spec_hash ?? null,
    reviewApplying: !!r.review_applying, signoffAfterReview: !!r.signoff_after_review,
    signoffAfterAnswers: !!r.signoff_after_answers, plan: r.plan ? JSON.parse(r.plan) : null,
    build: r.build ? JSON.parse(r.build) : null, check: r.check_round ? checkRound(JSON.parse(r.check_round)) : null,
    checkRun: r.check_run ? checkRunOf(JSON.parse(r.check_run)) : null,
    setup: r.setup ? JSON.parse(r.setup) : null, port: r.port ?? null, feedback: r.feedback ?? null,
    appStopped: !!r.app_stopped, landing: r.landing ? JSON.parse(r.landing) : null,
    landed: r.landed ? JSON.parse(r.landed) : null, shipAfterCheck: !!r.ship_after_check,
    checklist: r.checklist ? JSON.parse(r.checklist) : null,
    judging: r.judging ? JSON.parse(r.judging) : null, keeperFixes: r.keeper_fixes ? JSON.parse(r.keeper_fixes) : null,
    keeperRounds: r.keeper_rounds ?? 0, blockJudged: !!r.block_judged, mockup: r.mockup ? JSON.parse(r.mockup) : null,
    sendBack: r.send_back ? JSON.parse(r.send_back) : null, amendment: r.amendment ?? null,
    chatId: r.chat_id ?? null, waitingSince: r.waiting_since ?? r.created_at, createdAt: r.created_at, queueTicket: r.queue_ticket ?? null,
    waiting: r.waiting ? JSON.parse(r.waiting) : null, turnStatus: r.turn_status ? JSON.parse(r.turn_status) : null,
    waitsFor: r.waits_for ?? null, parkedAt: r.parked_at ?? null,
    // A seed from before SeedRun.lane and SeedRun.changed ran in Try it.
    seed: r.seed ? { lane: "tryit", changed: [], ...JSON.parse(r.seed) } : null,
    smallBugsSent: r.small_bugs_sent ? JSON.parse(r.small_bugs_sent) : [], paused: !!r.paused,
    pauseBeforePlanner: !!r.pause_before_planner,
    skippedTryIt: r.skipped_try_it ? JSON.parse(r.skipped_try_it) : null, movedOn: r.moved_on ?? null,
    binned: r.binned ? JSON.parse(r.binned) : null,
  };
}

/** The clause that leaves binned cards out, unless the reader asked for them. */
function unbinned(opts: CardReadOptions | undefined, join: "WHERE" | "AND"): string {
  return opts?.binned ? "" : ` ${join} binned IS NULL`;
}

function toAmendment(r: any): AmendmentRow {
  return {
    id: r.id, cardId: r.card_id, n: r.n, words: r.words, points: JSON.parse(r.points), base: r.base, step: r.step,
    takenOver: !!r.taken_over, summary: r.summary ?? null, review: r.review === null || r.review === undefined ? null : !!r.review,
    reason: r.reason ?? null, skippedHash: r.skipped_hash ?? null, signedOff: r.signed_off ?? null, reviewed: !!r.reviewed,
  };
}

/** Error rows the first slice wrote have `retryable`; later ones list their actions. */
/**
 * A plan's wait as stored on its error event, `{ missing, cardId }`, with the card unresolved: its id, and title and lane
 * null. The hive resolves it through `parkWaitTarget` where it builds the card's chat and Home's last line
 * (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, The wait line). Nothing for any other error line.
 */
function storedWait(d: { wait?: { missing?: unknown; cardId?: unknown } }): Pick<Extract<ChatItem, { kind: "error" }>, "wait"> {
  const wait = d.wait;
  if (!wait || typeof wait.missing !== "string") return {};
  const cardId = typeof wait.cardId === "string" ? wait.cardId : null;
  return { wait: { missing: wait.missing, card: cardId ? { id: cardId, title: null, lane: null } : null } };
}

function errorActions(d: { actions?: ErrorAction[]; retryable?: boolean }): ErrorAction[] {
  if (Array.isArray(d.actions)) return d.actions;
  return d.retryable ? ["retry"] : [];
}

function toSession(r: any): SessionRow {
  return {
    id: r.id, cardId: r.card_id, lane: r.lane, role: r.role, kind: r.kind, startedAt: r.started_at,
    turnRunning: !!r.turn_running, existsYet: !!r.exists_yet, lastMessage: r.last_message,
    cwd: r.cwd ?? null, label: r.label ?? null, retryOnLift: r.retry_on_lift ?? null, backNote: r.back_note ?? null,
  };
}

function toTurn(r: any): TurnRow {
  return {
    id: r.id, sessionId: r.session_id, n: r.n, startedAt: r.started_at, endedAt: r.ended_at, origin: r.origin,
    label: r.label, outcome: r.outcome, visitId: r.visit_id ?? null, usage: r.usage ? JSON.parse(r.usage) : null,
  };
}

function toVisit(r: any): VisitRow {
  return {
    id: r.id, cardId: r.card_id, lane: r.lane, n: r.n, enteredAt: r.entered_at, leftAt: r.left_at ?? null,
    amendmentId: r.amendment_id ?? null, outcome: r.outcome ?? null,
  };
}

function toPending(r: any): PendingRow {
  return {
    id: r.id, cardId: r.card_id, sessionId: r.session_id,
    item: { id: r.id, kind: r.kind, ...JSON.parse(r.payload), ...(r.talking ? { talking: true } : {}) } as PendingItem,
    answered: r.answer !== null,
  };
}

export function projectSummary(p: ProjectRow): ProjectSummary {
  return {
    id: p.id, name: p.name, path: p.path, trustWarning: p.trustWarning, color: p.color, notifyOff: p.notifyOff,
    icon: p.icon,
  };
}
