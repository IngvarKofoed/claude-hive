/**
 * The part of a failed test run worth showing, as Ship's error line and the developer's Back to Build text: from just
 * before its first failure, then its last lines. The last lines alone can be a later package's that passed, as with
 * npm workspaces, where the shared package runs after the frontend that failed
 * (docs/changelog/2026-12-08-ship-shows-the-failing-test.md).
 */

import type { RunResult } from "./apps";

/** At most this many lines, the "left out" lines included. */
export const EXCERPT_LINES = 40;
/** The run's last lines, shown after the failure. */
const END_LINES = 5;
/** Lines before the first failure, for what led up to it. */
const BEFORE_LINES = 3;

/**
 * A line that says a test or a build failed, in the runners' own words: a FAIL line, "1 failed", dotnet's Failed! and
 * Failed lines, a compiler's error code. A passing run's "0 failed" or "Failed: 0" doesn't count.
 */
const FAILURE = [
  /^\s*(FAIL|FAILED)\b/,
  /\b[1-9]\d* (failed|failing)\b/,
  /\bFailed!/,
  /^\s*Failed\s+\S/,
  /\berror [A-Z]{2,}\d+\b/,
];
/**
 * Weaker signs, looked for only when no line says it failed: an ERROR line, a × (Vitest's and Jest's failed test, but
 * also a passing test named "a 2×2 grid"), npm's error lines. A passing package's log can hold them.
 */
const MAYBE_FAILURE = [/^\s*ERROR\b/, /[×✕✗]/, /^npm (error|ERR!)/];

const firstOf = (lines: string[], patterns: RegExp[]) => lines.findIndex((line) => patterns.some((p) => p.test(line)));

const leftOut = (n: number) => `… ${n} ${n === 1 ? "line" : "lines"} left out …`;

/**
 * Why a test run ended before the tests did, in plain words; null for a run that ended by itself. 124 is what
 * coreutils' `timeout` exits with, so it counts only when the command uses it; 137 is a shell's code for a SIGKILL,
 * which is what a memory limit sends (docs/changelog/2026-12-24-setup-follows-claude-md.md).
 */
export function cutShort(command: string, run: Pick<RunResult, "reason" | "timedOut" | "code" | "signal">): string | null {
  if (run.timedOut) return run.reason;
  if (run.code === 124 && /\btimeout\s/.test(command)) {
    return "The time limit in the test command itself ran out (exit code 124).";
  }
  if (run.code === 137 || run.signal === "SIGKILL") {
    return `They were killed, probably for running out of memory (${run.code === 137 ? "exit code 137" : "SIGKILL"}).`;
  }
  return null;
}

/**
 * `cutShort`: the run was stopped before its end, so an ERROR line in it is no sign of why. Without a line that says a
 * test failed, its last lines show where it was.
 */
export function failureExcerpt(lines: string[], opts: { cutShort?: boolean } = {}): string[] {
  if (lines.length <= EXCERPT_LINES) return lines;
  const sure = firstOf(lines, FAILURE);
  const first = sure === -1 && !opts.cutShort ? firstOf(lines, MAYBE_FAILURE) : sure;
  const from = Math.max(0, first - BEFORE_LINES);
  // No failure line, or one the last lines show anyway: the last lines, as before.
  if (first === -1 || from >= lines.length - (EXCERPT_LINES - 1)) {
    return [leftOut(lines.length - (EXCERPT_LINES - 1)), ...lines.slice(-(EXCERPT_LINES - 1))];
  }
  const end = lines.length - END_LINES;
  const before = from > 0 ? [leftOut(from)] : [];
  // The failure's lines fill what the markers and the last lines leave.
  const to = Math.min(end, from + EXCERPT_LINES - END_LINES - before.length - 1);
  const after = end > to ? [leftOut(end - to)] : [];
  return [...before, ...lines.slice(from, to), ...after, ...lines.slice(end)];
}
