import { addDays, type Cost, type StatsCell, type StatsStart, type StatsView } from "@hive/shared";

// Several backends' stats read as one (docs/specs/2026-12-19-several-backends-in-one-page.md, Merging, Stats). Pure.

const STARTS: StatsStart[] = ["tokens", "tester", "smallBugs", "seeder", "tests"];

/** Every week from `newest` back to `oldest`, newest first, a Monday apart. */
function weeksBetween(newest: string, oldest: string): string[] {
  const out: string[] = [];
  // YYYY-MM-DD compares as text. The bound also stops a malformed date from looping.
  for (let week = newest; week >= oldest && out.length < 5_000; week = addDays(week, -7)) out.push(week);
  return out;
}

/** A cost from a backend on an older version has no test time: each of its turns reads as not recorded. */
function upgradeCost(cost: Cost): Cost {
  const old = cost as Partial<Cost> & Omit<Cost, "testMs" | "testMissing">;
  if (typeof old.testMs === "number" && typeof old.testMissing === "number") return cost;
  return { ...cost, testMs: 0, testMissing: cost.turns };
}

/** A cell with every cost carrying test time, and Ship's tests, as a backend on an older version leaves them out. */
function upgradeCell(cell: StatsCell): StatsCell {
  const c = cell as StatsCell & { shipTests?: StatsCell["shipTests"] };
  return {
    ...cell,
    reviewer: { ...cell.reviewer, cost: upgradeCost(cell.reviewer.cost) },
    tester: { ...cell.tester, cost: upgradeCost(cell.tester.cost) },
    seeder: { ...cell.seeder, cost: upgradeCost(cell.seeder.cost), inCheck: upgradeCost(cell.seeder.inCheck) },
    specReview: { ...cell.specReview, cost: upgradeCost(cell.specReview.cost) },
    hive: { cost: upgradeCost(cell.hive.cost) },
    roles: Object.fromEntries(Object.entries(cell.roles).map(([k, v]) => [k, upgradeCost(v)])),
    shipTests: c.shipTests ?? { runs: 0, ms: 0 },
  };
}

/**
 * One view from every backend's: the cells concatenated (a project belongs to one backend, so no two cells share a
 * project and week), the weeks the union newest first with the gaps between backends filled, and each `starts` date the
 * earliest of the backends'. One view comes back as it is; none gives null.
 */
export function mergeStats(views: readonly StatsView[]): StatsView | null {
  if (views.length === 0) return null;
  if (views.length === 1) return upgradeView(views[0]!);
  const weeks = views.flatMap((v) => v.weeks);
  const merged = weeks.length === 0 ? [] : weeksBetween(weeks.reduce((a, b) => (b > a ? b : a)), weeks.reduce((a, b) => (b < a ? b : a)));
  // A week a backend listed that isn't a Monday step from the newest still shows: add it, then sort.
  for (const week of weeks) if (!merged.includes(week)) merged.push(week);
  merged.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const starts = Object.fromEntries(
    STARTS.map((key) => {
      const dates = views.map((v) => v.starts[key]).filter((d): d is string => d !== null);
      return [key, dates.length === 0 ? null : dates.reduce((a, b) => (b < a ? b : a))];
    }),
  ) as StatsView["starts"];
  return { weeks: merged, cells: views.flatMap((v) => v.cells.map(upgradeCell)), starts };
}

/** A single view as it is when it's current, else upgraded. */
function upgradeView(view: StatsView): StatsView {
  const current = view.cells.every((c) => (c as Partial<StatsCell>).shipTests !== undefined && typeof c.hive.cost.testMs === "number");
  if (current && view.starts.tests !== undefined) return view;
  return { ...view, cells: view.cells.map(upgradeCell), starts: { ...view.starts, tests: view.starts.tests ?? null } };
}
