// The Stats view, GET /api/stats (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md, The view): one cell
// per project and week, of what the check roles cost and what they caught, and what every role cost
// (docs/specs/2026-12-17-stats-what-every-role-costs.md). Pure, like tokensView: the hive reads the rows, this arranges
// them, and the page adds the cells up with shared/stats.ts.
import {
  addCost,
  addDays,
  addModels,
  emptyCell,
  emptyCost,
  mondayOf,
  TESTER_OUTCOMES,
  type Cost,
  type IssueLevel,
  type Levels,
  type SendBackPoint,
  type StatsCell,
  type StatsStart,
  type StatsView,
  type TesterOutcome,
} from "@hive/shared";
import type { StatsEventRow, StatsIssueRow, StatsNoteRow, StatsSessionRow, StatsTurnRow } from "../db";
import { feedbackReading } from "../history/feedbackReading";
import { readReviewNote } from "../spec/reviewNote";

export interface StatsInput {
  /** The projects on the hive: only theirs get cells. */
  projects: { id: string }[];
  sessions: StatsSessionRow[];
  turns: StatsTurnRow[];
  /** `check`, `feedback` and `ship-tests` events. */
  events: StatsEventRow[];
  /** Check's spec issues. */
  issues: StatsIssueRow[];
  /** Every amendment's points, by id. */
  amendments: Map<string, SendBackPoint[]>;
  /** The hive's Spec notes that start "The review found". */
  notes: StatsNoteRow[];
  now: Date;
}

/** The roles whose cost a cell carries, by the cell's key for each. */
const ROLE_KEY = { reviewer: "reviewer", tester: "tester", seeder: "seeder", "spec-reviewer": "specReview" } as const;
type RoleKey = (typeof ROLE_KEY)[keyof typeof ROLE_KEY];

const RESUMED = " · resumed after a restart";

/**
 * The turns that ride in the spec writer's session, by the start of their label as `turnLabel` stores it, and the row
 * each counts under. The Tokens page's `rideOf` counts Review findings as the spec writer's own; Stats gives it a row.
 */
const SPEC_WRITER_RIDES: { label: string; key: string }[] = [
  { label: "Spec keeper", key: "spec-keeper" },
  { label: "Feedback reader", key: "feedback-reader" },
  { label: "Spec amender", key: "spec-amender" },
  { label: "Review findings", key: "review-findings" },
];

/**
 * The Where the money goes row a turn counts under: on a `spec-writer` session, the rider its label starts with ("Spec
 * keeper · batch" is the spec keeper's), resumed after a restart or not; else, and for every other session, the
 * session's role, one outside `SPEND_ROLES` included.
 */
export function spendRoleOf(sessionRole: string, label: string | null): string {
  if (sessionRole !== "spec-writer" || !label) return sessionRole;
  const kind = label.endsWith(RESUMED) ? label.slice(0, -RESUMED.length) : label;
  const ride = SPEC_WRITER_RIDES.find((r) => kind === r.label || kind.startsWith(`${r.label} · `));
  return ride?.key ?? sessionRole;
}

const LEVEL_KEY: Record<IssueLevel, keyof Levels> = { minor: "minor", "changes-signoff": "signoff", severe: "severe" };

const pad = (n: number) => String(n).padStart(2, "0");

/** An ISO time's date in the Mac's local time, YYYY-MM-DD. */
export function localDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const lengthOf = (v: unknown) => (Array.isArray(v) ? v.length : 0);
const issueKey = (i: { where?: unknown; problem?: unknown; guess?: unknown }) => JSON.stringify([i.where, i.problem, i.guess]);
const bugPoints = (points: readonly unknown[]) => points.filter((p) => isObject(p) && p.kind === "bug").length;

/** One ended turn's cost: its time unless a restart cut it off, its tokens unless none were counted. */
function turnCost(turn: StatsTurnRow & { endedAt: string }): Cost {
  const cost = emptyCost();
  cost.turns = 1;
  if (turn.usage) cost.models = turn.usage.subagents.reduce((m, s) => addModels(m, s.models), turn.usage.own);
  else cost.tokensMissing = 1;
  const ms = new Date(turn.endedAt).getTime() - new Date(turn.startedAt).getTime();
  if (turn.outcome === "cut off" || Number.isNaN(ms)) cost.timeMissing = 1;
  else cost.ms = Math.max(0, ms);
  // A turn a restart cut off never wrote its test time, so it reads as not recorded with its time.
  if (turn.testMs === null || turn.testMs === undefined) cost.testMissing = 1;
  else cost.testMs = turn.testMs;
  return cost;
}

/**
 * A session from before turns were recorded: one turn, with neither its time nor its tokens recorded. Counted as the
 * Tokens page counts it (`tokensView`): only for a session with no turn rows that started before its card's first lane
 * visit, or on a card with none. A later session with no turn rows never ran a turn, such as a tester session whose app
 * didn't come up, and costs nothing.
 */
const UNRECORDED_SESSION: Cost = { turns: 1, ms: 0, timeMissing: 1, models: {}, tokensMissing: 1, testMs: 0, testMissing: 1 };

const beforeTurnsWereRecorded = (s: StatsSessionRow) => s.firstVisitAt === null || s.startedAt < s.firstVisitAt;

export function statsView(input: StatsInput): StatsView {
  const order = new Map(input.projects.map((p, i) => [p.id, i]));
  const cells = new Map<string, StatsCell>();
  /** The cell of a row's project and week; null for a project no longer on the hive. */
  const cellAt = (projectId: string, iso: string): StatsCell | null => {
    if (!order.has(projectId)) return null;
    const week = mondayOf(localDate(iso));
    const key = `${projectId}\n${week}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = emptyCell(projectId, week)));
    return cell;
  };
  const starts: Record<StatsStart, string | null> = { tokens: null, tester: null, smallBugs: null, seeder: null, tests: null };
  const start = (key: StatsStart, iso: string) => {
    const date = localDate(iso);
    if (starts[key] === null || date < starts[key]!) starts[key] = date;
  };

  // ---------- Cost ----------
  const sessions = new Map(input.sessions.map((s) => [s.id, s]));
  /** A turn's cost, or an unrecorded session's (label null), on the hive's spend, its row and its check role. */
  const addRoleCost = (cell: StatsCell, session: StatsSessionRow, label: string | null, cost: Cost) => {
    cell.hive.cost = addCost(cell.hive.cost, cost);
    const row = spendRoleOf(session.role, label);
    cell.roles[row] = addCost(cell.roles[row] ?? emptyCost(), cost);
    if (!Object.hasOwn(ROLE_KEY, session.role)) return;
    const key: RoleKey = ROLE_KEY[session.role as keyof typeof ROLE_KEY];
    cell[key].cost = addCost(cell[key].cost, cost);
    if (key === "seeder" && session.lane === "check") cell.seeder.inCheck = addCost(cell.seeder.inCheck, cost);
  };
  const withTurns = new Set<string>();
  for (const turn of input.turns) {
    withTurns.add(turn.sessionId);
    const session = sessions.get(turn.sessionId);
    // A running turn is counted once it ends, and marks nothing meanwhile.
    if (!session || turn.endedAt === null) continue;
    if (turn.usage) start("tokens", turn.startedAt);
    if (turn.testMs !== null && turn.testMs !== undefined) start("tests", turn.startedAt);
    const cell = cellAt(session.projectId, turn.startedAt);
    if (cell) addRoleCost(cell, session, turn.label, turnCost({ ...turn, endedAt: turn.endedAt }));
  }
  for (const session of input.sessions) {
    if (session.role === "seeder") start("seeder", session.startedAt);
    const unrecorded = !withTurns.has(session.id) && beforeTurnsWereRecorded(session);
    if (!unrecorded && session.role !== "spec-reviewer") continue;
    const cell = cellAt(session.projectId, session.startedAt);
    if (!cell) continue;
    if (unrecorded) addRoleCost(cell, session, null, UNRECORDED_SESSION);
    if (session.role === "spec-reviewer") cell.specReview.reviews++;
  }

  // ---------- Check rounds: the reviewer's and the tester's ----------
  /** Per card, the issues its tester reported in any round, by where, problem and guess. */
  const testerIssues = new Map<string, Set<string>>();
  for (const event of input.events) {
    if (event.type !== "check" || !isObject(event.data)) continue;
    const data = event.data;
    const tester = isObject(data.tester) ? data.tester : null;
    if (tester) start("tester", event.at);
    if (Object.hasOwn(data, "smallBugs")) start("smallBugs", event.at);
    if (tester && Array.isArray(tester.issues)) {
      let keys = testerIssues.get(event.cardId);
      if (!keys) testerIssues.set(event.cardId, (keys = new Set()));
      for (const issue of tester.issues) if (isObject(issue)) keys.add(issueKey(issue));
    }
    const cell = cellAt(event.projectId, event.at);
    if (!cell) continue;
    const r = cell.reviewer;
    r.rounds++;
    const bugs = lengthOf(data.bugs);
    r.bugs += bugs;
    if (bugs > 0) r.failedRounds++;
    if (Object.hasOwn(data, "smallBugs")) r.smallBugs += lengthOf(data.smallBugs);
    else r.smallMissing++;
    const t = cell.tester;
    if (!tester) {
      t.before++;
      continue;
    }
    const outcome = tester.outcome as TesterOutcome;
    if (TESTER_OUTCOMES.includes(outcome)) t.outcomes[outcome]++;
    // Only a round the tester ran has bullets of its own: an app that didn't come up, or a tester that didn't finish,
    // leaves every bullet unverified for you, and isn't a can't-verify of the tester's.
    if (outcome !== "checked" || !Array.isArray(tester.bullets)) continue;
    for (const b of tester.bullets) {
      if (!isObject(b)) continue;
      if (b.result === "pass") t.passed++;
      else if (b.result === "fail") t.failed++;
      else if (b.result === "cant-verify") t.cantVerify++;
    }
  }

  // ---------- Check's spec issues, split by who reported them ----------
  for (const issue of input.issues) {
    const cell = cellAt(issue.projectId, issue.createdAt);
    if (!cell) continue;
    const mine = testerIssues.get(issue.cardId)?.has(issueKey(issue)) ? cell.tester.issues : cell.reviewer.issues;
    const level = issue.judgment ? LEVEL_KEY[issue.judgment.level] : undefined;
    mine[level ?? "notJudged"]++;
  }

  // ---------- The blind review's notes ----------
  for (const note of input.notes) {
    const found = readReviewNote(note.text);
    if (!found) continue;
    const cell = cellAt(note.projectId, note.at);
    if (!cell) continue;
    cell.specReview.fixes += found.fixes;
    cell.specReview.decisions += found.decisions;
    if (found.fixes + found.decisions === 0) cell.specReview.nothing++;
  }

  // ---------- Ship's runs of the tests on the squash ----------
  for (const event of input.events) {
    if (event.type !== "ship-tests" || !isObject(event.data)) continue;
    const cell = cellAt(event.projectId, event.at);
    if (!cell) continue;
    cell.shipTests.runs++;
    const ms = event.data.ms;
    if (typeof ms === "number" && Number.isFinite(ms)) cell.shipTests.ms += Math.max(0, ms);
  }

  // ---------- Found in Try it ----------
  for (const event of input.events) {
    if (event.type !== "feedback") continue;
    const cell = cellAt(event.projectId, event.at);
    if (!cell) continue;
    const m = cell.missed;
    m.sendBacks++;
    const reading = feedbackReading(event.data);
    if (reading.kind === "read") {
      m.read++;
      m.bugs += bugPoints(reading.points);
      continue;
    }
    // An older Send back that opened an amendment: the amendment's points are its reading.
    const amendment = isObject(event.data) && typeof event.data.amendment === "string"
      ? input.amendments.get(event.data.amendment)
      : undefined;
    if (reading.kind === "not-recorded" && Array.isArray(amendment) && amendment.length > 0) {
      m.read++;
      m.bugs += bugPoints(amendment);
    }
  }

  // ---------- Weeks ----------
  const list = [...cells.values()].sort((a, b) =>
    a.week === b.week ? order.get(a.projectId)! - order.get(b.projectId)! : a.week < b.week ? 1 : -1);
  let newest = mondayOf(localDate(input.now.toISOString()));
  if (list.length > 0 && list[0]!.week > newest) newest = list[0]!.week;
  const oldest = list.at(-1)?.week ?? newest;
  const weeks: string[] = [];
  for (let week = newest; week >= oldest; week = addDays(week, -7)) weeks.push(week);
  return { weeks, cells: list, starts };
}
