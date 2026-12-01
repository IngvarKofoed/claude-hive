// A card's lane history, GET /api/cards/:id/visits (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md): every
// visit to a lane, oldest first, with its times, what sent it back, and what it produced. The backend's visitHistory()
// builds it from rows the hive already stores; the History page only draws it.
import type {
  AmendmentInfo, Brief, Bug, BuildRound, ChatItem, CheckRecord, FileChange, IssueLevel, IssueVerdict, Landed, Lane,
  MockupInfo, Plan,
} from "./index";

/**
 * When the card was in the lane:
 * - `recorded`: a visit with its own times; `leftAt` is null while the card is there.
 * - `since-recording`: an older card's first recorded visit, the one the hive opened when it started recording visits.
 *   The card came in before `enteredAt`, so "Came in before …" and "Stayed at least …".
 * - `unrecorded`: an entry from before visits were recorded, with no times at all.
 */
export type VisitTimes =
  | { kind: "recorded"; enteredAt: string; leftAt: string | null }
  | { kind: "since-recording"; enteredAt: string; leftAt: string | null }
  | { kind: "unrecorded" };

/**
 * What sent a visit back: the visit before it is in a later lane in board order. Read from that earlier visit's own
 * rows; nothing is stored when the card moves.
 * - `bugs`: the earlier visit is Check, and its last round has bugs. Short: "From Check: 2 bugs".
 * - `feedback`: the earlier visit is Try it, and it has your feedback. Short: "From Try it: your feedback".
 * - `other`: anything else. Short: "From Ship". The detail is the earlier visit's last chat line, the note or error
 *   that said why; null when it has none.
 */
export type VisitCause =
  | { from: Lane; kind: "bugs"; short: string; detail: { round: number; bugs: Bug[] } }
  | { from: Lane; kind: "feedback"; short: string; detail: { words: string; amendment: AmendmentInfo | null } }
  | { from: Lane; kind: "other"; short: string; detail: { line: ChatItem | null } };

/** One session's turns in a visit: its own, or one kind of turn that rode in it ("Spec keeper · batch"). */
export interface VisitSession {
  sessionId: string;
  /** The session's role: "developer", "spec-writer", … */
  role: string;
  /** The session's own lane. */
  lane: Lane;
  /** The session's own label: "round 2", "review 1", "Amendment 1 review"; null for most. */
  sessionLabel: string | null;
  /** The label of the turns that rode in the session ("Spec keeper · batch"); null for its own turns. */
  ride: string | null;
  /**
   * The session's turn numbers, the first and last of these turns in the visit. Null for a session from before turns
   * were recorded, which only an unrecorded entry lists.
   */
  firstTurn: number | null;
  lastTurn: number | null;
}

/**
 * The spec a Spec visit left:
 * - `copy`: the hive's copy, written at sign-off. `at` is when it was written; `commit` is null.
 * - `git`: no copy, read from the card's branch at the last commit before the visit ended. `at` is the commit's time.
 * - `gone`: no copy, and the branch is gone or has no such commit. `text`, `at` and `commit` are null; `path` is where
 *   the spec landed on main.
 */
export interface VisitSpec {
  source: "copy" | "git" | "gone";
  /** Relative to the worktree, as on main: docs/specs/…md. */
  path: string;
  text: string | null;
  at: string | null;
  commit: string | null;
}

/** A spec keeper's judgment made in the visit, beside the issue it judged. */
export interface VisitJudgment {
  issueId: string;
  /** The issue's spec section and problem; empty when the issue is gone. */
  where: string;
  problem: string;
  verdict: IssueVerdict;
  level: IssueLevel;
  reason: string;
}

/** One piece of your Try it feedback, with the amendment it opened, if it did. */
export interface VisitFeedback {
  text: string;
  amendment: AmendmentInfo | null;
}

/** The commit the card landed as, with when: the time of its `landed` row, or null when the hive kept none. */
export type VisitLanded = Landed & { at: string | null };

/**
 * What a visit produced, by lane (the spec's table, "What each lane's visit produced"). Lists are oldest first. An
 * unrecorded entry holds everything its lane wrote before visits were recorded.
 */
export type VisitArtifact =
  | { lane: "ideas"; title: string; text: string }
  | { lane: "refine"; brief: Brief }
  | { lane: "mockup"; mockup: MockupInfo; hasWorktree: boolean }
  | { lane: "spec"; spec: VisitSpec }
  | { lane: "plan"; plans: Plan[] }
  /** `files` only on the card's newest build round, when it's in this visit; `blocking` is the keeper's judgment of a blocked build. */
  | { lane: "build"; rounds: BuildRound[]; files: FileChange[] | null; blocking: VisitJudgment[] }
  | { lane: "check"; rounds: CheckRecord[]; judged: VisitJudgment[] }
  | { lane: "tryit"; feedback: VisitFeedback[]; accepted: boolean }
  | { lane: "ship"; landed: VisitLanded }
  | { lane: "done"; landed: VisitLanded };

/** One visit to a lane, or one lane's entry from before visits were recorded. */
export interface VisitEntry {
  /** The visit's id, or `before-<lane>` for an unrecorded entry. */
  id: string;
  lane: Lane;
  /** The visit's own n, 1, 2… per lane: its round on the Tokens page. Null for an unrecorded entry. */
  n: number | null;
  times: VisitTimes;
  /** The open amendment's number when the visit began, for its "Amendment n" chip. */
  amendment: number | null;
  /** The visit the card is in now: it gets the card's badge. */
  current: boolean;
  /** Null for a visit that wasn't sent back, and always for an unrecorded entry. */
  cause: VisitCause | null;
  /** Sessions with turns in the visit, in the order of their first turn there. */
  sessions: VisitSession[];
  /** The visit's chat lines, oldest first. */
  chat: ChatItem[];
  /** What the visit produced; null when it produced nothing (yet). */
  artifact: VisitArtifact | null;
}

/** GET /api/cards/:id/visits: unrecorded entries first, in board order, then the recorded visits, oldest first. */
export interface CardVisits {
  visits: VisitEntry[];
}

/** The Tokens page's anchor for a visit's round: `build-2`, or `spec-before` for an unrecorded entry. */
export function visitRoundAnchor(visit: Pick<VisitEntry, "lane" | "n">): string {
  return `${visit.lane}-${visit.n ?? "before"}`;
}
