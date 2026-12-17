import { addDays, type Gap, type StatsStart, type TesterOutcome } from "@hive/shared";

// The Stats page's words (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md), as pure functions.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A YYYY-MM-DD date's day and month, read from its parts: never `new Date(string)`, which reads it in UTC. */
function parts(date: string): { day: number; month: string } {
  const [, m, d] = date.split("-").map(Number);
  return { day: d ?? 1, month: MONTHS[(m ?? 1) - 1] ?? "" };
}

/** "2 Dec". */
export function shortDay(date: string): string {
  const { day, month } = parts(date);
  return `${day} ${month}`;
}

/** A week from its Monday: "14–20 Dec", and across months "28 Dec – 3 Jan", "30 Nov – 6 Dec". */
export function weekLabel(monday: string): string {
  const from = parts(monday);
  const to = parts(addDays(monday, 6));
  if (from.month === to.month) return `${from.day}–${to.day} ${to.month}`;
  return `${from.day} ${from.month} – ${to.day} ${to.month}`;
}

export const THIS_WEEK = "This week, so far";

/** The line under the week a start falls in: "Token counts from 29 Nov". */
export function startLine(start: StatsStart, date: string): string {
  const what: Record<StatsStart, string> = {
    tokens: "Token counts",
    tester: "Tester",
    smallBugs: "Small bugs",
    seeder: "Seeder",
  };
  return `${what[start]} from ${shortDay(date)}`;
}

export const NOT_RECORDED = "Not recorded";
export const SOME_NOT_RECORDED = "some not recorded";
export const NOT_RECORDED_BEFORE_TESTER = "Not recorded: before the tester";
export const NOT_RECORDED_BEFORE_SEEDER = "Not recorded: before the seeder";
export const nBeforeTester = (n: number) => `${n} before the tester`;

/** What a figure with a gap says: the whole figure's words for `all`, the line under it for `some`, null for `none`. */
export function gapWords(gap: Gap): string | null {
  return gap === "all" ? NOT_RECORDED : gap === "some" ? SOME_NOT_RECORDED : null;
}

export type RowKind = "week" | "project" | "all";

/**
 * The line under a cost per catch that left cells out: "from 9 of 12 weeks" on a project's row, "from 3 of 4 projects"
 * on a week's, "from 20 of 26 project-weeks" where both vary. Null when every cell was used.
 */
export function coverageLine(kind: RowKind, used: number, spans: number): string | null {
  if (used >= spans) return null;
  const [one, many] = kind === "project" ? ["week", "weeks"] : kind === "week" ? ["project", "projects"] : ["project-week", "project-weeks"];
  return `from ${used} of ${spans} ${spans === 1 ? one : many}`;
}

/** "2 of 3 Send backs read". */
export const sendBacksRead = (read: number, sendBacks: number) => `${read} of ${sendBacks} Send backs read`;

/** What a tester round that didn't run says. */
export const TESTER_OUTCOME_WORDS: Record<TesterOutcome, string> = {
  checked: "Checked",
  "no-page": "No page to open",
  "setup-failed": "Setup failed",
  "app-failed": "App didn't come up",
  "didnt-finish": "Moved on before it reported",
  "nothing-to-check": "Nothing to check",
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
