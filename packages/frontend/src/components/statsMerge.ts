import { addDays, type StatsStart, type StatsView } from "@hive/shared";

// Several backends' stats read as one (docs/specs/2026-12-19-several-backends-in-one-page.md, Merging, Stats). Pure.

const STARTS: StatsStart[] = ["tokens", "tester", "smallBugs", "seeder"];

/** Every week from `newest` back to `oldest`, newest first, a Monday apart. */
function weeksBetween(newest: string, oldest: string): string[] {
  const out: string[] = [];
  // YYYY-MM-DD compares as text. The bound also stops a malformed date from looping.
  for (let week = newest; week >= oldest && out.length < 5_000; week = addDays(week, -7)) out.push(week);
  return out;
}

/**
 * One view from every backend's: the cells concatenated (a project belongs to one backend, so no two cells share a
 * project and week), the weeks the union newest first with the gaps between backends filled, and each `starts` date the
 * earliest of the backends'. One view comes back as it is; none gives null.
 */
export function mergeStats(views: readonly StatsView[]): StatsView | null {
  if (views.length === 0) return null;
  if (views.length === 1) return views[0]!;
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
  return { weeks: merged, cells: views.flatMap((v) => v.cells), starts };
}
