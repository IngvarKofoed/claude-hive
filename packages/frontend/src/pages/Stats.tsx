import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  TESTER_OUTCOMES,
  addCost,
  dollarsOf,
  gapOf,
  levelsTotal,
  mondayOf,
  perCatch,
  SPEND_ROLES,
  emptyCost,
  sumCells,
  tokensOf,
  type CatchPick,
  type Cost,
  type Gap,
  type Levels,
  type ProjectSummary,
  type RoleInfo,
  type StatsCell,
  type StatsFigures,
  type StatsStart,
  type StatsView,
} from "@hive/shared";
import { ownBackend, type Backend } from "../api/backend";
import { useBackendNames } from "../components/backendNames";
import { sliceOf, useEveryBackend } from "../components/everyBackend";
import { mergeStats } from "../components/statsMerge";
import { Header } from "../components/Header";
import { useProjectFilter } from "../components/projectFilterContext";
import { Button } from "../components/ui/Button";
import { Panel } from "../components/ui/Panel";
import { ProjectMark } from "../components/ui/ProjectMark";
import {
  IN_SPEC_WRITER,
  IN_SPEC_WRITER_SESSION,
  MATRIX_KEY,
  MATRIX_NOTE,
  NOT_RECORDED,
  NOT_RECORDED_BEFORE_SEEDER,
  NOT_RECORDED_BEFORE_TESTER,
  SOME_NOT_RECORDED,
  TESTER_OUTCOME_WORDS,
  SPEND_NOTE,
  SHIP_TESTS_NOTE,
  TEST_TIME_NOTE,
  THIS_WEEK,
  coverageLine,
  nBeforeTester,
  plural,
  sendBacksRead,
  shareText,
  spendOrder,
  spendRoleName,
  startLine,
  turnsRolesLine,
  weekLabel,
  leftOutLine,
  type RowKind,
} from "../components/statsWords";
import { NO_FIGURE, approxDollars, exactTokens, minutesText, tokenCount } from "../components/tokenWords";
import styles from "./Stats.module.css";

// The Stats page (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md): what the check roles cost against
// what they catch. It fetches once and adds the shown projects' cells up itself, so the Projects filter needs no fetch.

type RowsBy = "week" | "project";

interface Row {
  key: string;
  kind: RowKind;
  /** A week row's Monday. */
  week?: string;
  project?: ProjectSummary;
  /** The project's machine, with more than one backend. */
  machine?: string | null;
  cells: StatsCell[];
}

const ROLE_NAMES = ["reviewer", "tester", "seeder", "spec-reviewer"] as const;

// ---------- Picks: what each kind of catch is set against ----------

type Pick = (c: StatsFigures) => CatchPick;
const PICKS = {
  reviewerFailed: (c) => ({ cost: c.reviewer.cost, catches: c.reviewer.failedRounds, complete: true }),
  reviewerBugs: (c) => ({ cost: c.reviewer.cost, catches: c.reviewer.bugs, complete: true }),
  reviewerSmall: (c) => ({ cost: c.reviewer.cost, catches: c.reviewer.smallBugs, complete: c.reviewer.smallMissing === 0 }),
  reviewerIssues: (c) => ({ cost: c.reviewer.cost, catches: levelsTotal(c.reviewer.issues), complete: true }),
  testerFailed: (c) => ({ cost: c.tester.cost, catches: c.tester.failed, complete: true }),
  testerIssues: (c) => ({ cost: c.tester.cost, catches: levelsTotal(c.tester.issues), complete: true }),
  fixes: (c) => ({ cost: c.specReview.cost, catches: c.specReview.fixes, complete: true }),
  decisions: (c) => ({ cost: c.specReview.cost, catches: c.specReview.decisions, complete: true }),
  checkBugs: (c) => ({
    cost: addCost(addCost(c.reviewer.cost, c.tester.cost), c.seeder.inCheck),
    catches: c.reviewer.bugs + c.tester.failed,
    complete: true,
  }),
} satisfies Record<string, Pick>;

// ---------- Small pieces ----------

/** A figure and its gap: "Not recorded" for all of it, the figure with "some not recorded" under it for part. */
function Fig({ gap, children }: { gap: Gap; children: ReactNode }) {
  if (gap === "all") return <span className={styles.notRecorded}>{NOT_RECORDED}</span>;
  return (
    <>
      {children}
      {gap === "some" ? <span className={styles.sub}><i className={styles.notRecorded}>{SOME_NOT_RECORDED}</i></span> : null}
    </>
  );
}

const timeText = (cost: Cost) => (cost.turns === 0 ? "0 min" : minutesText(cost.ms));
const tokensGap = (cost: Cost) => gapOf(cost.turns, cost.tokensMissing);
const timeGap = (cost: Cost) => gapOf(cost.turns, cost.timeMissing);

function TimeCell({ cost }: { cost: Cost }) {
  return (
    <td>
      <Fig gap={timeGap(cost)}>{timeText(cost)}</Fig>
    </td>
  );
}
/** Of which tests: the time with its share of the cost's own time under it; "Not recorded" for turns with no test time. */
function TestsInner({ cost, extraMs = 0 }: { cost: Cost; extraMs?: number }) {
  if (cost.turns === 0 && extraMs === 0) return <span className={styles.none}>{NO_FIGURE}</span>;
  const whole = cost.ms + extraMs;
  const testMs = cost.testMs + extraMs;
  return (
    <Fig gap={cost.turns === 0 ? "none" : gapOf(cost.turns, cost.testMissing)}>
      {minutesText(testMs)}
      {whole > 0 ? <span className={styles.sub}>{shareText(testMs, whole)} of its time</span> : null}
    </Fig>
  );
}
function TestsCell({ cost }: { cost: Cost }) {
  return (
    <td>
      <TestsInner cost={cost} />
    </td>
  );
}
function TokensCell({ cost }: { cost: Cost }) {
  return (
    <td title={tokensGap(cost) === "all" ? undefined : exactTokens(tokensOf(cost))}>
      <Fig gap={tokensGap(cost)}>{tokenCount(tokensOf(cost))}</Fig>
    </td>
  );
}
function DollarsCell({ cost }: { cost: Cost }) {
  return (
    <td className={styles.dollars}>
      <Fig gap={tokensGap(cost)}>{approxDollars(dollarsOf(cost))}</Fig>
    </td>
  );
}
/** Time, Tokens and ≈ Dollars of one cost. */
function CostCells({ cost }: { cost: Cost }) {
  return (
    <>
      <TimeCell cost={cost} />
      <TokensCell cost={cost} />
      <DollarsCell cost={cost} />
    </>
  );
}

/** A dollars-per-catch figure with its coverage line when a cell was left out. */
function PerCatchText({ cells, pick, kind }: { cells: StatsCell[]; pick: Pick; kind: RowKind }) {
  const per = perCatch(cells, pick);
  const coverage = coverageLine(kind, per.used, per.spans);
  return (
    <>
      {per.dollars === null ? NO_FIGURE : approxDollars(per.dollars)}
      {coverage ? <span className={styles.sub}>{coverage}</span> : null}
    </>
  );
}

function Tile({ label, children, each }: { label: string; children: ReactNode; each?: ReactNode }) {
  return (
    <div className={styles.tile}>
      <span className={styles.tileLabel}>{label}</span>
      <span className={styles.tileValue}>{children}</span>
      {each ? <span className={styles.tileEach}>{each}</span> : null}
    </div>
  );
}

/** A role's whole cost on its Rounds tile: "≈ $4.20 in all", or "Not recorded", never a 0 for a cost nobody counted. */
function InAllText({ cost }: { cost: Cost }) {
  return <Fig gap={tokensGap(cost)}>{approxDollars(dollarsOf(cost))} in all</Fig>;
}

function EachText({ cells, pick }: { cells: StatsCell[]; pick: Pick }) {
  return (
    <>
      <PerCatchText cells={cells} pick={pick} kind="all" /> each
    </>
  );
}

const levelsText = (l: Levels) =>
  `${l.minor} minor · ${l.signoff} changed what you signed off · ${l.severe} severe · ${l.notJudged} not judged`;

// ---------- Rows ----------

function startsIn(week: string, starts: StatsView["starts"], which: StatsStart[]): string[] {
  const lines: string[] = [];
  for (const s of which) {
    const date = starts[s];
    if (date && mondayOf(date) === week) lines.push(startLine(s, date));
  }
  return lines;
}

interface TableProps {
  label: string;
  /** "Week" or "Project" is the first heading; these follow. */
  heads: string[];
  rows: Row[];
  total: Row;
  by: RowsBy;
  view: StatsView;
  weekNotes: StatsStart[];
  firstWeek: string | undefined;
  /** The row's figure cells. */
  cells: (row: Row, figures: StatsFigures) => ReactNode;
  /** The first column stays in view while the others scroll sideways. */
  stickyFirst?: boolean;
}

function RowsTable({ label, heads, rows, total, by, view, weekNotes, firstWeek, cells, stickyFirst }: TableProps) {
  return (
    <div className={styles.tableScroll}>
      <table className={stickyFirst ? `${styles.table} ${styles.stickyFirst}` : styles.table} aria-label={label}>
        <thead>
          <tr>
            <th>{by === "week" ? "Week" : "Project"}</th>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row" className={styles.rowLabel}>
                {row.project ? (
                  <span className={styles.projectName}>
                    <ProjectMark color={row.project.color} icon={row.project.icon} size="sm" />
                    {row.project.name}
                    {row.machine ? <span className={styles.machine}>{row.machine}</span> : null}
                  </span>
                ) : (
                  <>
                    {weekLabel(row.week!)}
                    {row.week === firstWeek ? <span className={styles.sub}>{THIS_WEEK}</span> : null}
                    {startsIn(row.week!, view.starts, weekNotes).map((line) => (
                      <span key={line} className={styles.sub}>
                        {line}
                      </span>
                    ))}
                  </>
                )}
              </th>
              {cells(row, sumCells(row.cells))}
            </tr>
          ))}
          <tr className={styles.totalRow}>
            <th scope="row" className={styles.rowLabel}>
              Total
            </th>
            {cells(total, sumCells(total.cells))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------- The page ----------

interface BackendStats {
  view: StatsView;
  roles: RoleInfo[];
}

export function Stats() {
  const { nameOf } = useBackendNames();
  const [by, setBy] = useState<RowsBy>("week");
  const { isShown, filtered, projects: filterProjects, showAll } = useProjectFilter();
  const slices = useEveryBackend<BackendStats>(
    async (api) => {
      const view = await api.stats();
      // The panels just have no description line without the roles.
      const roles = await api.roles().then((r) => r.roles, () => []);
      return { view, roles };
    },
    () => false,
  );
  const several = slices.length > 1;
  // Each backend's projects, only to name a project's machine on its row.
  const projectSlices = useEveryBackend<ProjectSummary[]>(
    async (api) => (await api.listProjects()).projects,
    (event) => event.type === "project.updated" || event.type === "project.deleted",
    { enabled: several },
  );

  useEffect(() => {
    document.title = "Stats · Claude Hive";
  }, []);

  const answered = slices.filter((slice) => slice.data !== null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => mergeStats(answered.map((slice) => slice.data!.view)), [slices]);
  const roles = answered.find((slice) => slice.data!.roles.length > 0)?.data!.roles ?? [];
  const leftOut = slices.filter((slice) => slice.data === null && slice.loaded).map((slice) => nameOf(slice.backend));
  // With one backend the error is its own, as before; with several, a backend that never answered is named in the line.
  const error = !several ? (sliceOf(slices, ownBackend())?.error ?? null) : answered.length === 0 && slices.every((s) => s.loaded) ? "Could not read the stats." : null;

  const shown = useMemo(() => (view ? view.cells.filter((c) => isShown(c.projectId)) : []), [view, isShown]);
  const machineOf = (project: ProjectSummary): Backend | undefined =>
    projectSlices.find((slice) => slice.data?.some((p) => p.id === project.id))?.backend;
  const projects = several ? projectSlices.flatMap((slice) => slice.data ?? []) : filterProjects;
  const rows = ((): Row[] => {
    if (!view) return [];
    if (by === "week") {
      return view.weeks.map((week) => ({ key: week, kind: "week", week, cells: shown.filter((c) => c.week === week) }));
    }
    return projects
      .filter((p) => isShown(p.id))
      .map((project) => ({
        key: project.id,
        kind: "project" as const,
        project,
        machine: several ? (machineOf(project) ? nameOf(machineOf(project)!) : null) : null,
        cells: shown.filter((c) => c.projectId === project.id),
      }))
      .filter((r) => r.cells.length > 0);
  })();
  const total: Row = { key: "total", kind: "all", cells: shown };
  const all = useMemo(() => sumCells(shown), [shown]);

  const shownCount = projects.filter((p) => isShown(p.id)).length;
  const describe = (name: string) => roles.find((r) => r.name === name)?.description ?? null;

  const common = { rows, total, by, view: view!, firstWeek: view?.weeks[0] };

  return (
    <>
      <Header />
      <main className={styles.main}>
        <div className={styles.head}>
          <div>
            <h1 className={styles.title}>Stats</h1>
            <p className={styles.subtitle}>
              What every role costs, and what the reviewer, tester, seeder and blind spec review catch for theirs.
              Dollars are estimated at API list prices, from the Tokens page's table.
            </p>
          </div>
          <div className={styles.controls}>
            <span className={styles.controlLabel} id="stats-rows">
              Rows
            </span>
            <div className={styles.choice} role="group" aria-labelledby="stats-rows">
              <Button compact aria-pressed={by === "week"} onClick={() => setBy("week")}>
                By week
              </Button>
              <Button compact aria-pressed={by === "project"} onClick={() => setBy("project")}>
                By project
              </Button>
            </div>
          </div>
        </div>
        {filtered ? (
          <p className={styles.filterLine}>
            {shownCount} of {projects.length} projects shown, from the Projects filter.{" "}
            <Button variant="ghost" compact onClick={showAll}>
              Show all
            </Button>
          </p>
        ) : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {leftOut.length > 0 && view ? <p className={styles.muted}>{leftOutLine(leftOut)}</p> : null}
        {!view && !error ? <p className={styles.muted}>Loading the stats…</p> : null}
        {view ? (
          <>
            <WhereTheMoneyGoes all={all} />
            <RoleMatrix {...common} all={all} />
            <TestTime {...common} all={all} />
            <Overview all={all} cells={shown} />
            <CheckCaught {...common} cells={shown} />
            <ReviewerPanel {...common} all={all} cells={shown} description={describe("reviewer")} />
            <TesterPanel {...common} all={all} cells={shown} description={describe("tester")} />
            <SeederPanel {...common} all={all} description={describe("seeder")} />
            <SpecReviewPanel {...common} all={all} cells={shown} description={describe("spec-reviewer")} />
            <Fold />
          </>
        ) : null}
      </main>
    </>
  );
}

// ---------- Where the money goes ----------

const CHECK_SWATCH: Record<string, string> = {
  reviewer: styles.segReviewer!,
  tester: styles.segTester!,
  seeder: styles.segSeeder!,
  "spec-reviewer": styles.segSpecReview!,
};

function WhereTheMoneyGoes({ all }: { all: StatsFigures }) {
  const hive = all.hive.cost;
  const hiveDollars = dollarsOf(hive);
  const keys = spendOrder([...SPEND_ROLES, ...Object.keys(all.roles)]);
  const gap = tokensGap(hive);
  const bar = (fraction: number, fill: string) => (
    <svg className={styles.shareBar} viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">
      <rect className={styles.barTrack} x={0} y={0} width={100} height={1} />
      <rect className={fill} x={0} y={0} width={Math.max(0, Math.min(1, fraction)) * 100} height={1} />
    </svg>
  );
  const shareCell = (cost: Cost, fill: string) => {
    const g = tokensGap(cost);
    const text = cost.turns === 0 ? NO_FIGURE : shareText(dollarsOf(cost), hiveDollars);
    const fraction = cost.turns === 0 || hiveDollars <= 0 ? 0 : dollarsOf(cost) / hiveDollars;
    return (
      <td className={styles.shareCell}>
        <span className={styles.shareInner}>
          <span className={styles.shareText}>
            <Fig gap={g}>{text}</Fig>
          </span>
          {g === "all" ? null : bar(fraction, fill)}
        </span>
      </td>
    );
  };
  return (
    <Panel aria-label="Where the money goes" title="Where the money goes">
      <div className={styles.total}>
        <div className={styles.totalMain}>
          <span className={styles.totalLabel}>The hive's spend</span>
          <span className={styles.totalFigure}>
            <Fig gap={gap}>{approxDollars(hiveDollars)}</Fig>
          </span>
          <span className={styles.totalSub}>
            <span>
              <Fig gap={gap}>{tokenCount(tokensOf(hive))} tokens</Fig>
            </span>
            <span>
              <Fig gap={timeGap(hive)}>{timeText(hive)}</Fig>
            </span>
            <span>{turnsRolesLine(hive.turns, keys.length)}</span>
          </span>
        </div>
      </div>
      <div className={styles.tableScroll}>
        <table className={styles.table} aria-label="Where the money goes by role">
          <thead>
            <tr>
              <th>Role</th>
              <th>Turns</th>
              <th>Time</th>
              <th>Of which tests</th>
              <th>Tokens</th>
              <th title="Estimated at API list prices">≈ Dollars</th>
              <th>Share of the hive's spend</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const cost = all.roles[key] ?? emptyCost();
              const swatch = CHECK_SWATCH[key];
              return (
                <tr key={key}>
                  <th scope="row" className={styles.rowLabel}>
                    <span className={styles.projectName}>
                      <span className={swatch ? `${styles.swatch} ${swatch}` : `${styles.swatch} ${styles.swatchEmpty}`} aria-hidden="true" />
                      <span>
                        {spendRoleName(key)}
                        {IN_SPEC_WRITER.has(key) ? <span className={styles.sub}>{IN_SPEC_WRITER_SESSION}</span> : null}
                      </span>
                    </span>
                  </th>
                  <td>{cost.turns}</td>
                  <TimeCell cost={cost} />
                  <TestsCell cost={cost} />
                  <TokensCell cost={cost} />
                  <DollarsCell cost={cost} />
                  {shareCell(cost, swatch ?? styles.shareFill!)}
                </tr>
              );
            })}
            <tr className={styles.totalRow}>
              <th scope="row" className={styles.rowLabel}>
                Total
              </th>
              <td>{hive.turns}</td>
              <TimeCell cost={hive} />
              <TestsCell cost={hive} />
              <TokensCell cost={hive} />
              <DollarsCell cost={hive} />
              {shareCell(hive, styles.shareFill!)}
            </tr>
            <tr className={styles.apartRow}>
              <th scope="row" className={styles.rowLabel}>
                Ship's tests
              </th>
              <td>{plural(all.shipTests.runs, "run")}</td>
              <td>{minutesText(all.shipTests.ms)}</td>
              <td>{minutesText(all.shipTests.ms)}</td>
              <td className={styles.none}>{NO_FIGURE}</td>
              <td className={`${styles.dollars} ${styles.none}`}>{NO_FIGURE}</td>
              <td className={styles.none}>{NO_FIGURE}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={styles.note}>{SPEND_NOTE}</p>
      <p className={styles.note}>{SHIP_TESTS_NOTE}</p>
    </Panel>
  );
}

// ---------- Every role by week / by project ----------

function RoleMatrix({ all, ...table }: Common & { all: StatsFigures }) {
  const keys = spendOrder([...SPEND_ROLES, ...Object.keys(all.roles)]);
  const title = table.by === "week" ? "Every role by week" : "Every role by project";
  return (
    <Panel aria-label={title} title={title}>
      <RowsTable
        {...table}
        label={title}
        heads={[...keys.map(spendRoleName), "Total"]}
        weekNotes={["tokens"]}
        stickyFirst
        cells={(_row, f) => {
          const rowDollars = dollarsOf(f.hive.cost);
          return (
            <>
              {keys.map((key) => {
                const cost = f.roles[key] ?? emptyCost();
                const d = dollarsOf(cost);
                return (
                  <td
                    key={key}
                    data-share={rowDollars > 0 ? String(Math.round((d / rowDollars) * 10)) : "0"}
                    title={rowDollars > 0 ? `${shareText(d, rowDollars)} of the row` : undefined}
                  >
                    {cost.turns === 0 ? <span className={styles.none}>{NO_FIGURE}</span> : <Fig gap={tokensGap(cost)}>{approxDollars(d)}</Fig>}
                  </td>
                );
              })}
              <td className={styles.matrixTotal}>
                <Fig gap={tokensGap(f.hive.cost)}>{approxDollars(dollarsOf(f.hive.cost))}</Fig>
              </td>
            </>
          );
        }}
      />
      <p className={styles.note}>{MATRIX_NOTE}</p>
      <p className={styles.key}>
        <span className={styles.ramp} aria-hidden="true" />
        {MATRIX_KEY}
      </p>
    </Panel>
  );
}

// ---------- Time in tests by week / by project ----------

function TestTime({ all, ...table }: Common & { all: StatsFigures }) {
  // Every role with recorded test time anywhere in the shown figures.
  const keys = spendOrder([...SPEND_ROLES, ...Object.keys(all.roles)]).filter((key) => (all.roles[key]?.testMs ?? 0) > 0);
  const title = table.by === "week" ? "Time in tests by week" : "Time in tests by project";
  return (
    <Panel aria-label={title} title={title}>
      <RowsTable
        {...table}
        label={title}
        heads={[...keys.map(spendRoleName), "Ship's tests", "Total"]}
        weekNotes={["tests"]}
        stickyFirst
        cells={(_row, f) => {
          const ship = f.shipTests.ms;
          return (
            <>
              {keys.map((key) => (
                <td key={key}>
                  <TestsInner cost={f.roles[key] ?? emptyCost()} />
                </td>
              ))}
              <td>{minutesText(ship)}</td>
              <td className={styles.matrixTotal}>
                <TestsInner cost={f.hive.cost} extraMs={ship} />
              </td>
            </>
          );
        }}
      />
      <p className={styles.note}>{TEST_TIME_NOTE}</p>
    </Panel>
  );
}

// ---------- Cost against catches ----------

type Common = Omit<TableProps, "label" | "heads" | "cells" | "weekNotes">;

function fourCost(f: StatsFigures): Cost {
  return addCost(addCost(addCost(f.reviewer.cost, f.tester.cost), f.seeder.cost), f.specReview.cost);
}

function Overview({ all, cells }: { all: StatsFigures; cells: StatsCell[] }) {
  const four = fourCost(all);
  const hive = dollarsOf(all.hive.cost);
  const roleCosts: { key: string; cost: Cost; className: string; name: string }[] = [
    { key: "reviewer", cost: all.reviewer.cost, className: styles.segReviewer!, name: "Reviewer" },
    { key: "tester", cost: all.tester.cost, className: styles.segTester!, name: "Tester" },
    { key: "seeder", cost: all.seeder.cost, className: styles.segSeeder!, name: "Seeder" },
    { key: "specReview", cost: all.specReview.cost, className: styles.segSpecReview!, name: "Blind spec review" },
  ];
  const sum = roleCosts.reduce((n, r) => n + dollarsOf(r.cost), 0);
  let x = 0;
  const share = hive > 0 ? `${Math.round((dollarsOf(four) / hive) * 100)}% of the hive's spend` : `${NO_FIGURE} of the hive's spend`;
  const fourGap = tokensGap(four);
  const ranText = (n: number, one: string) => plural(n, one);

  const catchRow = (role: string, label: string, f: (c: StatsFigures) => number, pick: Pick, gap?: Gap) => {
    const n = f(all);
    return (
      <tr key={`${role} ${label}`} className={styles.catchRow}>
        <th scope="row" className={styles.catchLabel}>
          {label}
        </th>
        <td colSpan={4} />
        <td>{gap && gap !== "none" ? <Fig gap={gap}>{n}</Fig> : n}</td>
        <td>
          <PerCatchText cells={cells} pick={pick} kind="all" />
        </td>
      </tr>
    );
  };
  const testerRounds = TESTER_OUTCOMES.reduce((n, o) => n + all.tester.outcomes[o], 0);
  const testerGap = gapOf(all.reviewer.rounds, all.tester.before);
  const smallGap = gapOf(all.reviewer.rounds, all.reviewer.smallMissing);

  return (
    <Panel aria-label="Cost against catches" title="Cost against catches">
      <div className={styles.total}>
        <div className={styles.totalMain}>
          <span className={styles.totalLabel}>The four roles together</span>
          <span className={styles.totalFigure}>
            <Fig gap={fourGap}>{approxDollars(dollarsOf(four))}</Fig>
          </span>
          <span className={styles.totalSub}>
            <span>
              <Fig gap={fourGap}>{tokenCount(tokensOf(four))} tokens</Fig>
            </span>
            <span>
              <Fig gap={timeGap(four)}>{timeText(four)}</Fig>
            </span>
            <span>{share}</span>
          </span>
        </div>
        <div className={styles.barWrap}>
          <svg className={styles.costBar} viewBox="0 0 100 1" preserveAspectRatio="none" role="img" aria-label="Dollars by role">
            <rect className={styles.barTrack} x={0} y={0} width={100} height={1} />
            {sum > 0
              ? roleCosts.map((r) => {
                  const w = (dollarsOf(r.cost) / sum) * 100;
                  const rect = <rect key={r.key} className={r.className} x={x} y={0} width={w} height={1} />;
                  x += w;
                  return rect;
                })
              : null}
          </svg>
          <ul className={styles.legend}>
            {roleCosts.map((r) => (
              <li key={r.key} className={styles.legendItem}>
                <span className={`${styles.swatch} ${r.className}`} aria-hidden="true" />
                {r.name} {sum > 0 ? approxDollars(dollarsOf(r.cost)) : ""}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className={styles.tableScroll}>
        <table className={styles.table} aria-label="Cost against catches by role">
          <thead>
            <tr>
              <th>Role</th>
              <th>Ran</th>
              <th>Time</th>
              <th>Tokens</th>
              <th title="Estimated at API list prices">≈ Dollars</th>
              <th>How many</th>
              <th>≈ Dollars a catch</th>
            </tr>
          </thead>
          <tbody>
            <tr className={styles.roleRow}>
              <th scope="row" className={styles.rowLabel}>Reviewer</th>
              <td>{ranText(all.reviewer.rounds, "round")}</td>
              <CostCells cost={all.reviewer.cost} />
              <td colSpan={2} />
            </tr>
            {catchRow("reviewer", "Failed rounds", (f) => f.reviewer.failedRounds, PICKS.reviewerFailed)}
            {catchRow("reviewer", "Bugs", (f) => f.reviewer.bugs, PICKS.reviewerBugs)}
            {catchRow("reviewer", "Small bugs", (f) => f.reviewer.smallBugs, PICKS.reviewerSmall, smallGap)}
            {catchRow("reviewer", "Spec issues", (f) => levelsTotal(f.reviewer.issues), PICKS.reviewerIssues)}
            <tr className={styles.roleRow}>
              <th scope="row" className={styles.rowLabel}>Tester</th>
              <td>
                {testerGap === "all" ? (
                  <span className={styles.notRecorded}>{NOT_RECORDED_BEFORE_TESTER}</span>
                ) : (
                  <>
                    {ranText(testerRounds, "round")}
                    {testerGap === "some" ? <span className={styles.sub}><i className={styles.notRecorded}>{nBeforeTester(all.tester.before)}</i></span> : null}
                  </>
                )}
              </td>
              <CostCells cost={all.tester.cost} />
              <td colSpan={2} />
            </tr>
            {catchRow("tester", "Failed bullets", (f) => f.tester.failed, PICKS.testerFailed)}
            {catchRow("tester", "Spec issues", (f) => levelsTotal(f.tester.issues), PICKS.testerIssues)}
            <tr className={styles.roleRow}>
              <th scope="row" className={styles.rowLabel}>Seeder</th>
              <td>{ranText(all.seeder.cost.turns, "run")}</td>
              <CostCells cost={all.seeder.cost} />
              <td colSpan={2} className={styles.noCatch}>
                Catches nothing itself. Its data is what the tester and you start from.
              </td>
            </tr>
            <tr className={styles.roleRow}>
              <th scope="row" className={styles.rowLabel}>Blind spec review</th>
              <td>{ranText(all.specReview.reviews, "review")}</td>
              <CostCells cost={all.specReview.cost} />
              <td colSpan={2} />
            </tr>
            {catchRow("specReview", "Fixes", (f) => f.specReview.fixes, PICKS.fixes)}
            {catchRow("specReview", "Decisions", (f) => f.specReview.decisions, PICKS.decisions)}
            <tr className={`${styles.roleRow} ${styles.totalRow}`}>
              <th scope="row" className={styles.rowLabel}>All four</th>
              <td />
              <CostCells cost={four} />
              <td colSpan={2} />
            </tr>
          </tbody>
        </table>
      </div>
      <p className={styles.note}>
        The costs per catch don't add up: each kind of catch is set against the role's whole cost.
      </p>
    </Panel>
  );
}

// ---------- What Check caught and missed ----------

function CheckCaught({ cells: _shown, ...props }: Common & { cells: StatsCell[] }) {
  return (
    <Panel aria-label="What Check caught and missed" title="What Check caught and missed">
      <RowsTable
        {...props}
        label="What Check caught and missed"
        heads={["Rounds", "Time", "≈ Dollars", "Reviewer's bugs", "Tester's failed bullets", "Bugs caught", "≈ Dollars a bug caught", "Found in Try it"]}
        weekNotes={["tokens", "tester", "seeder"]}
        cells={(row, f) => {
          const cost = addCost(addCost(f.reviewer.cost, f.tester.cost), f.seeder.inCheck);
          return (
            <>
              <td>{f.reviewer.rounds}</td>
              <TimeCell cost={cost} />
              <DollarsCell cost={cost} />
              <td>{f.reviewer.bugs}</td>
              <td>{f.tester.failed}</td>
              <td className={styles.strong}>{f.reviewer.bugs + f.tester.failed}</td>
              <td>
                <PerCatchText cells={row.cells} pick={PICKS.checkBugs} kind={row.kind} />
              </td>
              <td>
                {f.missed.bugs}
                {f.missed.read < f.missed.sendBacks ? (
                  <span className={styles.sub}>{sendBacksRead(f.missed.read, f.missed.sendBacks)}</span>
                ) : null}
              </td>
            </>
          );
        }}
      />
    </Panel>
  );
}

// ---------- Role panels ----------

function RoleHead({ name, description, cost, accent }: { name: string; description: string | null; cost: Cost; accent: string }) {
  return (
    <div className={styles.roleHead}>
      <div className={styles.roleTitle}>
        <span className={`${styles.swatch} ${accent}`} aria-hidden="true" />
        <h2 className={styles.roleName}>{name}</h2>
        {description ? <p className={styles.roleLine}>{description}</p> : null}
      </div>
      <span className={styles.roleTotal}>
        <Fig gap={tokensGap(cost)}>{approxDollars(dollarsOf(cost))}</Fig>
      </span>
    </div>
  );
}

type PanelProps = Common & { all: StatsFigures; description: string | null };

function ReviewerPanel({ all, cells, description, ...table }: PanelProps & { cells: StatsCell[] }) {
  const r = all.reviewer;
  const smallGap = gapOf(r.rounds, r.smallMissing);
  return (
    <Panel aria-label="Reviewer">
      <RoleHead name="Reviewer" description={description} cost={r.cost} accent={styles.segReviewer!} />
      <div className={styles.tiles}>
        <Tile label="Rounds" each={<InAllText cost={r.cost} />}>{r.rounds}</Tile>
        <Tile label="Failed rounds" each={<EachText cells={cells} pick={PICKS.reviewerFailed} />}>{r.failedRounds}</Tile>
        <Tile label="Bugs" each={<EachText cells={cells} pick={PICKS.reviewerBugs} />}>{r.bugs}</Tile>
        <Tile label="Small bugs" each={<EachText cells={cells} pick={PICKS.reviewerSmall} />}>
          <Fig gap={smallGap}>{r.smallBugs}</Fig>
        </Tile>
        <Tile label="Spec issues" each={<><EachText cells={cells} pick={PICKS.reviewerIssues} /><span className={styles.sub}>{levelsText(r.issues)}</span></>}>
          {levelsTotal(r.issues)}
        </Tile>
      </div>
      <RowsTable
        {...table}
        label="Reviewer by row"
        heads={["Rounds", "Time", "Tokens", "≈ Dollars", "Failed rounds", "Bugs", "Small bugs", "Minor", "Changed what you signed off", "Severe", "Not judged"]}
        weekNotes={["tokens", "smallBugs"]}
        cells={(_row, f) => (
          <>
            <td>{f.reviewer.rounds}</td>
            <CostCells cost={f.reviewer.cost} />
            <td>{f.reviewer.failedRounds}</td>
            <td>{f.reviewer.bugs}</td>
            <td>
              <Fig gap={gapOf(f.reviewer.rounds, f.reviewer.smallMissing)}>{f.reviewer.smallBugs}</Fig>
            </td>
            <td>{f.reviewer.issues.minor}</td>
            <td>{f.reviewer.issues.signoff}</td>
            <td>{f.reviewer.issues.severe}</td>
            <td>{f.reviewer.issues.notJudged}</td>
          </>
        )}
      />
    </Panel>
  );
}

function TesterPanel({ all, cells, description, ...table }: PanelProps & { cells: StatsCell[] }) {
  const t = all.tester;
  const rounds = TESTER_OUTCOMES.reduce((n, o) => n + t.outcomes[o], 0);
  const didntRun = TESTER_OUTCOMES.filter((o) => o !== "checked");
  return (
    <Panel aria-label="Tester">
      <RoleHead name="Tester" description={description} cost={t.cost} accent={styles.segTester!} />
      <div className={styles.tiles}>
        <Tile label="Rounds" each={<InAllText cost={t.cost} />}>{rounds}</Tile>
        <Tile label="Failed bullets" each={<EachText cells={cells} pick={PICKS.testerFailed} />}>{t.failed}</Tile>
        <Tile label="Passed bullets">{t.passed}</Tile>
        <Tile label="Can't verify">{t.cantVerify}</Tile>
        <Tile label="Spec issues" each={<><EachText cells={cells} pick={PICKS.testerIssues} /><span className={styles.sub}>{levelsText(t.issues)}</span></>}>
          {levelsTotal(t.issues)}
        </Tile>
        <div className={styles.tile} aria-label="Didn't run">
          <span className={styles.tileLabel}>Didn't run</span>
          <ul className={styles.reasons}>
            {didntRun.map((o) => (
              <li key={o}>
                {TESTER_OUTCOME_WORDS[o]}: {t.outcomes[o]}
              </li>
            ))}
          </ul>
        </div>
        <Tile label="Before the tester">{t.before}</Tile>
      </div>
      <RowsTable
        {...table}
        label="Tester by row"
        heads={["Rounds", "Time", "Tokens", "≈ Dollars", "Failed", "Passed", "Can't verify", "Spec issues", "Didn't run"]}
        weekNotes={["tokens", "tester"]}
        cells={(_row, f) => {
          const gap = gapOf(f.reviewer.rounds, f.tester.before);
          if (gap === "all") {
            return (
              <td colSpan={9}>
                <span className={styles.notRecorded}>{NOT_RECORDED_BEFORE_TESTER}</span>
              </td>
            );
          }
          const n = TESTER_OUTCOMES.reduce((sum, o) => sum + f.tester.outcomes[o], 0);
          const skipped = n - f.tester.outcomes.checked;
          return (
            <>
              <td>
                {n}
                {gap === "some" ? <span className={styles.sub}><i className={styles.notRecorded}>{nBeforeTester(f.tester.before)}</i></span> : null}
              </td>
              <CostCells cost={f.tester.cost} />
              <td>{f.tester.failed}</td>
              <td>{f.tester.passed}</td>
              <td>{f.tester.cantVerify}</td>
              <td>{levelsTotal(f.tester.issues)}</td>
              <td>{skipped}</td>
            </>
          );
        }}
      />
    </Panel>
  );
}

function SeederPanel({ all, description, ...table }: PanelProps) {
  const s = all.seeder;
  const seederStart = table.view.starts.seeder;
  const beforeSeeder = (row: Row) =>
    seederStart === null ? row.kind !== "project" : row.kind === "week" && row.week! < mondayOf(seederStart);
  return (
    <Panel aria-label="Seeder">
      <RoleHead name="Seeder" description={description} cost={s.cost} accent={styles.segSeeder!} />
      <p className={styles.costOnly}>Cost only: it catches nothing itself.</p>
      <RowsTable
        {...table}
        label="Seeder by row"
        heads={["Runs", "Time", "Tokens", "≈ Dollars", "≈ Dollars in Check"]}
        weekNotes={["tokens", "seeder"]}
        cells={(row, f) =>
          beforeSeeder(row) ? (
            <td colSpan={5}>
              <span className={styles.notRecorded}>{NOT_RECORDED_BEFORE_SEEDER}</span>
            </td>
          ) : (
            <>
              <td>{f.seeder.cost.turns}</td>
              <CostCells cost={f.seeder.cost} />
              <DollarsCell cost={f.seeder.inCheck} />
            </>
          )
        }
      />
    </Panel>
  );
}

function SpecReviewPanel({ all, cells, description, ...table }: PanelProps & { cells: StatsCell[] }) {
  const b = all.specReview;
  return (
    <Panel aria-label="Blind spec review">
      <RoleHead name="Blind spec review" description={description} cost={b.cost} accent={styles.segSpecReview!} />
      <div className={styles.tiles}>
        <Tile label="Reviews" each={<InAllText cost={b.cost} />}>{b.reviews}</Tile>
        <Tile label="Fixes" each={<EachText cells={cells} pick={PICKS.fixes} />}>{b.fixes}</Tile>
        <Tile label="Decisions" each={<EachText cells={cells} pick={PICKS.decisions} />}>{b.decisions}</Tile>
        <Tile label="Found nothing to change">{b.nothing}</Tile>
      </div>
      <RowsTable
        {...table}
        label="Blind spec review by row"
        heads={["Reviews", "Time", "Tokens", "≈ Dollars", "Fixes", "Decisions", "Found nothing to change"]}
        weekNotes={["tokens"]}
        cells={(_row, f) => (
          <>
            <td>{f.specReview.reviews}</td>
            <CostCells cost={f.specReview.cost} />
            <td>{f.specReview.fixes}</td>
            <td>{f.specReview.decisions}</td>
            <td>{f.specReview.nothing}</td>
          </>
        )}
      />
    </Panel>
  );
}

// ---------- How these are counted ----------

function Fold() {
  return (
    <Panel aria-label="How these are counted">
      <details className={styles.fold}>
        <summary>How these are counted</summary>
        <dl className={styles.foldList}>
          <dt>Dollars</dt>
          <dd>
            Each turn's tokens, its subagents' included, priced at API list prices from the Tokens page's table when the
            page opens. A corrected price changes this page and every Tokens page alike.
          </dd>
          <dt>Time</dt>
          <dd>
            The sum of how long the role's own turns ran, in the week each started. A turn a restart cut off has no time
            of its own and counts as not recorded. A turn which asked you something counts its wait for your answer, which
            is why the chat roles read in hours or days.
          </dd>
          <dt>Roles</dt>
          <dd>
            Every session a card runs, by its role, setup and the committer included. The spec writer's labelled turns
            count as their own roles, and Applying the review is in the spec writer's row on the Tokens page. Project
            chats, the trust probe and usage reads aren't counted.
          </dd>
          <dt>Share of the hive's spend</dt>
          <dd>
            A row's dollars over every row's, in the projects shown. A turn with no token count is left out of both.
          </dd>
          <dt>Cost per catch</dt>
          <dd>
            A row's dollars over its catches, counting only the cells where both were recorded: no unrecorded token count
            for the role, and that kind of catch recorded for every round. Each kind is set against the role's whole
            cost, so the costs per catch don't add up. When a cell was left out, a line under the figure says how many
            were used.
          </dd>
          <dt>Where bugs and spec issues come from</dt>
          <dd>
            Bugs are the reviewer's own and the tester's failed How-to-verify bullets. A spec issue found in Check is the
            tester's when its where, problem and guess match one in that card's tester report, and the reviewer's
            otherwise. Issues found in Build are the developer's and are left out. An issue without a level is "Not
            judged".
          </dd>
          <dt>The blind review</dt>
          <dd>
            Counted from the "The review found …" note in Spec, so reviews from before this page count too.
          </dd>
          <dt>Found in Try it</dt>
          <dd>
            The bugs the spec keeper read in your Send back feedback. A Send back it couldn't read isn't counted, and the
            column says how many were read.
          </dd>
          <dt>Not recorded</dt>
          <dd>
            Never 0. A turn with no token count, a turn cut off by a restart, a Check round from before small bugs or
            before the tester, and a week before the first seeder session read "Not recorded", or "some not recorded"
            under a figure that has part of it.
          </dd>
        </dl>
      </details>
    </Panel>
  );
}
