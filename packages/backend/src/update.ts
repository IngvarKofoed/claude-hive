// Update a hive from Settings (docs/specs/2026-12-20-update-a-hive-from-settings.md). The backend never pulls or
// builds itself: it says how far behind origin's main it runs, whether Update may run and why not, and on Update it
// exits with UPDATE_EXIT_CODE for `npm run hive` (scripts/run-hive.mjs) to do the rest.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  APP_VERSION,
  isLastUpdate,
  LAST_UPDATE_ENV,
  RUN_SCRIPT_ENV,
  UPDATE_EXIT_CODE,
  UPDATE_REFUSALS,
  type HiveEvent,
  type LastUpdate,
  type UpdateInfo,
  type UpdateStarted,
} from "@hive/shared";
import { mainBase as shipMainBase, type MainBase } from "./git/ship";
import { HttpError } from "./hive";
import type { RunningTurn, SessionRunner, TurnHandlers, TurnRequest } from "./sessions/types";

const run = promisify(execFile);

/** How long a fetch of origin's main answers GET /api/update before it's fetched again. */
export const UPDATE_FETCH_MS = 60_000;
/** How long after the 202 the hive exits, so the answer and the event leave the socket first. */
export const UPDATE_EXIT_DELAY_MS = 500;

/**
 * Takes the script's two variables out of the environment, before anything starts, so no session, setup or Try it app
 * inherits them: a claude-hive card's Try it app would otherwise offer an Update that nobody restarts.
 */
export function takeRunEnv(env: NodeJS.ProcessEnv): { byScript: boolean; last: LastUpdate | null } {
  const byScript = env[RUN_SCRIPT_ENV] === "1";
  const raw = env[LAST_UPDATE_ENV];
  delete env[RUN_SCRIPT_ENV];
  delete env[LAST_UPDATE_ENV];
  let last: LastUpdate | null = null;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isLastUpdate(parsed)) last = parsed;
    } catch {
      // A malformed value is no last update.
    }
  }
  return { byScript, last };
}

/**
 * Wraps the session runner, as `refreshUsageAfterTurns` does, and counts its turns: one more once `start` returns, one
 * fewer when `done` settles, resolved or rejected. Every card, chat, setup, manager, review and committer turn goes
 * through it, so the count is what an exit cuts off. A start that throws isn't counted.
 */
export function countRunningTurns(runner: SessionRunner): SessionRunner & { running(): number } {
  let count = 0;
  return {
    start(request: TurnRequest, handlers: TurnHandlers): RunningTurn {
      const turn = runner.start(request, handlers);
      count += 1;
      const settle = () => {
        count -= 1;
      };
      turn.done.then(settle, settle);
      return turn;
    },
    running: () => count,
  };
}

export interface HiveUpdateDeps {
  /** The hive's own checkout. */
  root: string;
  /** APP_COMMIT: the commit the running code was built from. */
  commit: string | null;
  /** APP_VERSION, unless a test passes its own. */
  version?: string;
  /** Started by `npm run hive` (HIVE_RUN_SCRIPT). */
  byScript: boolean;
  last: LastUpdate | null;
  startedAt: string;
  /** Turns the runner holds. */
  running(): number;
  /** Cards landing on main. */
  landings(): number;
  hub: { emit(event: HiveEvent): void };
  /** process.exit, which runs claude-hive.ts' exit handler; tests pass a fake. */
  exit(code: number): void;
  /** Ship's fetch of origin's main; tests may pass their own. */
  mainBase?: (root: string) => Promise<MainBase>;
  now?: () => number;
}

interface GitResult {
  ok: boolean;
  stdout: string;
}

async function git(cwd: string, args: string[]): Promise<GitResult> {
  try {
    const { stdout } = await run("git", args, { cwd, maxBuffer: 4 * 1024 * 1024 });
    return { ok: true, stdout };
  } catch {
    return { ok: false, stdout: "" };
  }
}

export class HiveUpdate {
  readonly startedAt: string;
  private readonly fetchBase: (root: string) => Promise<MainBase>;
  private readonly now: () => number;
  private fetched: { at: number; base: MainBase } | null = null;
  private inFlight: Promise<MainBase> | null = null;
  private exiting = false;

  constructor(private readonly deps: HiveUpdateDeps) {
    this.startedAt = deps.startedAt;
    this.fetchBase = deps.mainBase ?? shipMainBase;
    this.now = deps.now ?? Date.now;
  }

  /** GET /api/update: fetches origin's main at most once a minute, and concurrent reads share one fetch. */
  async info(): Promise<UpdateInfo> {
    return this.read(await this.base(false));
  }

  /**
   * POST /api/update: the same check with a fresh fetch. A refusal throws 409 with its words and cuts nothing off;
   * otherwise it sends `hive.updating` and exits with UPDATE_EXIT_CODE half a second later.
   */
  async start(): Promise<UpdateStarted> {
    if (this.exiting) throw new HttpError(409, UPDATE_REFUSALS.alreadyUpdating);
    const { refusal } = await this.read(await this.base(true));
    // A second press that came in while this one fetched.
    if (this.exiting) throw new HttpError(409, UPDATE_REFUSALS.alreadyUpdating);
    if (refusal) throw new HttpError(409, refusal);
    this.exiting = true;
    this.deps.hub.emit({ type: "hive.updating", startedAt: this.startedAt });
    setTimeout(() => this.deps.exit(UPDATE_EXIT_CODE), UPDATE_EXIT_DELAY_MS);
    return { startedAt: this.startedAt };
  }

  /** Whether Update has been confirmed and the hive is about to exit. */
  get updating(): boolean {
    return this.exiting;
  }

  private base(fresh: boolean): Promise<MainBase> {
    if (!fresh) {
      if (this.inFlight) return this.inFlight;
      if (this.fetched && this.now() - this.fetched.at < UPDATE_FETCH_MS) return Promise.resolve(this.fetched.base);
    }
    const fetching = this.fetchBase(this.deps.root).then(
      (base) => {
        this.fetched = { at: this.now(), base };
        return base;
      },
      (error: unknown): MainBase => ({ ref: "main", fetchFailed: error instanceof Error ? error.message : String(error) }),
    );
    const settled = fetching.finally(() => {
      if (this.inFlight === settled) this.inFlight = null;
    });
    this.inFlight = settled;
    return settled;
  }

  private async read(base: MainBase): Promise<UpdateInfo> {
    const { root } = this.deps;
    const behind = await this.behind(base);
    return {
      version: this.deps.version ?? APP_VERSION,
      startedAt: this.startedAt,
      behind,
      refusal: await this.refusal(root, base, behind),
      running: { turns: this.deps.running(), landings: this.deps.landings() },
      last: this.deps.last,
    };
  }

  /** Commits on origin/main the running commit lacks, even when the fetch failed; null when it can't tell. */
  private async behind(base: MainBase): Promise<number | null> {
    if (!this.deps.commit || base.ref !== "origin/main") return null;
    const counted = await git(this.deps.root, ["rev-list", "--count", `${this.deps.commit}..origin/main`]);
    const n = counted.ok ? Number.parseInt(counted.stdout.trim(), 10) : Number.NaN;
    return Number.isFinite(n) ? n : null;
  }

  /** The first refusal that holds, in the spec's order. */
  private async refusal(root: string, base: MainBase, behind: number | null): Promise<string | null> {
    if (!this.deps.byScript) return UPDATE_REFUSALS.notByScript;
    if (base.ref !== "origin/main" && !base.fetchFailed) return UPDATE_REFUSALS.noOrigin;
    if (base.fetchFailed) return UPDATE_REFUSALS.fetchFailed(base.fetchFailed);
    const branch = await git(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
    const name = branch.ok ? branch.stdout.trim() : "";
    if (name !== "main") return UPDATE_REFUSALS.notOnMain(name || "a detached HEAD");
    const status = await git(root, ["status", "--porcelain", "--untracked-files=no"]);
    if (!status.ok || status.stdout.trim() !== "") return UPDATE_REFUSALS.dirty;
    const behindOrigin = (await git(root, ["merge-base", "--is-ancestor", "HEAD", "origin/main"])).ok;
    const aheadOfOrigin = !behindOrigin && (await git(root, ["merge-base", "--is-ancestor", "origin/main", "HEAD"])).ok;
    if (!behindOrigin && !aheadOfOrigin) return UPDATE_REFUSALS.diverged;
    if (behind === 0) return UPDATE_REFUSALS.upToDate;
    return null;
  }
}
