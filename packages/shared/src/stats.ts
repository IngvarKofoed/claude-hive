// The Stats page: what the check roles cost against what they catch (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md),
// and what every role costs (docs/specs/2026-12-17-stats-what-every-role-costs.md).
// The view GET /api/stats returns, one cell per project and week, and the pure sums the page adds them up with, so the
// Projects filter stays in the browser. Dollars are worked out when they're read, from the Tokens page's price table.
import type { TesterRound } from "./index";
import { addModels, dollars, totalTokens, type ModelTokens } from "./prices";

// ---------- The view ----------

/**
 * What a role's turns cost, and what of it wasn't recorded. One counting rule throughout, the Tokens page's: `turns`
 * counts ended turns, and a session from before turns were recorded (no turn rows, started before its card's first lane
 * visit) counts as one turn that wasn't recorded, so `tokensMissing` and `timeMissing` are never more than `turns`. A
 * later session with no turn rows never ran a turn, such as a tester whose app didn't come up: it counts nothing. Turns
 * still running aren't counted anywhere until they end.
 */
export interface Cost {
  /** Ended turns, a session from before turns were recorded counting as one. */
  turns: number;
  /** `endedAt − startedAt` summed over the turns whose time was recorded. */
  ms: number;
  /**
   * Turns whose time wasn't recorded: cut off by a restart (their end is the restart's), or a session from before turns
   * were recorded.
   */
  timeMissing: number;
  /** Tokens by model, the turns' own and their subagents' together, as `rowTotals` adds them. */
  models: ModelTokens;
  /** Turns with no token count (`usage` null), and sessions from before turns were recorded. */
  tokensMissing: number;
  /**
   * Of `ms`, the wall-clock time the turns spent in the setup's test command: the union of their test runs' intervals,
   * clipped to each turn, summed over the turns whose test time was recorded.
   */
  testMs: number;
  /** Turns whose test time wasn't recorded (`test_ms` null), and sessions from before turns were recorded. */
  testMissing: number;
}

/** Spec issues by the spec keeper's level; `notJudged` has none: open, "Not judged", settled by Back to Spec or Park. */
export interface Levels {
  minor: number;
  /** `changes-signoff`: changes what you signed off. */
  signoff: number;
  severe: number;
  notJudged: number;
}

export type TesterOutcome = TesterRound["outcome"];

/** Every tester outcome, `checked` first, then the rounds it didn't run, in the order the page lists them. */
export const TESTER_OUTCOMES: readonly TesterOutcome[] = [
  "checked", "no-page", "setup-failed", "app-failed", "didnt-finish", "nothing-to-check",
];

/** A cell's figures, without where it belongs: what `sumCells` returns. */
export interface StatsFigures {
  reviewer: {
    cost: Cost;
    /** `check` events. */
    rounds: number;
    /** Rounds whose reviewer's own `bugs` held at least one. */
    failedRounds: number;
    bugs: number;
    smallBugs: number;
    /** Rounds stored without a `smallBugs` key: from before small bugs. */
    smallMissing: number;
    issues: Levels;
  };
  tester: {
    cost: Cost;
    /** Rounds that carry `tester`, by its outcome. */
    outcomes: Record<TesterOutcome, number>;
    /** Rounds stored without `tester` (or with it null): from before the tester. */
    before: number;
    passed: number;
    failed: number;
    cantVerify: number;
    issues: Levels;
  };
  seeder: {
    /** Every seeder session's turns, Check's and Try it's. */
    cost: Cost;
    /** The part of `cost` from sessions in Check. */
    inCheck: Cost;
  };
  specReview: {
    cost: Cost;
    /** `spec-reviewer` sessions. */
    reviews: number;
    fixes: number;
    decisions: number;
    /** Reviews whose note said it found nothing to change. */
    nothing: number;
  };
  missed: {
    /** `feedback` events: every Send back. */
    sendBacks: number;
    /** The Send backs whose reading the hive has. */
    read: number;
    /** The `bug` points of the read ones. */
    bugs: number;
  };
  /** Every card session's turns, every role: the hive's spend, for the share. */
  hive: { cost: Cost };
  /**
   * Every card session's cost by row key: `SPEND_ROLES`' keys, and any other session role under its own name. Only keys
   * with a cost. Each turn goes to one key, so the keys summed are `hive.cost`.
   */
  roles: Record<string, Cost>;
  /** Ship's runs of the setup's tests on the squash (`ship-tests` events): no turns, so in no role and no total. */
  shipTests: { runs: number; ms: number };
}

/**
 * The Where the money goes rows, in lane order. The spec writer's session splits by its turns' labels into
 * `spec-writer`, `review-findings` (Applying the review), `spec-keeper`, `feedback-reader` and `spec-amender`.
 */
export const SPEND_ROLES = [
  "product-owner", "setup", "designer", "spec-writer", "spec-reviewer", "review-findings", "planner", "developer",
  "reviewer", "tester", "seeder", "spec-keeper", "feedback-reader", "spec-amender", "committer",
] as const;

export type SpendRole = (typeof SPEND_ROLES)[number];

/** One project's figures for one week. */
export interface StatsCell extends StatsFigures {
  projectId: string;
  /** The week's Monday, YYYY-MM-DD, in the Mac's local time. */
  week: string;
}

export type StatsStart = "tokens" | "tester" | "smallBugs" | "seeder" | "tests";

/** GET /api/stats. */
export interface StatsView {
  /** Every week's Monday (YYYY-MM-DD) from the oldest cell's to this week's, newest first, empty weeks included. */
  weeks: string[];
  /** One per project and week that has any figure, for projects still on the hive. */
  cells: StatsCell[];
  /**
   * The local date (YYYY-MM-DD) of the first token count, the first round with a tester, the first round with small
   * bugs, the first seeder session and the first turn with its test time recorded; null for none yet. Dates, not times, so the page needs no time zone.
   */
  starts: Record<StatsStart, string | null>;
}

// ---------- Empty figures ----------

export function emptyCost(): Cost {
  return { turns: 0, ms: 0, timeMissing: 0, models: {}, tokensMissing: 0, testMs: 0, testMissing: 0 };
}

export function emptyLevels(): Levels {
  return { minor: 0, signoff: 0, severe: 0, notJudged: 0 };
}

function emptyOutcomes(): Record<TesterOutcome, number> {
  return Object.fromEntries(TESTER_OUTCOMES.map((o) => [o, 0])) as Record<TesterOutcome, number>;
}

export function emptyFigures(): StatsFigures {
  return {
    reviewer: { cost: emptyCost(), rounds: 0, failedRounds: 0, bugs: 0, smallBugs: 0, smallMissing: 0, issues: emptyLevels() },
    tester: { cost: emptyCost(), outcomes: emptyOutcomes(), before: 0, passed: 0, failed: 0, cantVerify: 0, issues: emptyLevels() },
    seeder: { cost: emptyCost(), inCheck: emptyCost() },
    specReview: { cost: emptyCost(), reviews: 0, fixes: 0, decisions: 0, nothing: 0 },
    missed: { sendBacks: 0, read: 0, bugs: 0 },
    hive: { cost: emptyCost() },
    roles: {},
    shipTests: { runs: 0, ms: 0 },
  };
}

export function emptyCell(projectId: string, week: string): StatsCell {
  return { projectId, week, ...emptyFigures() };
}

// ---------- Sums ----------

export function addCost(a: Cost, b: Cost): Cost {
  return {
    turns: a.turns + b.turns,
    ms: a.ms + b.ms,
    timeMissing: a.timeMissing + b.timeMissing,
    models: addModels(a.models, b.models),
    tokensMissing: a.tokensMissing + b.tokensMissing,
    testMs: a.testMs + b.testMs,
    testMissing: a.testMissing + b.testMissing,
  };
}

/** Numbers added key by key, a key only one side has counting as 0 on the other. */
function addKeys<T extends { [K in keyof T]: number }>(a: T, b: T): T {
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b) as [string, number][]) out[k] = (out[k] ?? 0) + v;
  return out as T;
}

export function addLevels(a: Levels, b: Levels): Levels {
  return addKeys(a, b);
}

/** Costs added key by key, a key only one side has counting as `emptyCost()` on the other. */
function addRoles(a: Record<string, Cost>, b: Record<string, Cost>): Record<string, Cost> {
  const out: Record<string, Cost> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = addCost(out[k] ?? emptyCost(), v);
  return out;
}

function addFigures(a: StatsFigures, b: StatsFigures): StatsFigures {
  return {
    reviewer: {
      cost: addCost(a.reviewer.cost, b.reviewer.cost),
      rounds: a.reviewer.rounds + b.reviewer.rounds,
      failedRounds: a.reviewer.failedRounds + b.reviewer.failedRounds,
      bugs: a.reviewer.bugs + b.reviewer.bugs,
      smallBugs: a.reviewer.smallBugs + b.reviewer.smallBugs,
      smallMissing: a.reviewer.smallMissing + b.reviewer.smallMissing,
      issues: addLevels(a.reviewer.issues, b.reviewer.issues),
    },
    tester: {
      cost: addCost(a.tester.cost, b.tester.cost),
      outcomes: addKeys(a.tester.outcomes, b.tester.outcomes),
      before: a.tester.before + b.tester.before,
      passed: a.tester.passed + b.tester.passed,
      failed: a.tester.failed + b.tester.failed,
      cantVerify: a.tester.cantVerify + b.tester.cantVerify,
      issues: addLevels(a.tester.issues, b.tester.issues),
    },
    seeder: { cost: addCost(a.seeder.cost, b.seeder.cost), inCheck: addCost(a.seeder.inCheck, b.seeder.inCheck) },
    specReview: {
      cost: addCost(a.specReview.cost, b.specReview.cost),
      reviews: a.specReview.reviews + b.specReview.reviews,
      fixes: a.specReview.fixes + b.specReview.fixes,
      decisions: a.specReview.decisions + b.specReview.decisions,
      nothing: a.specReview.nothing + b.specReview.nothing,
    },
    missed: {
      sendBacks: a.missed.sendBacks + b.missed.sendBacks,
      read: a.missed.read + b.missed.read,
      bugs: a.missed.bugs + b.missed.bugs,
    },
    hive: { cost: addCost(a.hive.cost, b.hive.cost) },
    roles: addRoles(a.roles, b.roles),
    shipTests: { runs: a.shipTests.runs + b.shipTests.runs, ms: a.shipTests.ms + b.shipTests.ms },
  };
}

/** The cells' figures added field by field; empty figures for none. */
export function sumCells(cells: readonly StatsFigures[]): StatsFigures {
  return cells.reduce<StatsFigures>((sum, c) => addFigures(sum, c), emptyFigures());
}

/** A cost's dollars at API list prices, from the Tokens page's table; a model with no price adds nothing. */
export function dollarsOf(cost: Cost): number {
  return dollars(cost.models);
}

/** Every token of a cost, every model's input, cache write, cache read and output. */
export function tokensOf(cost: Cost): number {
  let sum = 0;
  for (const counts of Object.values(cost.models)) sum += totalTokens(counts);
  return sum;
}

/** All of a spec issue's levels added: every issue, judged or not. */
export function levelsTotal(l: Levels): number {
  return l.minor + l.signoff + l.severe + l.notJudged;
}

/**
 * How much of a figure wasn't recorded: `all` when every item behind it is missing (the figure reads "Not recorded"),
 * `some` when part is ("some not recorded" under it), `none` otherwise, 0 of 0 included: an empty week's 0 is a true 0.
 */
export type Gap = "none" | "some" | "all";

export function gapOf(total: number, missing: number): Gap {
  if (missing <= 0) return "none";
  return missing >= total ? "all" : "some";
}

// ---------- Weeks ----------

function partsOf(date: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`Not a YYYY-MM-DD date: ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function dateText(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A calendar date `days` later (earlier when negative), worked out on the date alone: no time zone, no DST. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = partsOf(date);
  return dateText(Date.UTC(y, m - 1, d + days));
}

/** The Monday of a date's Monday-to-Sunday week, as plain calendar arithmetic on the date. */
export function mondayOf(date: string): string {
  const [y, m, d] = partsOf(date);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 is Sunday
  return addDays(date, -((day + 6) % 7));
}

// ---------- Cost per catch ----------

/** What a kind of catch is set against in one cell. */
export interface CatchPick {
  /** The role's cost in the cell (the whole of it: each kind of catch is set against all of it). */
  cost: Cost;
  catches: number;
  /** Whether this kind of catch was recorded for every round of the cell. */
  complete: boolean;
}

export interface PerCatch {
  /** Dollars per catch over the cells used; null with no catches there. */
  dollars: number | null;
  /** The cells whose token count and catches were both fully recorded. */
  used: number;
  /** Every cell the row spans. */
  spans: number;
}

/**
 * The dollars per catch over the cells where both were recorded: those whose cost has no unrecorded token count and
 * whose catches were recorded for every round. A cell with nothing for the role has nothing missing, so it's used and
 * never makes `used` fall short of `spans`.
 */
export function perCatch<C extends StatsFigures>(cells: readonly C[], pick: (cell: C) => CatchPick): PerCatch {
  let used = 0;
  let spent = 0;
  let catches = 0;
  for (const cell of cells) {
    const p = pick(cell);
    if (p.cost.tokensMissing > 0 || !p.complete) continue;
    used++;
    spent += dollarsOf(p.cost);
    catches += p.catches;
  }
  return { dollars: catches > 0 ? spent / catches : null, used, spans: cells.length };
}
