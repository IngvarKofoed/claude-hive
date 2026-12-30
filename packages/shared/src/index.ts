// Types the backend and frontend both use: API bodies, event-stream messages and the brief.
// A change here lands in backend and frontend in the same change (packages/shared/CLAUDE.md).

export { APP_VERSION, APP_COMMIT } from "./version";
export * from "./laneActions";
export * from "./projectChat";
export * from "./notifications";
export * from "./prices";
export * from "./usageLimit";
export * from "./visits";
export * from "./rulebook";
export * from "./specChapters";
export * from "./waits";
export * from "./projectOrder";
export * from "./park";
export * from "./files";
export * from "./images";
export * from "./commands";
export * from "./projectIcons";
export * from "./stats";
export * from "./machine";
export * from "./backendName";
export * from "./desktop";
export * from "./scratch";
export * from "./update";
export * from "./load";
import type { ErrorAction, LaneActionState } from "./laneActions";
import type { ChainEntry, WaitLink } from "./waits";
import type { SettingsResponse } from "./notifications";
import type { ProjectIcon } from "./projectIcons";
import type { HostOs } from "./machine";
import type { AppNote } from "./desktop";

// ---------- Lanes ----------

export type Lane =
  | "ideas"
  | "refine"
  | "mockup"
  | "spec"
  | "plan"
  | "build"
  | "check"
  | "tryit"
  | "ship"
  | "done";

export interface LaneInfo {
  id: Lane;
  name: string;
  /** Who works in the lane, as the board's lane header shows it. */
  who: string;
  /** Lanes where you're in the conversation; the rest run hands off. */
  withYou: boolean;
}

/** The ten lanes, in board order (docs/CONCEPT.md, The Board). */
export const LANES: readonly LaneInfo[] = [
  { id: "ideas", name: "Ideas", who: "you", withYou: true },
  { id: "refine", name: "Refine", who: "you ⇄ product owner", withYou: true },
  { id: "mockup", name: "Mockup", who: "you ⇄ designer", withYou: true },
  { id: "spec", name: "Spec", who: "spec writer, then you", withYou: true },
  { id: "plan", name: "Plan", who: "planner", withYou: false },
  { id: "build", name: "Build", who: "developer", withYou: false },
  { id: "check", name: "Check", who: "reviewer, tester", withYou: false },
  { id: "tryit", name: "Try it", who: "you", withYou: true },
  { id: "ship", name: "Ship", who: "the hive", withYou: false },
  { id: "done", name: "Done", who: "", withYou: false },
];

/**
 * The lanes before `current` in board order: the ones a card has finished, as far as the hive can tell. There are no
 * lane-visit records, so order is the only signal (docs/specs/2026-11-27-card-lane-artifacts.md).
 */
export function lanesBefore(current: Lane): Lane[] {
  const index = LANES.findIndex((l) => l.id === current);
  return LANES.slice(0, Math.max(index, 0)).map((l) => l.id);
}

// ---------- The brief ----------

/** The product owner's brief, written through the hive's write_brief tool. */
export interface Brief {
  title: string;
  problem: string;
  whoItsFor: string;
  whatDoneLooksLike: string[];
  outOfScope: string[];
  openPoints: string[];
}

// ---------- The mockup ----------

/** What the designer last named with set_mockup (docs/specs/2026-11-28-mockup-lane-and-designer-role.md). */
export type MockupRef =
  /** The page to open, relative to the worktree: "docs/mockups/<card>/index.html". */
  | { kind: "pages"; page: string }
  /** A Claude Design mockup, or any https page you pasted. */
  | { kind: "link"; url: string };

/** The card's mockup, once it has entered Mockup. */
export interface MockupInfo {
  /** "docs/mockups/<card>", relative to the worktree. */
  folder: string;
  /** What the designer last named with set_mockup. */
  current: MockupRef | null;
  /** Your choice at Good; null while the card is in Mockup. */
  kept: boolean | null;
  /** The folder's files, relative to it, read now; [] once the folder or worktree is gone. */
  files: string[];
}

// ---------- The spec and the plan ----------

/**
 * Where the spec stands with the review gate (docs/specs/2026-11-26-spec-lane-review-gate.md):
 * none: no review yet · running: the blind reviewer is reading · applying: the spec writer is applying its findings ·
 * unfinished: the review turn ended without finishing (Retry re-sends the findings) ·
 * fresh: the file is the reviewed text, so Sign off is enabled · stale: the file changed since the review ·
 * skipped: an amendment's spec writer chose no review, and the file is the text it vouched for, so Sign off is enabled
 * (docs/specs/2026-11-28-try-it-send-back.md).
 */
export type ReviewState = "none" | "running" | "applying" | "unfinished" | "fresh" | "stale" | "skipped";

export interface SpecInfo {
  /** Relative to the card's worktree, e.g. docs/specs/2026-11-26-printer-font-size.md. */
  path: string;
  /** The file's text as it is on disk; null until the spec writer has written it. */
  text: string | null;
  review: ReviewState;
  /**
   * A Review & sign off request is set for the current review: if it asks you nothing, the card signs off and goes to
   * Plan by itself (docs/specs/2026-11-29-review-sign-off.md). Every review start writes it; a question, a Stop or a
   * failure clears it.
   */
  signoffAfterReview: boolean;
  /**
   * Why the request is set: you answered the review's question with Send & sign off, rather than pressing Review &
   * sign off. It picks the sign-off note and the Review bar's wording, and is read only while `signoffAfterReview` is
   * set; every review start writes it false (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md).
   */
  signoffAfterAnswers: boolean;
}

export interface PlanStep {
  title: string;
  detail: string;
  /** The name of the chunk that does this step. */
  chunk: string;
  /** How the step is checked. */
  check: string;
}

export interface PlanChunk {
  name: string;
  /** The files (or globs) this chunk owns. */
  owns: string[];
  model: string;
}

/** The planner's build plan: the part of its report the board keeps on the card. */
export interface Plan {
  steps: PlanStep[];
  chunks: PlanChunk[];
  tests: string[];
}

// ---------- The build ----------

/** Where the developer departed from the plan, and why. */
export interface Departure {
  step: string;
  what: string;
  why: string;
}

/** A file changed on the card's branch against main. Null line counts mean a binary file. */
export interface FileChange {
  path: string;
  added: number | null;
  removed: number | null;
}

/**
 * The developer's `done` report, as the board keeps it on the card (docs/specs/2026-11-26-build-lane-developer.md).
 * `files` is the whole branch against main, filled in once the hive's checkpoint is committed.
 */
export interface BuildReport {
  summary: string;
  departures: Departure[];
  files: FileChange[];
}

export type ChecklistStatus = "pending" | "in_progress" | "completed";

/**
 * One item of the developer's own task list, as its session keeps it through `TodoWrite` or `TaskCreate` /
 * `TaskUpdate` (docs/specs/2026-11-28-build-lane-checklist.md). `id` is the task's id from `TaskCreate`; `TodoWrite`
 * items have none.
 */
export interface ChecklistItem {
  id: string | null;
  text: string;
  status: ChecklistStatus;
}

/**
 * The spec keeper's verdict on an issue (docs/specs/2026-11-28-spec-keeper.md, The batch): the spec changes, the code
 * changes, or neither.
 */
export type IssueVerdict = "spec-wrong" | "code-wrong" | "no-change";

/** How far an issue reaches: the keeper settles it, it changes what you signed off, or it stops the card. */
export type IssueLevel = "minor" | "changes-signoff" | "severe";

/**
 * The spec keeper's judgment of one issue said again in plain words, for you (docs/specs/2026-11-29-readable-spec-keeper-
 * questions.md). `reason` and `recommendation` stay the developer's.
 */
export interface PlainIssue {
  /** What the issue is, in one line. */
  headline: string;
  /** What the spec says about it, or that it says nothing. */
  spec: string;
  /** What was built. */
  built: string;
  /** What the keeper recommends and why; for a `spec-wrong` / `minor` issue that isn't a repeat, what it did and why. */
  advice: string;
  /** What it means if the spec changes to fit the code: Keep it as built in Check, Change the spec on a blocked build. */
  specChanges: string;
  /** What it means if the code follows the spec: Change the code in Check, Keep the spec on a blocked build. */
  codeChanges: string;
}

/** The spec keeper's judgment of one issue. */
export interface IssueJudgment {
  verdict: IssueVerdict;
  level: IssueLevel;
  reason: string;
  /** For `changes-signoff` and `severe`: what the keeper would do. Empty for `minor`. */
  recommendation: string;
  /** The earlier issue on this card that this one repeats, if any. */
  repeats: string | null;
  /** The keeper's plain words for you; null for a judgment from before them, or one whose plain words were unusable. */
  plain: PlainIssue | null;
}

/**
 * Where an issue stands:
 * - `open`: no verdict yet; waiting for the spec keeper, or "Not judged" on a card moved on past a failed keeper turn;
 * - `spec-fixed`: the keeper changed the spec;
 * - `no-change`: neither the spec nor the code changes;
 * - `sent`: sent to the developer as a code fix, not yet verified by a passing Check round; `fixed` once it is;
 * - `judged`: judged in a batch that stopped on a severe issue, and not acted on yet;
 * - `severe`: the severe issue that stopped the card;
 * - `waiting`: waits for your answer;
 * - `held`: you answered Change the code (or in your own words); it goes to Build as soon as your answers move the card;
 * - `kept`: you answered Keep it as built (or Change the spec, for a blocked build); the spec changes to match;
 * - `settled`: closed by Back to Spec;
 * - `parked`: closed by Park, unsettled when the card went back to Ideas
 *   (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md).
 */
export type IssueStatus =
  | "open" | "spec-fixed" | "no-change" | "sent" | "fixed" | "judged" | "severe" | "waiting" | "held" | "kept" | "settled"
  | "parked";

/** Your answer to a spec keeper question about an issue. */
export interface IssueAnswer {
  /** `keep`: Keep it as built, or Change the spec; `change`: Change the code, or Keep the spec. */
  choice: "keep" | "change";
  /** Your own words, when you answered in them. */
  words: string | null;
}

/** A mismatch between spec and code, found while building or checking, and judged by the spec keeper. */
export interface SpecIssue {
  id: string;
  /** The lane the issue was found in. */
  foundIn: Lane;
  /** The spec's section. */
  where: string;
  problem: string;
  /** What was done instead. */
  guess: string;
  status: IssueStatus;
  /** The spec keeper's judgment, once it has judged the issue. */
  judgment: IssueJudgment | null;
  /** Your answer, once you've given one. */
  answer: IssueAnswer | null;
}

/** A decision made without you, listed so you can ask for it the other way in Try it. */
export interface Decision {
  id: string;
  lane: Lane;
  what: string;
  alternative: string;
  /** Who decided, e.g. "developer". */
  source: string;
}

// ---------- Check ----------

/** A bug Check's reviewer found: code that doesn't do what the spec clearly says, or is broken. */
export interface Bug {
  /** Where in the code, as `file:line`. */
  where: string;
  problem: string;
}

/**
 * The last finished Check round, as the board keeps it on the card (docs/specs/2026-11-27-check-lane-reviewer.md).
 * Bugs fail the round; no bugs moves the card on to Try it.
 */
export interface CheckRound {
  /** 1 for the first round since the last plan. */
  round: number;
  /** The reviewer's summary. */
  summary: string;
  /** The reviewer's bugs. The tester's fails and an app that didn't come up are bugs too: `roundBugs()` adds them. */
  bugs: Bug[];
  /**
   * The reviewer's small bugs: only in docs or tests, or on a rare path that loses nothing. They don't fail the round:
   * they go to the developer with the card's next entry to Build, and Try it lists them otherwise
   * (docs/changelog/2026-12-03-small-bugs-in-check.md). Empty on a round from before them.
   */
  smallBugs: Bug[];
  /** The tester's part of the round; null on a round from before the tester (docs/specs/2026-12-02-tester-in-check-for-web-apps.md). */
  tester: TesterRound | null;
}

/** One How-to-verify bullet as the tester checked it. `n` is the number the hive gave it, from 1. */
export interface BulletResult {
  n: number;
  /** The bullet's Markdown, as the hive read it from the spec. */
  text: string;
  result: "pass" | "fail" | "cant-verify";
  /** What the tester did and saw, in words; for a bullet it never checked, why. */
  evidence: string;
}

/**
 * The tester's part of a Check round (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
 * - `checked`: the tester ran and reported;
 * - `no-page`: the setup has no entry to open, so the round is the reviewer alone;
 * - `setup-failed`: the setup failed or never ran;
 * - `app-failed`: the entry to open didn't come up, or was refused;
 * - `didnt-finish`: Move on landed the round before the tester reported;
 * - `nothing-to-check`: no How-to-verify bullets and no kept mockup with pages.
 */
export interface TesterRound {
  outcome: "checked" | "no-page" | "setup-failed" | "app-failed" | "didnt-finish" | "nothing-to-check";
  /** Why it didn't run or finish; "" for `checked`. */
  reason: string;
  /** The tester's summary; "" when it didn't report. */
  summary: string;
  bullets: BulletResult[];
  /** What comparing the kept mockup's pages found; null without one, or when it didn't report. */
  mockup: string | null;
  /** The app's processes that didn't come up or were refused: what, why, and their last output lines. */
  app: { what: string; reason: string; output: string[] }[];
  /** What the tester changed in what's shared with your checkout, and whether it undid it. */
  shared: { what: string; undone: boolean }[];
  /**
   * The spec issues the tester reported in this round: a bullet that can't be carried out as written, a difference
   * from the kept mockup. The reviewer's are the round's own.
   */
  issues: ReportedIssue[];
}

/**
 * A Check round under way, while the reviewer's part waits for the tester's: stored on the card from the reviewer's
 * `done` report until the round lands, and cleared whenever the card leaves Check.
 */
export interface CheckRun {
  round: number;
  /** The reviewer's `done` report; null until it's in. */
  reviewer: { summary: string; bugs: Bug[]; smallBugs: Bug[]; issues: ReportedIssue[] } | null;
  /** The How-to-verify bullets as numbered for the tester, from 1; null until the tester's run starts. */
  bullets: string[] | null;
  /** The address of the app's entry the tester opens; null until the run starts. */
  url: string | null;
  /**
   * This round's seeder ended `ready`, before its tester (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md);
   * missing on a round from before the field, which reads as false.
   */
  seeded?: boolean;
}

// ---------- History ----------

/** A spec issue as a role reported it, before the hive gave it an id. */
export interface ReportedIssue {
  where: string;
  problem: string;
  /** What was done instead. */
  guess: string;
}

/** A decision made without you, as a role reported it. */
export interface ReportedDecision {
  what: string;
  alternative: string;
}

/** One Build round: the developer's `done` report as it came in. The files changed aren't part of it. */
export interface BuildRound {
  summary: string;
  departures: Departure[];
  issues: ReportedIssue[];
  decisions: ReportedDecision[];
}

/**
 * One finished Check round, with the spec issues the reviewer reported in it; the tester's are in `tester.issues`.
 * `round` is the chat's number.
 */
export interface CheckRecord extends CheckRound {
  issues: ReportedIssue[];
}

/** One point of your Try it feedback, as the spec keeper read it: a bug for Build, or a change to the spec. */
export interface SendBackPoint {
  what: string;
  kind: "bug" | "spec";
  why: string;
}

/**
 * A change to a signed-off spec, made from your Try it feedback: a numbered round the card carries through Spec, Plan,
 * Build, Check and Try it (docs/specs/2026-11-28-try-it-send-back.md).
 */
export interface AmendmentInfo {
  /** Amendment 1, 2, … on this card. */
  n: number;
  /** Your words from Try it. */
  words: string;
  /** How the spec keeper read them. */
  points: SendBackPoint[];
  /** What the spec writer changed; null until its amendment turn reports. */
  summary: string | null;
  /** Who signed it off; null while it's still in Spec. */
  signedOff: "auto" | "you" | null;
  /** A blind review read it before sign-off. */
  reviewed: boolean;
  /**
   * Sign off is yours: you wrote in its Spec chat, or pressed Back to Spec on it from a pause. Until then it signs off
   * on its own (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md, The review line).
   */
  takenOver: boolean;
}

/** One of Try it's rounds: a piece of your feedback, an amendment it started, or your acceptance. */
export type TryItRound =
  | { kind: "feedback"; text: string }
  | { kind: "amendment"; amendment: AmendmentInfo }
  | { kind: "accepted" };

/**
 * What the later lanes produced, newest round first, from the card's event rows
 * (docs/specs/2026-11-27-later-lane-artifacts.md).
 */
export interface CardHistory {
  plans: Plan[];
  builds: BuildRound[];
  checks: CheckRecord[];
  /** Your feedback, newest first, below one `accepted` when the card's last Try it row is an acceptance. */
  tryit: TryItRound[];
}

// ---------- Worktree setup ----------

/** One process of the card's app, as setup worked it out: a server the hive runs for Try it on the card's ports. */
export interface StartCommand {
  /** What it starts, e.g. "backend" or "the app". */
  what: string;
  /** Run with `sh -c` in `dir`. */
  command: string;
  /** The folder to run it in, relative to the worktree; "." for the root. Missing in setups made before it existed. */
  dir?: string;
  /** The one port of the card's block it listens on. Missing in setups made before it existed: read from `url`. */
  port?: number;
  /** The address to open, if it serves one. */
  url: string | null;
  /**
   * The process a person opens to try the app, e.g. the frontend (docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md).
   * Missing in setups made before it existed: For you then links to the last entry with a `url`.
   */
  open?: boolean;
}

/** One process of the card's app as the hive runs it in Try it (docs/specs/2026-11-27-try-it-runs-the-app.md). */
export interface AppProcess {
  what: string;
  port: number | null;
  url: string | null;
  state: "starting" | "running" | "stopped";
  /** Why it stopped, or why it couldn't start. */
  reason: string | null;
  /** The last lines of its output, stdout and stderr together. */
  output: string[];
  /**
   * The port other devices open it on: the hive's proxy at `port` + 1000, while the process starts or runs. Null when
   * it has none, with `deviceReason` saying why when the proxy couldn't listen
   * (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Try it apps from a device).
   */
  devicePort: number | null;
  /** "Can't open from other devices: port 6213 is taken on the Mac.", or null. */
  deviceReason: string | null;
}

/**
 * The card's worktree setup (docs/specs/2026-11-27-worktree-setup-and-try-it.md): the local files copied from your
 * checkout, the dependencies installed, and how to run the app and its tests on the card's own ports.
 */
export interface SetupReport {
  status: "running" | "done" | "failed";
  /** Why a failed setup didn't finish. */
  reason: string | null;
  /** The local files and folders the hive copied into the worktree. */
  copied: string[];
  /** The git-ignored entries that weren't copied: junk the code left out, and what the session didn't pick. */
  leftOut: string[];
  /** What was run to install dependencies. */
  installed: string;
  start: StartCommand[];
  /** How to run the tests. */
  test: string;
  /** What the worktree still shares with your checkout, e.g. a server database. */
  shared: string[];
  notes: string;
  /**
   * Where the app keeps its data, as setup reports it (docs/specs/2026-12-03-test-data-for-try-it.md); null for a setup
   * from before the field, or a report whose field was missing or malformed.
   */
  data: SetupData | null;
  /**
   * A fingerprint of the worktree's CLAUDE.md files as this setup started: when it differs at the end of Build, the
   * setup runs again. Null when git couldn't list them; missing on a setup from before the field.
   */
  instructions?: string | null;
  /**
   * The commit the worktree was on as this setup started: when the base a landing squashes onto has commits it lacks,
   * the setup runs again before the tests. Null when git couldn't say; missing on a setup from before the field, which
   * never counts as behind (docs/changelog/2026-12-24-ship-prepares-when-main-moved.md).
   */
  head?: string | null;
  /** While a setup runs again: the finished one it replaces, which stays if this one doesn't finish. */
  previous?: SetupReport;
}

/**
 * Where the app keeps its data: `worktree` (in the worktree's `.hive-data/`, or a git-ignored data file copied from the
 * checkout), `outside` (a server database, a container, a fixed path outside), or `none`. `where` is relative to the
 * worktree, or names the place outside.
 */
export interface SetupData {
  kind: "worktree" | "outside" | "none";
  where: string;
}

/**
 * The seeder's run, as the card keeps it (docs/specs/2026-12-03-test-data-for-try-it.md): running, ready, didn't finish,
 * or none prepared with why.
 */
export interface SeedRun {
  state: "running" | "ready" | "didnt-finish" | "none";
  /**
   * The lane it ran in: `check`, before the tester of the first round the reviewer passed, or `tryit`, as the card first
   * entered Try it (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md). A seed from before reads `tryit`.
   */
  lane: "check" | "tryit";
  /** Why it didn't finish, or why none was prepared; null while running and once ready. */
  reason: string | null;
  /** The seeder's summary; null until it reports. */
  summary: string | null;
  /** One line per thing it made: a `didnt-finish` run's are what it made before it stopped. */
  made: string[];
  /** Where the data is, relative to the worktree; null until it reports. */
  where: string | null;
  /** The project's rules for the seeder as they stood when it started. */
  rules: string[];
  startedAt: string | null;
  endedAt: string | null;
  /**
   * The files `git status --porcelain` listed after a Check seeder run, outside its data folder: the developer's message
   * on the card's next entry to Build lists them, then they're emptied. Empty otherwise.
   */
  changed: string[];
}

/** How many ports each card gets, starting at `CardDetail.port`. */
export const CARD_PORTS = 10;

/** 1 → "1st", 2 → "2nd", 11 → "11th", 22 → "22nd": the queue's places, in the backend's notes and the page's label. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const suffix = ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

// ---------- Ship ----------

/** The one commit a card landed as (docs/specs/2026-11-27-ship-lane.md). */
export interface Landed {
  commit: string;
  subject: string;
  /** What it landed on: "origin/main", or "main" in a project without a remote. */
  base: string;
  /** Pushed to origin. */
  remote: boolean;
  /** "updated", or why your checkout's main wasn't brought up to date. */
  checkout: string;
}

/** What Land on main would do now, for the Ship page (GET /api/cards/:id/ship). */
export interface ShipPlan {
  base: "origin/main" | "main";
  /** Uncommitted work in the card's worktree, as `git status --porcelain` lines. Blocks Land on main. */
  uncommitted: string[];
  /** Commits on your local main that origin/main lacks. Blocks Land on main. */
  unpushed: number;
  /** The test command that will run on the squash, or null. */
  tests: string | null;
  /** Why no tests will run, when `tests` is null. */
  noTestsReason: string | null;
  /** Without a remote: your checkout has main checked out with uncommitted changes, so main can't move yet. */
  checkoutBlocks: boolean;
  /**
   * The place in the project's queue Land on main would give the card now (docs/specs/2026-11-29-queue-land-on-main.md),
   * or null when it would land at once. Never a reason to grey Land on main.
   */
  wouldQueue: number | null;
  /**
   * What Ship's last line offers besides Retry and Back to Build, for Home's confirm row, which doesn't have the line.
   * Missing when it offers neither, and from an older hive.
   */
  offers?: ("prepare-and-land" | "commit-and-land")[];
}

// ---------- Board ----------

/** working: a turn is running. needs-you: it's your turn, or a question waits. */
export type CardState = "working" | "needs-you";

/**
 * The project palette, in assignment order (docs/specs/2026-11-28-project-colors-on-a-new-projects-page.md). The key
 * is what the project row stores; the value lives in the frontend's `--color-project-<key>` token.
 */
export const PROJECT_COLORS = [
  { id: "blue", name: "Blue" },
  { id: "orange", name: "Orange" },
  { id: "green", name: "Green" },
  { id: "purple", name: "Purple" },
  { id: "pink", name: "Pink" },
  { id: "teal", name: "Teal" },
  { id: "amber", name: "Amber" },
  { id: "slate", name: "Slate" },
] as const;

export type ProjectColor = (typeof PROJECT_COLORS)[number]["id"];

export interface ProjectSummary {
  id: string;
  name: string;
  path: string;
  /** The repo has a CLAUDE.md but Claude Code didn't load it: the folder isn't trusted. */
  trustWarning: boolean;
  /** One of PROJECT_COLORS' keys, picked when the project was added and changeable on the Projects page. */
  color: ProjectColor;
  /**
   * The ids of the devices whose notifications are off for this project's cards; empty means every device on
   * (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md).
   */
  notifyOff: string[];
  /**
   * The Lucide icon you picked on the Projects page, as the server stored it, drawn in the project's color wherever
   * its dot would show; null for none, and for a stored value that doesn't read (docs/specs/2026-12-15-icons-for-projects.md).
   */
  icon: ProjectIcon | null;
}

export interface CardSummary {
  id: string;
  projectId: string;
  title: string;
  lane: Lane;
  state: CardState;
  /** Why the last move failed (git's reason), shown on the tile. Null once a move succeeds. */
  moveError: string | null;
  /**
   * The card's place in its project's Land on main queue, 1 landing next; null when it isn't queued. Worked out from
   * the tickets each time a summary is built, never stored.
   */
  queuePlace: number | null;
  /**
   * The card waits for Claude's API (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md): `limit` while it
   * waits for the plan's usage limit to lift, named by `limitWords` and reset at `resetsAt` (null when unknown); `api`
   * while a passing API failure is tried again at `at`. Null otherwise, and while the retried turn runs.
   */
  waiting: CardWaiting;
  /**
   * What the lane's session said as its last turn ended, through `set_status`: its work is ready to move on, or it
   * waits for your reply (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md). Null when it said neither, while a
   * turn runs, once a question opens, and in a new lane.
   */
  turnStatus: TurnStatus | null;
  /**
   * The card this one waits for, as it is now (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md): an
   * idea's Start is refused while `stillWaits` says so. Kept after Start, so a card's page can say what it waited for.
   * Null when it names none.
   */
  waitsFor: WaitLink | null;
  /**
   * How many times the card was parked (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md): 0 for a card never
   * parked. Delete's question on a tile and the Ideas page names the old branch from it.
   */
  parkCount: number;
  /**
   * The card was signed off with Pause before the planner on and waits in Plan, with no planner started, until you press
   * Resume or Back to Spec (docs/specs/2026-12-03-pause-before-build.md). Cleared whenever the card changes lane.
   */
  paused: boolean;
  /**
   * Pause before the planner: the card's next sign-off, whichever it is, leaves it in Plan paused, and turns this off
   * (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md). Set in Spec with
   * PUT /api/cards/:id/pause-before-planner; cleared whenever the card changes lane.
   */
  pauseBeforePlanner: boolean;
  /**
   * The card went from Check straight to Ship because its spec says there's nothing to try
   * (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md). Set in the move into Ship, kept through trips
   * from Ship to Build and back and at Done, and cleared when the card enters Try it or is parked. Null for a card that
   * never skipped Try it.
   */
  skippedTryIt: SkippedTryIt | null;
}

/** Why a card skipped Try it: see `CardSummary.skippedTryIt`. */
export interface SkippedTryIt {
  /** The spec's reason, from its `**Nothing to try:**` line when the card entered Ship. */
  reason: string;
  /** The Check line you pressed Move on on, when Check didn't pass; null when Check passed. */
  movedOn: string | null;
}

/**
 * One Park of a card: the lane it was parked from, the branch its work is kept on, and when
 * (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md).
 */
export interface ParkRecord {
  lane: Lane;
  branch: string;
  at: string;
}

/** A talk lane session's word on where the card stands: see `CardSummary.turnStatus`. */
export interface TurnStatus {
  status: "ready" | "waiting";
  /** What it waits for, in a few words on one line; null for `ready`. */
  waitingFor: string | null;
}

/** What a waiting card shows on its tiles and in its chat: see `CardSummary.waiting`. */
export type CardWaiting =
  | { kind: "limit"; name: string; resetsAt: string | null }
  | { kind: "api"; attempt: 1 | 2 | 3; of: 3; at: string }
  | null;

/**
 * One idea on a project's Ideas page (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md): the card,
 * the idea's whole text, and the project chat it came from while that chat exists.
 */
export interface ProjectIdea {
  card: CardSummary;
  text: string;
  fromChat: { id: string; title: string } | null;
}

/** GET /api/projects/:id/ideas: the project and its cards in Ideas, oldest first, as the Board orders them. */
export interface ProjectIdeas {
  project: ProjectSummary;
  ideas: ProjectIdea[];
}

export interface BoardResponse {
  projects: ProjectSummary[];
  cards: CardSummary[];
  /** Every project chat, newest first: the board's Chat buttons show ● for a project with one that's asking. */
  chats: ProjectChatSummary[];
}

// ---------- Project chats ----------

/**
 * A chat with a project, with no card behind it (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md).
 * idle: nothing runs · working: a turn runs · asking: a question waits for you.
 */
export interface ProjectChatSummary {
  id: string;
  projectId: string;
  /** The first message's first sentence; fixed. */
  title: string;
  state: "idle" | "working" | "asking";
  /** When the chat was last active (ISO time): the list sorts on it, newest first. */
  updatedAt: string;
  /**
   * The files in the chat's scratch folder, counted from the folder when the summary is built
   * (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Deleting): Delete's question names them.
   */
  scratchFiles: number;
}

/**
 * The draft Make it an idea asks for. drafting: the quiet draft turn runs · ready: title and text came back ·
 * failed: no draft came back, and `reason` says why; the form opens empty · start-failed: Add & start added the idea
 * as card `cardId`, and the form waits on that card with Start and Close
 * (docs/specs/2026-11-30-add-start-in-new-idea.md). It keeps the added idea's title and text; an empty `reason` means
 * the start is still under way, otherwise `reason` says why it didn't start.
 */
export interface IdeaDraft {
  status: "drafting" | "ready" | "failed" | "start-failed";
  /**
   * Make it an idea, or Make it phases (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Make it
   * phases). A stored draft without it reads as `idea`; a start-failed draft is always `idea`, on phase 1's card.
   */
  kind: "idea" | "phases";
  title: string;
  text: string;
  /** A ready phases draft's phases, in the chat's order; empty for an idea, and for a failed draft. */
  phases: PhaseDraft[];
  reason: string;
  /** The card Add & start added: set only on start-failed. */
  cardId?: string;
}

/** One phase of a phases draft, and of POST /api/chats/:id/phases. */
export interface PhaseDraft {
  title: string;
  text: string;
}

/** GET /api/chats/:id: one chat as its page shows it. */
export interface ProjectChatDetail extends ProjectChatSummary {
  projectName: string;
  chat: ChatItem[];
  pending: PendingItem | null;
  turnRunning: boolean;
  /** The draft form's contents while one is open; null when no form is open. */
  draft: IdeaDraft | null;
}

/** GET /api/projects/:id/chats: the project's chats, newest first, and its name for the page's top band. */
export interface ProjectChatList {
  projectName: string;
  chats: ProjectChatSummary[];
}

// ---------- For you ----------

/**
 * What a card waiting for you wants (docs/specs/2026-11-27-for-you.md, What each entry says). `question` and
 * `permission` are answered on the list; every other kind opens the card. `waiting` is the fallback that shouldn't
 * happen: a card that waits with nothing to say why. `ready` is a talk lane whose session said its brief, mockup or
 * spec is ready (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md).
 */
export type ForYouKind =
  | "question" | "permission" | "stuck" | "your-turn" | "ready" | "sign-off" | "review-again" | "try-it" | "land"
  | "waiting"
  /** A plan that has to wait for code that isn't in the card's worktree (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md). */
  | "plan-waits"
  /** A card signed off with Pause before the planner on, waiting in Plan for Resume (docs/specs/2026-12-03-pause-before-build.md). */
  | "paused";

/** One card waiting for you, as the For you page lists it. */
export interface ForYouItem {
  card: CardSummary;
  projectName: string;
  projectColor: ProjectColor;
  /** The project's icon, drawn before its name; null for none. */
  projectIcon: ProjectIcon | null;
  /** When the card started waiting for you (ISO time). */
  since: string;
  kind: ForYouKind;
  /** What the card wants, in one line. */
  text: string;
  /** The open question or permission, answered on the list. Null for every other kind. */
  pending: PendingItem | null;
  /**
   * The lane actions the entry offers as buttons (docs/specs/2026-11-28-for-you-actions.md, What For you offers):
   * none for a question or permission. Send back is never offered: its feedback is written on the card page. Land on
   * main is always enabled here, since it only opens the confirm row, which reads the Ship plan. Accept & land on main
   * opens the same row, in its accept mode (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md).
   */
  actions: LaneActionState[];
  /**
   * A Try it entry's link to the card's running app, or the line that says why there's none
   * (docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md, The link or the line). Null outside Try it, and
   * when no process of the app has an address.
   */
  app: ForYouApp | null;
  /**
   * The card's mockup, filled only for a card in Mockup and null elsewhere. The page builds the entry's Open the
   * mockup link from it with the card page's helper, so the two links can't drift apart
   * (docs/specs/2026-11-30-mockup-entry-on-for-you-links-to-the-moc.md).
   */
  mockup: MockupInfo | null;
  /**
   * What the card will deliver: a Spec card's What you get from its Outcome, a Refine card's What done looks like from
   * its brief, or the line that says there's none yet. Filled for a card in Refine or Spec whatever the entry's kind,
   * null elsewhere, and worded on the server like `app` (docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md).
   */
  whatYouGet: ForYouWhatYouGet | null;
  /**
   * The idea's text, on a card in Ideas: a ready idea's entry shows it in a panel labelled "The idea"
   * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Ready, on Home). Null in every other lane.
   */
  idea: string | null;
}

/**
 * The running app's address, with the port other devices open it on and why there's none, or its state in one line:
 * "App starting…", "App stopped" or "App didn't start".
 */
export type ForYouApp = { url: string; devicePort: number | null; deviceReason: string | null } | { line: string };

/**
 * A Home entry's What you get panel: the spec's Markdown as written, the brief's bullets, or a line when there's
 * nothing to show yet ("No spec yet", "Nothing under What done looks like yet"). A spec's carries its Nothing to try
 * reason too, or null (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md).
 */
export type ForYouWhatYouGet =
  | { from: "spec"; markdown: string; nothingToTry: string | null }
  | { from: "brief"; bullets: string[] }
  | { line: string };

/**
 * A project chat whose question waits for you, as Home lists it
 * (docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md).
 */
export interface ForYouChat {
  chat: { id: string; projectId: string; title: string };
  projectName: string;
  projectColor: ProjectColor;
  projectIcon: ProjectIcon | null;
  /** When the question was asked (ISO time). */
  since: string;
  /** questionLine(pending.questions): the notification's line too. */
  text: string;
  pending: Extract<PendingItem, { kind: "question" }>;
}

/**
 * GET /api/for-you: every card waiting for you, the one waiting longest first, and every project chat whose question
 * waits, oldest first on their own. A backend on an older version answers without `chats`, which reads as none.
 */
export interface ForYouResponse {
  items: ForYouItem[];
  chats: ForYouChat[];
}

// ---------- Role prompts ----------

/** A JSON schema, as a report's `outputFormat` or a hive tool's inputs. The page reads only a few keywords of it. */
export type JsonSchema = Record<string, unknown>;

/** One of the hive's own tools a role's sessions are offered (docs/specs/2026-11-27-role-prompts-page.md). */
export interface RoleTool {
  name: string;
  description: string;
  input: JsonSchema;
}

/**
 * One role as the Role prompts page shows it (docs/specs/2026-11-27-role-prompts-page.md). An errored entry has lane,
 * model and kind null, instructions "", extras [], report null, tools [], taskTools false and browser false; a planned
 * one is the same, except that it has its lane.
 */
export interface RoleInfo {
  /** "developer": the file name without `.md`, and the name the hive loads it by. */
  name: string;
  /** From the front matter; null when missing or not a known lane. */
  lane: Lane | null;
  /** "opus" */
  model: string | null;
  /** "xhigh": the front matter's `effort:`; null for errored, planned and effort-less roles. */
  effort: string | null;
  /** "conversation", "work" or "one-off" */
  kind: string | null;
  /** The text after the front matter. */
  instructions: string;
  /** Full paths of the files appended after the instructions, e.g. the spec format's `format.md`. */
  extras: string[];
  /** The fixed-format report each turn must end with. */
  report: JsonSchema | null;
  /** The hive's own tools the role's sessions are offered. */
  tools: RoleTool[];
  /** Claude Code's task-list tools are switched on for its sessions (docs/specs/2026-11-28-build-lane-checklist.md). */
  taskTools: boolean;
  /**
   * Its sessions get a headless browser of their own (Playwright), and none of your MCP servers
   * (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
   */
  browser: boolean;
  /**
   * What the role does, in one line: the front matter's `description:` (docs/specs/2026-12-03-test-data-for-try-it.md,
   * One line per role). Null when the file has none, and for an errored entry.
   */
  description: string | null;
  /** Set when the file can't be read as a role. */
  error?: string;
  /** No file yet: listed from the hive's short list of roles still to be written. */
  planned?: true;
}

/** GET /api/roles: every role, lanes in board order. */
export interface RolesResponse {
  roles: RoleInfo[];
}

// ---------- Card detail ----------

/** Who wrote a chat line. `hive` is the hive's own note, e.g. "The review found two fixes and one decision". */
export type ChatAuthor =
  | "you" | "product-owner" | "designer" | "spec-writer" | "spec-keeper" | "planner" | "developer" | "reviewer"
  | "tester" | "seeder" | "hive"
  /** A project chat's session (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md). */
  | "project-chat";

export type ChatItem =
  | {
      kind: "message"; id: string; at: string; from: ChatAuthor; text: string;
      /**
       * Set only on a project chat's "Made an idea" note, and only while that card still exists: the page shows such a
       * note as a link to /cards/:cardId (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md, Amendments).
       */
      cardId?: string;
      /**
       * A project chat's reply: the scratch files its turn made or changed, relative to the chat's folder
       * (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Files per reply). Never on a card's copy.
       */
      files?: string[];
      /** Set only by GET /api/chats/:id: those of `files` that are gone from the folder now, shown struck through. */
      filesGone?: string[];
    }
  | {
      kind: "error"; id: string; at: string; message: string; actions: ErrorAction[];
      /**
       * Set on a plan that has to wait for code that isn't in the card's worktree
       * (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, The wait line): what's missing, in the planner's
       * words, and the card that brings it as it is now. `card` is non-null only while Park would set it as the idea's
       * Waits for (`parkWaitTarget`): a card in Done means the idea reads ready at once.
       */
      wait?: { missing: string; card: WaitLink | null };
    };

export interface QuestionOption {
  label: string;
  description: string;
}

/** One question of an AskUserQuestion call, as the session asked it. */
export interface Question {
  question: string;
  header: string;
  options: QuestionOption[];
  multiSelect: boolean;
}

/**
 * What the page shows for one spec keeper question with plain words (docs/specs/2026-11-29-readable-spec-keeper-
 * questions.md, The question item): the issue as it stood when asked, the recommended option's label, and for a repeat
 * the earlier issue in words.
 */
export interface ExplainedIssue {
  issue: SpecIssue;
  recommended: string;
  repeatOf: string | null;
}

/** Something waiting for your answer on the card. */
export type PendingItem =
  | {
      id: string;
      kind: "question";
      questions: Question[];
      /**
       * Set on the spec keeper's questions: the issue each question asks about, in the same order. The hive routes the
       * answers itself; no session reads them (docs/specs/2026-11-28-spec-keeper.md, Your answer in Try it).
       */
      issueIds?: string[];
      /**
       * Keeper questions only, aligned with `questions` and `issueIds`: null for an issue judged before plain words
       * existed. Left out when no question has plain words, so such an item looks as it did before them.
       */
      explained?: (ExplainedIssue | null)[];
      /**
       * Set on a question the spec writer asks while a review's findings are applied (`card.reviewApplying`). It gets
       * no Chat about this, and the reply box answers it (docs/specs/2026-11-29-chat-about-this.md).
       */
      duringReview?: boolean;
      /**
       * Set on a question the spec writer asks while a review is applied, when Sign off would be yours: the card offers
       * Send & sign off beside Send, and the answer decides whether the card signs off by itself once the review is
       * applied (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md).
       */
      offersSignoff?: boolean;
      /**
       * Set by Chat about this where the turn must end with its report (Plan, Build, Check, an amendment's own turn):
       * the question stays open and its waiter waits, the page shows no question card but a reply box under the chat,
       * and your words reach the turn with `{ chat }`
       * (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md).
       */
      talking?: true;
    }
  | { id: string; kind: "permission"; toolName: string; detail: string };

/**
 * Whether Chat about this is on offer for a pending item: only a session's question, never the spec keeper's (with
 * `issueIds`), one asked while a review is applied (`duringReview`), or a permission. The server's refusal and the
 * page's button both read it, so they agree.
 */
export function canChatAbout(item: PendingItem | null | undefined): boolean {
  return !!item && item.kind === "question" && !item.issueIds && !item.duringReview;
}

export interface CardDetail extends CardSummary {
  projectName: string;
  projectColor: ProjectColor;
  /** The project's icon, drawn in the card's band before its name; null for none. */
  projectIcon: ProjectIcon | null;
  /** The idea's title as you typed it. `title` starts as this, and the brief's title replaces it in Refine. */
  ideaTitle: string;
  ideaText: string;
  branch: string | null;
  worktreePath: string | null;
  brief: Brief | null;
  /** The card's mockup; null when the card never entered Mockup. */
  mockup: MockupInfo | null;
  /**
   * The card has a sign-off in its current start: Back to Refine and Back to Mockup aren't offered
   * (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md).
   */
  signedOff: boolean;
  /** The spec, once the card has entered Spec, while its worktree is there to read it from. */
  spec: SpecInfo | null;
  /** Where the spec is, relative to the repo, even once it can't be read: a landed card's worktree is gone. */
  specPath: string | null;
  /** The planner's plan, once it has written one. */
  plan: Plan | null;
  /** The developer's last `done` report, once it has built. */
  build: BuildReport | null;
  /** Check's last finished round since the last plan, once one has finished. */
  check: CheckRound | null;
  /** The Check round under way, while the reviewer's part waits for the tester's; null otherwise. */
  checkRun: CheckRun | null;
  /**
   * Check's small bugs that went to the developer with the card's current trip to Build, empty for a fresh build
   * (docs/changelog/2026-12-03-small-bugs-in-check.md). Card.check is cleared on every trip but Check's own bugs, so
   * this is where the Build page finds them.
   */
  smallBugsSent: Bug[];
  /** The worktree's setup, once one has started. */
  setup: SetupReport | null;
  /**
   * The seeder's run for this start, once the card has entered Try it (docs/specs/2026-12-03-test-data-for-try-it.md).
   * `laterVisit`: the card has entered Try it again since the run.
   */
  seed: (SeedRun & { laterVisit: boolean }) | null;
  /** The first of the card's CARD_PORTS ports, once it has them. */
  port: number | null;
  /** Your Try it feedback, or Ship's reason for sending the card back, while the developer works on it. */
  feedback: string | null;
  /** Ship sent the card back to Build, so `feedback` is Ship's reason and the card returns to Ship after Check. */
  shipAfterCheck: boolean;
  /**
   * Your Send back words while the spec keeper reads them, or after a pick that failed, until the card leaves Try it
   * or you edit them (docs/specs/2026-11-28-try-it-send-back.md).
   */
  sendBack: { text: string } | null;
  /** The amendment the card is carrying, from Send back until it's next in Try it; null when none is open. */
  amendment: AmendmentInfo | null;
  /** The developer session's own task list, live in Build; null until it starts one. */
  checklist: ChecklistItem[] | null;
  /** The card's app as the hive runs it in Try it; empty elsewhere. */
  apps: AppProcess[];
  /** You stopped the app: a hive restart or a finished setup leaves it stopped. */
  appStopped: boolean;
  /** Where the card landed, once it has. */
  landed: Landed | null;
  /** Land on main is running for this card. */
  landing: boolean;
  /** Spec issues found so far, waiting for the spec keeper. */
  issues: SpecIssue[];
  /** Decisions made without you. */
  decisions: Decision[];
  /** The chat of the card's current lane. */
  chat: ChatItem[];
  /** The chat of every lane before the current one that has any, for looking back. Live events never touch it. */
  pastChats: Partial<Record<Lane, ChatItem[]>>;
  /** What the later lanes produced, round by round. Live events never touch it; a lane change reloads it. */
  history: CardHistory;
  pending: PendingItem | null;
  turnRunning: boolean;
  /** The project chat the card was made from, while that chat exists; null for a typed idea or a deleted chat. */
  fromChat: { id: string; title: string } | null;
  /** How many sessions the card has run: the card page's Sessions link shows it, and hides at 0. */
  sessionCount: number;
  /**
   * Every idea that waits for this card, directly or through other ideas, breadth-first; empty for a card in Done
   * (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md). Delete card names them, and takes them too.
   */
  waitedBy: ChainEntry[];
  /** Every Park of the card, oldest first; empty for a card never parked. The Ideas view and Delete read it. */
  parks: ParkRecord[];
}

// ---------- Sessions (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md) ----------

/**
 * Where a session's Claude Code transcript stands: `there`, `never-written` (its first turn failed before Claude Code
 * wrote anything), or `gone` (it was written, and Claude Code has deleted it, or it was never kept).
 */
export type TranscriptState = "there" | "never-written" | "gone";

/** A role whose turns ride in another role's session: the spec keeper, amender and feedback reader in the spec writer's. */
export type RideRole = "spec keeper" | "spec amender" | "feedback reader";

/** One session a card ran, as the Sessions page lists it (GET /api/cards/:id/sessions, oldest first). */
export interface SessionSummary {
  /** Claude Code's session id. */
  id: string;
  /** An unanswered question or permission of this session waits for you. */
  asking: boolean;
  /** The role's file name: "product-owner", "spec-reviewer", "committer", … */
  role: string;
  lane: Lane;
  /** The round or review the session belongs to: "round 2", "review 1", "Amendment 1 review"; null for most. */
  label: string | null;
  /** "conversation", "work" or "one-off". */
  kind: string;
  /** ISO time. */
  startedAt: string;
  /** A turn runs in it now. */
  running: boolean;
  /** Claude Code's own title for the session; null when it has none or the transcript isn't there. */
  title: string | null;
  transcript: TranscriptState;
  /** The turns the hive recorded; null for a session from before turns were recorded. */
  turns: number | null;
  /** Turns of other roles that rode in this session, by role; only those with a count above 0. */
  rides: { who: RideRole; count: number }[];
}

/** A tool's result, as the server sends it: text over 500 lines is cut, keeping the full count. */
export interface ToolResultView {
  text: string;
  /** The result's full line count, before any cut. */
  lines: number;
  /** The server cut the text. */
  cut: boolean;
  /** The result was only images: `text` is "[image]". */
  image: boolean;
}

/** One question of an AskUserQuestion call, with the answer read from its result. */
export interface FeedAsk {
  question: string;
  options: string[];
  answer: string | null;
}

/** done · error (`is_error`) · running (no result yet, while the turn runs) · no-result (none, and the turn is over). */
export type FeedToolStatus = "done" | "error" | "running" | "no-result";

/**
 * One entry of a session's feed, built on the server from the transcript (`buildFeed`). `id` is the same on every
 * refetch: the tool_use_id for a tool or Agent call, the turn row's id for a turn line or its end, and the message's
 * uuid plus the block's index for anything else. The page keys what you opened on it.
 */
export type FeedEntry =
  /** `Turn <n> · <at>`, and the label of a turn that rode in another role's session. */
  | { kind: "turn"; id: string; n: number; at: string; label: string | null }
  /** `Turn <n> ended after <duration> · <outcome>`. */
  | { kind: "turn-end"; id: string; n: number; durationMs: number | null; outcome: string | null }
  /** A user message with text: from the hive or from you, by the turn's origin. */
  | { kind: "prompt"; id: string; from: "you" | "hive"; text: string }
  | { kind: "text"; id: string; text: string }
  | { kind: "thinking"; id: string; text: string }
  | {
      kind: "tool"; id: string; name: string;
      /** A one-line argument: the path, command or pattern. */
      arg: string;
      /** The input as pretty JSON, with any string over 20,000 characters cut. */
      input: string;
      result: ToolResultView | null;
      status: FeedToolStatus;
      /** An Edit's change, as − and + lines. */
      edit?: { removed: string[]; added: string[] };
      /** An AskUserQuestion's questions. */
      ask?: FeedAsk[];
    }
  | {
      kind: "agent"; id: string; agentType: string; description: string;
      /** The subagent's model, from its messages; null when they don't say. */
      model: string | null;
      prompt: string;
      /** The subagent's steps, built the same way, and nested again for its own subagents. */
      children: FeedEntry[];
      result: ToolResultView | null;
      status: FeedToolStatus;
      /** How many tool calls the subagent made. */
      toolCalls: number;
      /** From the first to the last child's timestamp; null without timestamps. */
      durationMs: number | null;
    }
  /** `Context compacted`, at a compact boundary. */
  | { kind: "compacted"; id: string; at: string | null }
  /**
   * A notice Claude Code adds to a running turn itself, never your words or the hive's: a `<task-notification>` when a
   * background task or subagent ends. `title` says what happened ("Background task finished"), `summary` is the
   * notice's own one-line summary when it has one, and `text` is the notice as written.
   */
  | { kind: "notice"; id: string; title: string; summary: string | null; text: string };

/** One session's whole feed (GET /api/cards/:id/sessions/:sessionId). */
export interface SessionFeed {
  session: SessionSummary;
  /** The folder the session ran in, where Claude Code files its transcript. */
  cwd: string | null;
  /** `message.model` of the newest assistant message. */
  model: string | null;
  /** The copied `cd <cwd> && claude --resume <id> --fork-session` would work: the transcript and the folder are there. */
  resumable: boolean;
  /** Why it can't be resumed, when `resumable` is false. */
  notResumable: string | null;
  /** Empty unless the transcript is there. */
  entries: FeedEntry[];
}

// ---------- API bodies ----------

export interface AddProjectBody {
  path: string;
  /** Create a missing folder and make it a repo (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md). */
  create?: boolean;
}

/** GET /api/projects: every project, in board order. */
export interface ProjectsResponse {
  projects: ProjectSummary[];
}

/**
 * Change a project (PATCH /api/projects/:id): its color, any palette key, including one another project uses, its
 * icon, one device's notification switch for it, or any of them. At least one is required, and
 * the whole body is checked before anything is saved.
 */
export interface UpdateProjectBody {
  color?: ProjectColor;
  /**
   * A Lucide icon's name, which the server stores with the shapes from its own catalog, or null to clear it
   * (docs/specs/2026-12-15-icons-for-projects.md). A name the catalog doesn't have is refused.
   */
  icon?: string | null;
  /** One device's switch for the project's cards: `on: false` puts its id in `notifyOff`, `true` takes it out. */
  notifyDevice?: { device: string; on: boolean };
}

/**
 * Change the order of projects (PUT /api/projects/order; docs/specs/2026-12-02-project-sorting-order.md): the projects
 * the page shows, in their new order. The server fits them into the places they hold with `fillSlots`, so a hidden
 * project keeps its place, and skips ids it doesn't know. It answers ProjectsResponse, every project in the new order.
 */
export interface ReorderProjectsBody {
  projectIds: string[];
}

/**
 * What removing a project would delete (GET /api/projects/:id/removal): its cards, how many of them have work that isn't
 * on main, counted with git and without fetching, and its chats. DELETE /api/projects/:id answers with a DeleteResult.
 */
export interface ProjectRemoval {
  cards: number;
  unlanded: number;
  /** The project's chats, which go with it. */
  chats: number;
  /** Of those, the chats whose scratch folder has files (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md). */
  chatsWithFiles: number;
}

/** One folder that completes a typed path: `value` is the field's new text, ending in `/` (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md). */
export interface FolderCompletion {
  name: string;
  value: string;
}

/** `GET /api/folders?path=`: the first 50 matching folders, and how many more there are (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md). */
export interface FolderCompletions {
  folders: FolderCompletion[];
  more: number;
}

/** `POST /api/projects`: the board, or `{ missing }` for a folder that doesn't exist yet, so the page asks (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md). */
export type AddProjectResponse = BoardResponse | { missing: string };

/** A new idea: both fields are trimmed and required (docs/specs/2026-11-27-card-lane-artifacts.md). */
export interface NewCardBody {
  projectId: string;
  title: string;
  text: string;
  /** The project chat the idea was made from: the card gets a copy of its messages so far. */
  chatId?: string;
  /**
   * Add & start: add the idea, then make Start's move to Refine (docs/specs/2026-11-30-add-start-in-new-idea.md).
   * The answer is the card as it then stands: in Refine, or in Ideas with its `moveError` when the start failed.
   */
  start?: boolean;
  /**
   * The id the page chose for the new card, a UUID, so a page whose answer was lost can look the card up and never
   * add the idea twice. A card that already has it is refused with 409, adding and moving nothing.
   */
  id?: string;
  /**
   * The card the idea waits for: Start is refused until it's on main. Refused with 409 for a gone card, a card of
   * another project, one in Done, and one that would make ideas wait for each other; refused together with `start`.
   */
  waitsFor?: string;
}

/**
 * An idea's edit, allowed only while the card is in Ideas and not moving. Both fields trimmed and required. `waitsFor`
 * left out keeps the link, null clears it, and an id sets it, checked as an add checks it; the current one is never
 * refused.
 */
export interface UpdateIdeaBody {
  title: string;
  text: string;
  waitsFor?: string | null;
}

/**
 * Make it phases' Add (POST /api/chats/:id/phases): every phase becomes an idea, in order, each waiting for the one
 * before it, and phase 1 for `waitsFor`. `start` makes Start's move on phase 1; refused together with `waitsFor`.
 */
export interface NewPhasesBody {
  phases: PhaseDraft[];
  waitsFor?: string;
  start?: boolean;
}

/** POST /api/chats/:id/phases: the cards added, in the phases' order. */
export interface PhasesResponse {
  cards: CardSummary[];
}

export interface MoveBody {
  lane: Lane;
}

/**
 * Good (POST /api/cards/:id/good). `skipMockup` is read in Refine: true goes straight to Spec. `keep` is required in
 * Mockup: true commits the mockup's folder on the card's branch.
 */
export interface GoodBody {
  skipMockup?: boolean;
  keep?: boolean;
}

/**
 * Review (POST /api/cards/:id/review). `signoff` true is Review & sign off: the card signs off by itself once the review
 * is fresh, if it asked you nothing (docs/specs/2026-11-29-review-sign-off.md).
 */
export interface ReviewBody {
  signoff?: boolean;
}

/**
 * Pause before the planner (PUT /api/cards/:id/pause-before-planner), set in Spec: with it on, the card's next sign-off
 * leaves it in Plan paused (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
 */
export interface PauseBeforePlannerBody {
  on: boolean;
}

/**
 * What deleting a card for good left behind (DELETE /api/bin/:id, DELETE /api/bin, DELETE /api/projects/:id): a line
 * for each git step that failed, with git's reason.
 */
export interface DeleteResult {
  left: string[];
}

/** How long a deleted card stays in the bin before the hive deletes it for good (docs/specs/2026-12-14-bin-for-deleted-cards.md). */
export const BIN_HOUR_MS = 3_600_000;

/**
 * A card in the bin (GET /api/bin), with the ideas that went with it. `lane` is the lane it left; `branch` is the
 * branch Delete for good removes. `stopped` holds the roles whose turns Delete stopped, as words such as "developer".
 * `binnedAt` and `goesAt` are ISO times.
 */
export interface BinEntry {
  card: { id: string; projectId: string; title: string; lane: Lane; branch: string | null };
  binnedAt: string;
  goesAt: string;
  stopped: string[];
  ideas: { id: string; title: string }[];
}

/** Delete card (DELETE /api/cards/:id): the card went to the bin, with the ideas that wait for it. */
export interface DeleteCardResult {
  entry: BinEntry;
}

/** Restore (POST /api/bin/:id/restore): the card and its ideas, back where they were. */
export interface RestoreResult {
  restored: CardSummary[];
}

/**
 * Accept (POST /api/cards/:id/accept). `land` true is Accept & land on main: Land on main's checks run before the card
 * leaves Try it, and it starts or queues the landing as it enters Ship
 * (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md). `discard`, only with `land`, throws away the worktree's
 * uncommitted work first, as Land on main's does (docs/changelog/2026-12-13-discard-them-and-land-from-try-it.md).
 */
export interface AcceptBody {
  land?: boolean;
  discard?: boolean;
  /**
   * Commit the worktree's uncommitted files on the card's branch before landing: only with `land`, never with `discard`
   * (docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md).
   */
  commit?: boolean;
}

/**
 * Land on main (POST /api/cards/:id/land). `discard` throws away the worktree's uncommitted work first. `commit` puts the
 * worktree's uncommitted files on the card's branch first, whatever left them
 * (docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md). `prepare` runs the setup again before the tests,
 * only while Ship's last line offers it, and goes with `discard` too (docs/changelog/2026-12-24-prepare-again-in-ship.md).
 */
export interface LandBody {
  discard?: boolean;
  commit?: boolean;
  prepare?: boolean;
}

/** Try it feedback (POST /api/cards/:id/feedback). Only `build` is accepted as the lane for now. */
export interface FeedbackBody {
  /** Required: the spec keeper's questions are answered in Check, so Send back always carries words. */
  text: string;
  /** Without it, the spec keeper reads the words and picks the lane; with it, the card goes there at once. */
  lane?: "build" | "spec";
}

export interface MessageBody {
  text: string;
}

/**
 * Answer to a PendingItem (POST /api/for-you/:itemId).
 * question: `answers` maps each question's text to the picked label, comma-separated labels, or your own words.
 * question: `chat` closes it unanswered and gives the session your words to talk it over, only where
 * `canChatAbout` says so: typed in the reply box while it waits, or in the talk box once it's `talking`.
 * question: `talk: true` is Chat about this, with no words, only where `canChatAbout` says so. Where the session can
 * wait for you (talk wording) it closes the question and the turn ends; where the turn must end with its report
 * (ask-again wording) it stamps the question `talking` and the turn keeps waiting for your `chat`
 * (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md).
 * question: `signoff: true` is Send & sign off, only on an item with `offersSignoff` while its review is applied: once
 * the review is applied, the card signs off by itself. Without it, the answer leaves Sign off to you
 * (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md).
 * permission: `allow` says whether the action may run.
 */
export type AnswerBody =
  | { answers: Record<string, string>; signoff?: boolean }
  | { allow: boolean }
  | { chat: string }
  | { talk: true };

/** Whether an answer body is Chat about this's press, `{ talk: true }`. */
export function isTalk(body: unknown): body is { talk: true } {
  return typeof body === "object" && body !== null && (body as { talk?: unknown }).talk === true;
}

/**
 * Answer to a project chat's question (POST /api/chats/:id/answer), your words to talk it over with `chat`, or Chat
 * about this's press with `talk: true`, which closes the question and carries no words (a chat always has the talk
 * wording, so it's never stamped `talking`). A chat asks only questions, never permissions.
 */
export type ChatAnswerBody =
  | { itemId: string; answers: Record<string, string> }
  | { itemId: string; chat: string }
  | { itemId: string; talk: true };

export interface ApiError {
  error: string;
}

export interface HealthResponse {
  status: "ok";
  version: string;
  /** When this run of the hive started, ISO: a new one after Update says the hive is back. */
  startedAt: string;
}

// ---------- Other devices (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md) ----------

/**
 * Who the page is (GET /api/device): the Mac's own page on localhost, or another device, which reaches the hive over
 * Tailscale. There's no pairing: the tailnet decides who gets in.
 */
export type DeviceResponse = { kind: "mac" } | { kind: "device" };

/** The address a device opens the hive at: the Mac's Tailscale name, else its Tailscale IP. */
export interface DeviceAddress {
  url: string;
}

/** GET /api/devices, Settings' Other devices panel, the same on the Mac and on a device. */
export interface DevicesInfo {
  /** The OS the backend runs on, so the page names its machine (`machineWords`) and shows macOS's firewall note only there. */
  os: HostOs;
  /** The Tailscale address, or none while Tailscale isn't running: then the hive answers only its own machine. */
  addresses: DeviceAddress[];
  /** The hive's root, which the phone trusts: its SHA-256 fingerprint over the DER, colon hex, and its own dates (ISO). */
  certificate: { fingerprint: string; madeAt: string; validUntil: string } | null;
  /** Why the certificate couldn't be made, so devices can't connect; null when it's there. */
  certificateProblem: string | null;
  /** Each address the hive couldn't listen on, in words. */
  listenProblems: string[];
  /**
   * Tailscale's certificate for the Mac's Tailscale name, from Let's Encrypt, while the hive holds a good one: when it
   * runs out (ISO). A phone that opens the name trusts it with nothing installed
   * (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md). Null while there's none.
   */
  tailscaleCertificate: { validUntil: string } | null;
  /** Why there's no Tailscale certificate: HTTPS Certificates are off for the tailnet, or `tailscale cert` failed. */
  tailscaleCertificateProblem: string | null;
}

// ---------- Plan usage (GET /api/usage, docs/specs/2026-11-29-usage-status.md) ----------

/** One limit window, as Claude Code's `/usage` reported it, in the server's order. */
export interface UsageWindow {
  /** The server's: "session", "weekly_all", "weekly_scoped", … The page picks windows on this, never on `label`. */
  kind: string;
  /** "Current session", "Current week (all models)", "Current week (Fable)". Made in one place, in the backend. */
  label: string;
  /** 0–100. */
  percent: number;
  /** ISO time, or null when the server gave none. */
  resetsAt: string | null;
  /** The server's: "normal", "warning", "critical", … Passed through as it was sent; the hive never grades a percentage. */
  severity: string;
}

export type UsageStatus = "reading" | "ok" | "no-limits" | "failed";

/**
 * A subscription, as the SDK's accountInfo() names it. `organization` is the key
 * (docs/specs/2026-12-06-last-known-usage-per-subscription.md).
 */
export interface UsageAccount {
  /** "FOSS (Corvus)", as sent, trimmed; never empty. */
  organization: string;
  /** "Claude Team", "max", … as sent; null when none was sent. */
  subscriptionType: string | null;
  email: string | null;
}

/** Another subscription's last known usage: the windows of the last `ok` read made while it was signed in. */
export interface SubscriptionUsage extends UsageAccount {
  windows: UsageWindow[];
  /** When `windows` were read (ISO). */
  readAt: string;
}

/** The plan usage the hive holds: the last read's windows and tips, and how the latest read went. */
export interface UsageInfo {
  /** `reading` only before the first read ends; after that, how the latest read went. */
  status: UsageStatus;
  /** Whose `windows` these are; null when unknown, before the first read ends, or not a subscription. */
  account: UsageAccount | null;
  /** The last good read's windows; greyed on the page when `failed`. */
  windows: UsageWindow[];
  /** The last good read's tips; null before the first read ends. */
  tips: UsageTips | null;
  /** When `windows` and `tips` were read (ISO). */
  readAt: string | null;
  /** What went wrong, when `failed`. */
  error: string | null;
  /** When the next read runs (ISO). */
  nextReadAt: string | null;
  /**
   * The plan's usage limit the hive holds for, while it holds (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md):
   * its name from `limitWords`, when it resets (ISO, null when unknown) and how many cards wait for it. Null otherwise.
   */
  limit: { name: string; resetsAt: string | null; waiting: number } | null;
  /**
   * Every other subscription the hive has seen, with its last known windows, sorted by organization name. Shown only
   * on the Usage page, always with its age; the header meter never reads it.
   */
  others: SubscriptionUsage[];
  /**
   * The path of the `fixed-usage.json` this usage was read from instead of `/usage`
   * (docs/specs/2026-12-06-usage-on-the-phone.md). Absent or null for a real read.
   */
  fixedFrom?: string | null;
}

/** "What's contributing to your usage?" from `/usage`'s text: parsed, or the section's raw text when a line didn't parse. */
export type UsageTips =
  | { kind: "parsed"; note: string | null; periods: UsagePeriod[] }
  | { kind: "raw"; text: string };

/** One period of the tips, e.g. "Last 24h · 5213 requests · 141 sessions". */
export interface UsagePeriod {
  name: string;
  requests: number;
  sessions: number;
  tips: UsageTip[];
  tops: UsageTop[];
}

/** One tip line: "60%  Title · detail". */
export interface UsageTip {
  /** 0–100. */
  share: number;
  title: string;
  detail: string | null;
}

/** One top list: "Top skills: /code-review 3%, /spec 2%". */
export interface UsageTop {
  /** "skills", "subagents", "MCP servers", … as the text names it. */
  name: string;
  items: { name: string; share: number }[];
}

// ---------- A hive's name (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md) ----------

/** What a hive says of itself: the name it was given, and its own Tailscale first label (null without Tailscale). */
export interface BackendInfo {
  name: string | null;
  label: string | null;
}

/** PUT /api/backend: the new name; an empty string or null clears it. */
export interface SetBackendNameBody {
  name: string | null;
}

// ---------- Event stream (GET /api/events) ----------

export type HiveEvent =
  /** The hive's name changed (PUT /api/backend). */
  | { type: "backend.updated"; backend: BackendInfo }
  /** Update was pressed: the hive exits to update half a second later (docs/specs/2026-12-20-update-a-hive-from-settings.md). */
  | { type: "hive.updating"; startedAt: string }
  | { type: "project.updated"; project: ProjectSummary }
  /** The project was removed. Sent after the `card.deleted` of each of its cards. */
  | { type: "project.deleted"; projectId: string }
  /**
   * The order of projects changed (docs/specs/2026-12-02-project-sorting-order.md): every project's id, in the new
   * order. The one event that carries the order; `project.updated` never does.
   */
  | { type: "projects.reordered"; projectIds: string[] }
  | { type: "card.updated"; card: CardSummary }
  /** A piece of the text block being written. */
  | { type: "chat.delta"; cardId: string; text: string }
  /** A finished chat item (a text block, your message, or an error). Replaces any partial text. */
  | { type: "chat.message"; cardId: string; item: ChatItem }
  /**
   * A passing line such as "reading src/market.ts…". Null clears it. Never stored. `wait: true` is sent only with the
   * committer's "Trying the committer again in …": that line is a wait, not work, so the page shows it still.
   */
  | { type: "chat.activity"; cardId: string; text: string | null; wait?: true }
  | { type: "brief.updated"; cardId: string; brief: Brief }
  /** The designer named a mockup or changed its files, or you chose to keep it or not. */
  | { type: "mockup.updated"; cardId: string; mockup: MockupInfo }
  | { type: "spec.updated"; cardId: string; spec: SpecInfo }
  | { type: "plan.updated"; cardId: string; plan: Plan }
  /** The developer changed its task list: the whole list as the card now holds it. */
  | { type: "checklist.updated"; cardId: string; checklist: ChecklistItem[] }
  /** A Check round finished: the round as stored, and the card's spec issues with the ones it added. */
  | { type: "check.updated"; cardId: string; check: CheckRound | null; checkRun: CheckRun | null; issues: SpecIssue[] }
  /** The spec keeper judged issues, or your answers changed them, while the card stays in its lane. */
  | { type: "issues.updated"; cardId: string; issues: SpecIssue[] }
  | { type: "setup.updated"; cardId: string; setup: SetupReport; port: number | null }
  /** The seeder's run was written: the same shape as `CardDetail.seed`, so the page replaces it whole. */
  | { type: "seed.updated"; cardId: string; seed: CardDetail["seed"] }
  | { type: "app.updated"; cardId: string; apps: AppProcess[]; appStopped: boolean }
  | { type: "pending.updated"; cardId: string; pending: PendingItem | null }
  /**
   * The card left the page: it went to the bin (docs/specs/2026-12-14-bin-for-deleted-cards.md), or was deleted for good
   * (docs/specs/2026-11-27-delete-a-card.md). A Restore brings it back with `card.updated`.
   */
  | { type: "card.deleted"; cardId: string }
  /** A card went into the bin or left it (Restore, Delete for good, the hour): how many entries the bin holds now. */
  | { type: "bin.updated"; count: number }
  | { type: "turn.started"; cardId: string }
  | { type: "turn.ended"; cardId: string }
  /**
   * A session's transcript has grown, or its turn started or ended: the open feed refetches. At most once a second per
   * session while it works (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md).
   */
  | { type: "session.updated"; cardId: string; sessionId: string }
  /** A piece of the text block a session is writing, for every session, quiet ones included. */
  | { type: "session.delta"; cardId: string; sessionId: string; text: string }
  /** A session's passing line, such as "reading src/market.ts…", background ones included. Null clears it. */
  | { type: "session.activity"; cardId: string; sessionId: string; text: string | null }
  /**
   * A turn started, or its tokens were written, setup's and the committer's included, which send no `turn.started` or
   * `turn.ended`: the Tokens page refetches (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md).
   */
  | { type: "tokens.updated"; cardId: string }
  // Project chats: their own events, keyed on chatId, so nothing that follows cards (For you) reacts to them.
  /** A chat was made, or its state, title, draft or last activity changed. */
  | { type: "projectChat.updated"; chat: ProjectChatSummary }
  | { type: "projectChat.deleted"; chatId: string }
  /** A piece of the text block being written. */
  | { type: "projectChat.delta"; chatId: string; text: string }
  /** A finished chat item: a text block, your message, a note or an error. Replaces any partial text. */
  | { type: "projectChat.message"; chatId: string; item: ChatItem }
  /** A passing line such as "reading src/market.ts…". Null clears it. Never stored. */
  | { type: "projectChat.activity"; chatId: string; text: string | null }
  | { type: "projectChat.pending"; chatId: string; pending: PendingItem | null }
  /**
   * The chat's scratch folder changed while a turn ran, or a turn ended: the page fetches its Files list and the chat
   * again (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Keeping Files current).
   */
  | { type: "projectChat.files"; chatId: string }
  /** A usage read finished, whatever its outcome: the whole state as the hive now holds it. */
  | { type: "usage.updated"; usage: UsageInfo }
  /** The notification switches changed, or whether a notification can reach you did: the whole response, status too. */
  | { type: "settings.updated"; settings: SettingsResponse }
  /**
   * A project's rulebook on the base changed: a Save, or a new blob a refresh found. The Projects page refetches it
   * (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md).
   */
  | { type: "rulebook.updated"; projectId: string }
  /**
   * The Tailscale addresses, the certificate or the listen problems changed: Settings' Other devices panel refetches
   * GET /api/devices (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md).
   */
  | { type: "devices.updated" }
  /**
   * A notification for the Mac app whose device id is `device` (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md).
   * Broadcast like every event; every other page ignores it. The app's page answers on POST /api/push/devices/:id/shown.
   */
  | { type: "notification.show"; device: string; note: AppNote };
export * from "./addresses";
