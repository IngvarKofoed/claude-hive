// Card moves are plain code (docs/architecture/card-moves.md). Every lane the hive moves a card to is decided
// here, from what you did or from the fields of a role's report, never by reading prose.
import type {
  Bug, CheckRound, IssueLevel, IssueVerdict, Lane, SendBackPoint, SetupReport, StartCommand,
} from "@hive/shared";
import { openStart } from "./forYou";

/** Dragging a card on the board: only Ideas → Refine so far. */
export function canMove(from: Lane, to: Lane): boolean {
  return from === "ideas" && to === "refine";
}

/** What you did on the card page that moves a card. */
export type CardAction =
  | "good" | "skip-mockup" | "signoff" | "back-to-spec" | "back-to-build" | "move-on" | "feedback" | "accept" | "back-to-tryit"
  | "park" | "back-to-refine" | "back-to-mockup";

/** The lanes Park sends a card back to Ideas from (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md). */
const PARK_LANES: ReadonlySet<Lane> = new Set<Lane>(["refine", "mockup", "spec", "plan", "build", "check", "tryit"]);

/** The lane a card goes to when you act on it, or null when that action doesn't move a card from this lane. */
export function laneAfter(from: Lane, action: CardAction): Lane | null {
  switch (action) {
    case "good":
      // Refine's Good goes on to Mockup, and Mockup's Good (keep or don't keep) to Spec
      // (docs/specs/2026-11-28-mockup-lane-and-designer-role.md)
      return from === "refine" ? "mockup" : from === "mockup" ? "spec" : null;
    case "skip-mockup":
      // Refine's "Good · skip to Spec", when there's nothing to show
      return from === "refine" ? "spec" : null;
    case "signoff":
      return from === "spec" ? "plan" : null;
    case "back-to-spec":
      // A blocked plan or build, or a severe issue the spec keeper stopped the card on in Check
      // (docs/specs/2026-11-28-spec-keeper.md, After the batch), or a Send back whose pick failed, from Try it
      // (docs/specs/2026-11-28-try-it-send-back.md)
      return from === "plan" || from === "build" || from === "check" || from === "tryit" ? "spec" : null;
    case "back-to-build":
      // One more round for a card that Check stopped (docs/specs/2026-11-27-check-lane-reviewer.md), a landing whose
      // tests failed on the squash (docs/specs/2026-11-27-ship-lane.md), or a Send back whose pick failed
      return from === "check" || from === "ship" || from === "tryit" ? "build" : null;
    case "move-on":
      // Try it as built, for a card that Check stopped or couldn't review. This only says Move on is legal from Check:
      // the hive's own move goes to Ship for a card that skips Try it, as `pastCheck` says
      // (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md).
      return from === "check" ? "tryit" : null;
    case "feedback":
      // Send back: your words from Try it go to Build or Spec, as laneAfterSendBack picks (or you, after a failed
      // pick). This only says Try it is where they're sent from (docs/specs/2026-11-28-try-it-send-back.md).
      return from === "tryit" ? "build" : null;
    case "accept":
      return from === "tryit" ? "ship" : null;
    case "back-to-tryit":
      // Out of Ship, until Ship is built
      return from === "ship" ? "tryit" : null;
    case "back-to-refine":
      // One step back before the card's first sign-off, keeping the brief and chats
      // (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md)
      return from === "mockup" || from === "spec" ? "refine" : null;
    case "back-to-mockup":
      return from === "spec" ? "mockup" : null;
    case "park":
      // Park: back to Ideas from Refine through Try it, never from Ship (Back to Try it first) or Done
      return PARK_LANES.has(from) ? "ideas" : null;
  }
}

/**
 * Where your Send back goes, from the spec keeper's reading of it: Spec if any point changes the spec, which makes an
 * amendment; otherwise Build. Mixed feedback goes to the earliest lane, and its bugs travel with the amendment
 * (docs/specs/2026-11-28-try-it-send-back.md, The keeper reads, code picks).
 */
export function laneAfterSendBack(points: readonly Pick<SendBackPoint, "kind">[]): "build" | "spec" {
  return points.some((p) => p.kind === "spec") ? "spec" : "build";
}

/** Where the planner's report leaves the card: a done plan moves it to Build; anything else keeps it in Plan. */
export function laneAfterPlan(report: "done" | "blocked" | "waiting" | "missing"): Lane {
  return report === "done" ? "build" : "plan";
}

/**
 * Where a done plan with no steps leaves the card (docs/changelog/2026-12-05-amendment-with-nothing-to-build.md).
 * Outside an amendment it's no plan, and the card stays in Plan. An amendment's goes straight back to Try it while
 * nothing would reach the developer: every point of your feedback is `spec` (none `bug`, and not none at all), no
 * keeper fixes are held, and no tracked file but the spec changed since the amendment's base (`changed` is null when git
 * couldn't tell, which counts as changed). Otherwise it goes to Build like any plan.
 */
export function laneAfterEmptyPlan(
  amendment: { points: readonly SendBackPoint[]; heldFixes: number; changed: readonly string[] | null } | null,
): Lane {
  if (!amendment) return "plan";
  const { points, heldFixes, changed } = amendment;
  const onlySpec = points.length > 0 && points.every((p) => p.kind === "spec");
  return onlySpec && heldFixes === 0 && changed !== null && changed.length === 0 ? "tryit" : "build";
}

/**
 * Where the developer's report leaves the card: a done report moves it to Check; anything else keeps it in Build. A
 * `done` report while a merge of main is still unfinished doesn't count as done.
 */
export function laneAfterBuild(report: "done" | "blocked" | "missing", mergeUnfinished = false): Lane {
  return report === "done" && !mergeUnfinished ? "check" : "build";
}

/** Check rounds that run without you: round 1's bugs go back to Build on their own; later rounds' bugs stop the card. */
export const CHECK_ROUNDS = 2;

/**
 * Where the landing leaves the card: Done once the commit is on main, Build on a conflict with main, Ship otherwise
 * (a failing test, a refused push, a cut-off landing), waiting for Retry.
 */
export function laneAfterLanding(result: "landed" | "conflict" | "stopped"): Lane {
  return result === "landed" ? "done" : result === "conflict" ? "build" : "ship";
}

/**
 * Where a card past Check goes, Try it or Ship, and whether that's because it skips Try it
 * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md, Where Check sends the card). `skipped` is the
 * spec's Nothing to try reason, for a card that hasn't entered Try it since its last start; `toShip` is also true for a
 * card Ship sent back. Move on clears `shipAfterCheck` first, so only the spec's line takes a moved-on card to Ship.
 */
export function pastCheck(input: {
  shipAfterCheck: boolean;
  nothingToTry: string | null;
  triedThisStart: boolean;
}): { toShip: boolean; skipped: string | null } {
  const skipped = input.nothingToTry !== null && !input.triedThisStart ? input.nothingToTry : null;
  return { toShip: input.shipAfterCheck || skipped !== null, skipped };
}

/**
 * Where the reviewer's report leaves the card. A `done` report without bugs moves it to Try it, or to Ship when
 * `toShip` (`pastCheck`: Ship sent it back, or it skips Try it); with bugs, it goes back to Build while the round is
 * under the limit, and otherwise stays in Check for you. A `blocked` or missing report keeps it in Check, and so does a
 * round without bugs while spec issues are open: the spec keeper judges them first
 * (docs/specs/2026-11-28-spec-keeper.md, The batch).
 */
export function laneAfterCheck(
  report: "done" | "blocked" | "missing", bugs: number, round: number, toShip = false, openIssues = 0,
): Lane {
  if (report !== "done") return "check";
  if (bugs === 0 && openIssues > 0) return "check";
  // A card Ship sent back goes straight back to Ship, with no second Try it (docs/specs/2026-11-27-ship-lane.md), and
  // so does one that skips Try it. The spec keeper's questions are asked in Check, so none waits here
  // (docs/specs/2026-11-28-keeper-questions-in-check.md).
  if (bugs === 0) return toShip ? "ship" : "tryit";
  return round < CHECK_ROUNDS ? "build" : "check";
}

// ---------- Check's tester (docs/specs/2026-12-02-tester-in-check-for-web-apps.md) ----------

/**
 * Whether a Check round gets a tester, and why not, in the spec's order (A round, step 2):
 * - `setup-failed`: the setup failed or never ran, so no session, and every bullet is `cant-verify` with `reason`;
 * - `no-page`: the setup has no entry to open, so the round is the reviewer alone;
 * - `nothing-to-check`: no How-to-verify bullets and no kept mockup with pages;
 * - `run`: everything else, with the entry to open.
 * A setup that's still running isn't a plan: the caller waits for it, as Build does, and its end starts the tester.
 */
export type TesterPlan =
  | { kind: "setup-failed" | "no-page" | "nothing-to-check"; reason: string }
  | { kind: "run"; open: StartCommand };

export function testerPlan(input: { setup: SetupReport | null; bullets: string[]; mockupPages: string[] }): TesterPlan {
  const { setup, bullets, mockupPages } = input;
  if (!setup || setup.status !== "done") {
    const why = setup?.status === "running" ? "The worktree's setup hasn't finished."
      : setup?.reason ? `The worktree's setup failed: ${setup.reason}`
      : setup ? "The worktree's setup failed." : "The worktree was never set up.";
    return { kind: "setup-failed", reason: why };
  }
  const open = openStart(setup.start);
  if (!open) return { kind: "no-page", reason: "The worktree's setup has no page to open, so the reviewer checks alone." };
  if (bullets.length === 0 && mockupPages.length === 0) {
    return { kind: "nothing-to-check", reason: "The spec has no How-to-verify bullets, and there's no kept mockup to compare." };
  }
  return { kind: "run", open };
}

// ---------- Try it's seeder (docs/specs/2026-12-03-test-data-for-try-it.md) ----------

/**
 * Whether the seeder runs as a card enters Try it, or why not, first match winning (When the seeder runs):
 * - `setup-failed`: the setup failed or never ran;
 * - `no-page`: the setup has no entry to open, which says nothing in the chat (`note` null);
 * - `outside`: the app keeps its data outside the worktree;
 * - `no-data`: the app keeps no data;
 * - `data-unknown`: a setup from before the hive tracked where the data lives;
 * - `run`: everything else, with the entry to open.
 * `reason` is what Test data shows after "None prepared: ", and `note` the chat's line. A setup that's still running
 * isn't a plan: the caller waits for it, and its end opens Try it.
 */
export type SeederPlan =
  | { kind: "setup-failed" | "no-page" | "outside" | "no-data" | "data-unknown"; reason: string; note: string | null }
  | { kind: "run"; open: StartCommand };

export function seederPlan(input: { setup: SetupReport | null; projectName: string }): SeederPlan {
  const { setup, projectName } = input;
  const none = (kind: Exclude<SeederPlan["kind"], "run">, reason: string, note = true): SeederPlan =>
    ({ kind, reason, note: note ? `No test data: ${reason}` : null });
  if (!setup || setup.status !== "done") return none("setup-failed", "the worktree's setup didn't finish.");
  const open = openStart(setup.start);
  if (!open) return none("no-page", "the app has no page to open.", false);
  const data = setup.data ?? null;
  if (data?.kind === "outside") {
    return none("outside", `${projectName} keeps its data in ${data.where.trim() || "a place outside the worktree"}, ` +
      "outside the worktree, so the seeder didn't run.");
  }
  if (data?.kind === "none") return none("no-data", "the app keeps no data.");
  if (!data) {
    return none("data-unknown", "this worktree was set up before the hive tracked where the app keeps its data. " +
      "Prepare it again, then Prepare test data again.");
  }
  return { kind: "run", open };
}

/** The last lines of a process's output a bug carries. */
const BUG_OUTPUT_LINES = 20;

/**
 * Every bug of a Check round, as everything downstream counts them (Check's way on): the reviewer's, then one per
 * How-to-verify bullet the tester failed, then one per app process that didn't come up. A refused process is a setup
 * problem, not a bug, and is never in `tester.app`.
 */
export function roundBugs(check: CheckRound): Bug[] {
  const tester = check.tester ?? null;
  const fails = (tester?.bullets ?? []).filter((b) => b.result === "fail").map((b): Bug => ({
    where: `How to verify ${b.n}`,
    problem: `${b.text.trim()}\nThe tester: ${b.evidence.trim()}`,
  }));
  const app = (tester?.app ?? []).map((a): Bug => {
    const output = a.output.slice(-BUG_OUTPUT_LINES);
    return {
      where: `The app: ${a.what}`,
      problem: output.length ? `${a.reason}\nIts last output:\n${output.join("\n")}` : a.reason,
    };
  });
  return [...check.bugs, ...fails, ...app];
}

// ---------- the spec keeper (docs/specs/2026-11-28-spec-keeper.md) ----------

/** Keeper fix rounds since sign-off that run without you; after them, code fixes come to you as questions. */
export const KEEPER_FIX_ROUNDS = 2;

/** What becomes of one judged issue from a batch. */
export type IssueFate = "spec-fixed" | "no-change" | "fix" | "waits" | "severe";

/**
 * The fate of a judged issue (After the batch). A repeat always comes to you; a minor code fix goes to the developer
 * only in a `batch` turn while fix rounds are left.
 */
export function fateOf(
  judgment: { verdict: IssueVerdict; level: IssueLevel; repeats: string | null },
  turn: "batch" | "as-built",
  fixRoundsUsed: number,
): IssueFate {
  if (judgment.level === "severe") return "severe";
  if (judgment.repeats || judgment.level === "changes-signoff") return "waits";
  if (judgment.verdict === "spec-wrong") return "spec-fixed";
  if (judgment.verdict === "no-change") return "no-change";
  return turn === "batch" && fixRoundsUsed < KEEPER_FIX_ROUNDS ? "fix" : "waits";
}

/** What a judged batch does with the card: `ask` keeps it in Check while its questions wait for you. */
export type AfterJudging = "check" | "ask" | "build" | "tryit" | "ship";

/**
 * Where a judged batch leaves the card, first match winning: a severe issue stops it in Check; an issue that waits for
 * you keeps it in Check and asks, the batch's code fixes waiting for your answers; a code fix sends it to Build;
 * otherwise Try it, or Ship when `toShip` (`pastCheck`: Ship sent it back, or it skips Try it)
 * (docs/specs/2026-11-28-keeper-questions-in-check.md).
 */
export function laneAfterJudging(fates: IssueFate[], toShip: boolean): AfterJudging {
  if (fates.includes("severe")) return "check";
  if (fates.includes("waits")) return "ask";
  if (fates.includes("fix")) return "build";
  return toShip ? "ship" : "tryit";
}

/**
 * Where your answers to the spec keeper's questions send the card once they're settled: Build when any answer asks for
 * a code change or the batch had code fixes of its own; otherwise Try it, or Ship when `toShip` (`pastCheck`: Ship sent
 * it back, or it skips Try it) (docs/specs/2026-11-28-keeper-questions-in-check.md, After your answers).
 */
export function laneAfterAnswers(held: boolean, batchFixes: boolean, toShip: boolean): "build" | "tryit" | "ship" {
  if (held || batchFixes) return "build";
  return toShip ? "ship" : "tryit";
}

/** What follows the keeper's judgment of a blocked build's reason (A blocked build), first row that matches. */
export type AfterBlocking = "stop" | "fall-back" | "ask" | "spec-fixed" | "carry-on";

export function afterBlocking(judgment: { verdict: IssueVerdict; level: IssueLevel; repeats: string | null }): AfterBlocking {
  if (judgment.level === "severe") return "stop";
  if (judgment.verdict === "no-change") return "fall-back";
  if (judgment.level === "changes-signoff" || judgment.repeats) return "ask";
  return judgment.verdict === "spec-wrong" ? "spec-fixed" : "carry-on";
}
