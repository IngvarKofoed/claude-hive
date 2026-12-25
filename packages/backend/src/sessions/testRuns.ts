// How much of a card turn went to runs of the setup's test command
// (docs/specs/2026-12-25-measure-how-much-time-tests-take.md, Timing a turn's test runs and The matcher). Pure: the
// runner feeds the clock from its Bash hooks and the stream's task messages, every method taking `now`.

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A leading `VAR=value` assignment, quoted values included. */
const ASSIGNMENT = String.raw`[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)`;
const LEADING_ASSIGNMENTS = new RegExp(`^(?:${ASSIGNMENT} )*`);

/**
 * The commands that count as the setup's test command: each of its `&&` and `;` parts on its own, `cd …` parts left
 * out, leading `VAR=value` assignments dropped, and for npm, pnpm and yarn `<pm> test` and `<pm> run test` as each
 * other's equivalents.
 */
export function testCandidates(testCommand: string | null | undefined): string[] {
  if (!testCommand) return [];
  const out = new Set<string>();
  for (const raw of norm(testCommand).split(/&&|;/)) {
    const part = norm(raw).replace(LEADING_ASSIGNMENTS, "");
    if (!part || /^cd(?: |$)/.test(part)) continue;
    out.add(part);
    const pm = /^(npm|pnpm|yarn) (run )?test(?=$| )(.*)$/.exec(part);
    if (pm) out.add(norm(`${pm[1]} ${pm[2] ? "" : "run "}test${pm[3]}`));
  }
  return [...out];
}

/**
 * Where a candidate may start: the start of the command or after `;`, `&`, `|` or `(`, then any `VAR=value`
 * assignments and the wrappers `timeout N`, `time` and `env`. After it, the end, whitespace or `;`, `&`, `|`, `)`.
 */
const PREFIX = String.raw`(?:^|[;&|(])\s*(?:(?:${ASSIGNMENT}|timeout(?: -\S+)* \S+|time|env)\s+)*`;
const SUFFIX = String.raw`(?=$|[\s;&|)])`;

function matchesAny(command: string, candidates: string[]): boolean {
  const cmd = norm(command);
  return candidates.some((c) => new RegExp(`${PREFIX}${escape(c)}${SUFFIX}`).test(cmd));
}

/** Whether a Bash command runs the setup's test command, or an obvious equivalent of it, at a command position. */
export function isTestRun(command: string, testCommand: string | null | undefined): boolean {
  const candidates = testCandidates(testCommand);
  return candidates.length > 0 && matchesAny(command, candidates);
}

/**
 * Whether a Bash command is a wait loop that counts: a `while` or `until` loop with a `sleep` in it, that names a test
 * candidate, or runs while a background test run is out in its thread.
 */
export function isWaitLoop(command: string, testCommand: string | null | undefined, backgroundOut: boolean): boolean {
  const candidates = testCandidates(testCommand);
  if (candidates.length === 0) return false;
  const cmd = norm(command);
  if (!/(?:^|[;&|(\s])(?:while|until)\s/.test(cmd) || !/(?:^|[;&|(\s])sleep\s/.test(cmd)) return false;
  return backgroundOut || candidates.some((c) => cmd.includes(c));
}

interface Open {
  start: number;
  agentId: string | null;
  background: boolean;
}

const MAIN = "\u0000main";

/**
 * A turn's test runs, as intervals: a Bash call that counts opens one at its PreToolUse and closes it at its
 * PostToolUse; one that goes to the background stays open until its task's notification, or the turn's end. What it
 * returns is the union of the intervals, clipped to the turn, so parallel runs count once and never exceed the turn.
 */
export class TestClock {
  private readonly calls = new Map<string, Open>();
  private readonly tasks = new Map<string, Open>();
  private readonly done: [number, number][] = [];

  constructor(private readonly testCommand: string | null | undefined) {}

  /** Whether a background test run is out in a thread: the main thread for null, else that subagent's. */
  backgroundOut(agentId: string | null | undefined): boolean {
    const thread = agentId ?? MAIN;
    for (const t of this.tasks.values()) if ((t.agentId ?? MAIN) === thread) return true;
    return false;
  }

  /** A Bash call's PreToolUse: opens its interval when it's a test run or a wait loop that counts. */
  pre(toolUseId: string, agentId: string | null | undefined, command: string, background: boolean, now: number): void {
    if (typeof command !== "string") return;
    const counts = isTestRun(command, this.testCommand)
      || isWaitLoop(command, this.testCommand, this.backgroundOut(agentId));
    if (counts) this.calls.set(toolUseId, { start: now, agentId: agentId ?? null, background });
  }

  /**
   * A Bash call's PostToolUse or PostToolUseFailure. Its start is `now − durationMs` when given, else its PreToolUse's
   * time. A call that came back with a background task's id keeps running as that task, until `taskEnded`.
   */
  post(toolUseId: string, now: number, durationMs?: number | null, backgroundTaskId?: string | null): void {
    const open = this.calls.get(toolUseId);
    if (!open) return;
    this.calls.delete(toolUseId);
    if (backgroundTaskId) {
      this.tasks.set(backgroundTaskId, { ...open, background: true });
      return;
    }
    const start = typeof durationMs === "number" && durationMs >= 0 ? Math.max(open.start, now - durationMs) : open.start;
    this.done.push([start, now]);
  }

  /** A background task's notification: its interval, if it was a test run, ends now. */
  taskEnded(taskId: string, now: number): void {
    const open = this.tasks.get(taskId);
    if (!open) return;
    this.tasks.delete(taskId);
    this.done.push([open.start, now]);
  }

  /**
   * The turn's test time in ms: what's still open closes at the turn's end, then the union of every interval, clipped
   * to the turn. 0 with no test command.
   */
  finish(turnStart: number, turnEnd: number): number {
    if (testCandidates(this.testCommand).length === 0) return 0;
    const all = [...this.done];
    for (const o of [...this.calls.values(), ...this.tasks.values()]) all.push([o.start, turnEnd]);
    const clipped = all
      .map(([a, b]) => [Math.max(a, turnStart), Math.min(b, turnEnd)] as [number, number])
      .filter(([a, b]) => b > a)
      .sort((x, y) => x[0] - y[0]);
    let total = 0;
    let cur: [number, number] | null = null;
    for (const iv of clipped) {
      if (cur && iv[0] <= cur[1]) cur[1] = Math.max(cur[1], iv[1]);
      else {
        if (cur) total += cur[1] - cur[0];
        cur = [iv[0], iv[1]];
      }
    }
    if (cur) total += cur[1] - cur[0];
    return total;
  }
}
