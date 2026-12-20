// Update a hive from Settings (docs/specs/2026-12-20-update-a-hive-from-settings.md): the backend's half, over real
// git on a throwaway checkout whose origin is a bare repo in a temp folder.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAST_UPDATE_ENV, RUN_SCRIPT_ENV, UPDATE_EXIT_CODE, UPDATE_REFUSALS, type HiveEvent } from "@hive/shared";
import { mainBase, type MainBase } from "./git/ship";
import { HttpError } from "./hive";
import { FakeTurn, makeRepo, type TempRepo } from "./testing";
import type { RunningTurn, SessionRunner, TurnHandlers, TurnOutcome, TurnRequest } from "./sessions/types";
import { countRunningTurns, HiveUpdate, takeRunEnv, UPDATE_EXIT_DELAY_MS, UPDATE_FETCH_MS, type HiveUpdateDeps } from "./update";

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

/** A checkout like the hive's own: main, with a bare origin, and a second clone that pushes to it. */
interface Setup {
  repo: TempRepo;
  root: string;
  origin: string;
  /** Commits a file in the second clone and pushes it to origin's main. */
  push(file?: string): void;
  head(): string;
  cleanup(): void;
}

function setup(): Setup {
  const repo = makeRepo();
  const dir = mkdtempSync(join(tmpdir(), "hive-update-"));
  const origin = join(dir, "origin.git");
  git(dir, "clone", "-q", "--bare", repo.root, origin);
  repo.git("remote", "add", "origin", origin);
  repo.git("fetch", "-q", "origin");
  repo.git("branch", "-q", "--set-upstream-to=origin/main", "main");
  const pusher = join(dir, "pusher");
  git(dir, "clone", "-q", origin, pusher);
  git(pusher, "config", "user.name", "Pusher");
  git(pusher, "config", "user.email", "pusher@example.com");
  let n = 0;
  return {
    repo,
    root: repo.root,
    origin,
    push(file = "pushed.txt") {
      n += 1;
      writeFileSync(join(pusher, file), `push ${n}\n`);
      git(pusher, "add", "-A");
      git(pusher, "commit", "-q", "-m", `push ${n}`);
      git(pusher, "push", "-q", "origin", "main");
    },
    head: () => repo.git("rev-parse", "HEAD"),
    cleanup() {
      repo.cleanup();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function makeUpdate(s: Setup, overrides: Partial<HiveUpdateDeps> = {}) {
  const events: HiveEvent[] = [];
  const exit = vi.fn<(code: number) => void>();
  const update = new HiveUpdate({
    root: s.root,
    commit: s.head(),
    version: "v0.1.0-8-gab12cd3",
    byScript: true,
    last: null,
    startedAt: "2026-12-20T10:00:00.000Z",
    running: () => 0,
    landings: () => 0,
    hub: { emit: (e) => void events.push(e) },
    exit,
    ...overrides,
  });
  return { update, events, exit };
}

describe("HiveUpdate.info", () => {
  let s: Setup;
  beforeEach(() => (s = setup()));
  afterEach(() => s.cleanup());

  it("is 1 commit behind with nothing in the way once a commit is pushed to origin's main", async () => {
    const { update } = makeUpdate(s);
    s.push();
    const info = await update.info();
    expect(info).toEqual({
      version: "v0.1.0-8-gab12cd3",
      startedAt: "2026-12-20T10:00:00.000Z",
      behind: 1,
      refusal: null,
      running: { turns: 0, landings: 0 },
      last: null,
    });
  });

  it("says it already runs origin's main when nothing is new", async () => {
    const info = await makeUpdate(s).update.info();
    expect(info.behind).toBe(0);
    expect(info.refusal).toBe(UPDATE_REFUSALS.upToDate);
  });

  it("counts from the running commit, not HEAD, which Ship can move under a running hive", async () => {
    const running = s.head();
    s.push();
    s.repo.git("merge", "-q", "--ff-only", "origin/main");
    s.push("second.txt");
    const info = await makeUpdate(s, { commit: running }).update.info();
    expect(info.behind).toBe(2);
    expect(info.refusal).toBeNull();
  });

  it("refuses a hive the script didn't start before anything else, and still says how far behind it is", async () => {
    s.push();
    writeFileSync(join(s.root, "app.txt"), "changed\n");
    const info = await makeUpdate(s, { byScript: false }).update.info();
    expect(info.refusal).toBe(UPDATE_REFUSALS.notByScript);
    expect(info.behind).toBe(1);
  });

  it("refuses a checkout with no origin, and can't tell how far behind", async () => {
    s.repo.git("remote", "remove", "origin");
    const info = await makeUpdate(s).update.info();
    expect(info.refusal).toBe(UPDATE_REFUSALS.noOrigin);
    expect(info.behind).toBeNull();
  });

  it("refuses when the fetch fails, and still counts from the last fetched origin/main", async () => {
    s.push();
    s.repo.git("fetch", "-q", "origin");
    s.repo.git("remote", "set-url", "origin", join(s.origin, "..", "missing.git"));
    const info = await makeUpdate(s).update.info();
    expect(info.refusal).toMatch(/^Couldn't fetch origin's main: ./);
    expect(info.behind).toBe(1);
  });

  it("refuses a checkout on another branch", async () => {
    s.push();
    s.repo.git("checkout", "-q", "-b", "feature");
    const info = await makeUpdate(s).update.info();
    expect(info.refusal).toBe(UPDATE_REFUSALS.notOnMain("feature"));
    expect(info.behind).toBe(1);
  });

  it("refuses a dirty tracked file, but not an untracked one", async () => {
    s.push();
    writeFileSync(join(s.root, "untracked.txt"), "new\n");
    expect((await makeUpdate(s).update.info()).refusal).toBeNull();
    writeFileSync(join(s.root, "app.txt"), "changed\n");
    const info = await makeUpdate(s).update.info();
    expect(info.refusal).toBe(UPDATE_REFUSALS.dirty);
    expect(info.behind).toBe(1);
  });

  it("refuses a main that has diverged from origin's", async () => {
    s.push();
    writeFileSync(join(s.root, "local.txt"), "local\n");
    s.repo.git("add", "-A");
    s.repo.git("commit", "-q", "-m", "local");
    const info = await makeUpdate(s).update.info();
    expect(info.refusal).toBe(UPDATE_REFUSALS.diverged);
    expect(info.behind).toBe(1);
  });

  it("gives the running counts and the last update", async () => {
    const last = { at: "2026-12-20T09:00:00.000Z", outcome: "refused" as const, from: "v1", reason: "dirty" };
    const info = await makeUpdate(s, { running: () => 2, landings: () => 1, last }).update.info();
    expect(info.running).toEqual({ turns: 2, landings: 1 });
    expect(info.last).toEqual(last);
  });

  it("can't tell how far behind without a running commit", async () => {
    s.push();
    const info = await makeUpdate(s, { commit: null }).update.info();
    expect(info.behind).toBeNull();
    expect(info.refusal).toBeNull();
  });
});

describe("HiveUpdate's fetch", () => {
  let s: Setup;
  beforeEach(() => (s = setup()));
  afterEach(() => s.cleanup());

  function counted() {
    let calls = 0;
    let time = 1_000_000;
    const fetch = async (root: string): Promise<MainBase> => {
      calls += 1;
      return mainBase(root);
    };
    return { fetch, calls: () => calls, now: () => time, advance: (ms: number) => void (time += ms) };
  }

  it("fetches origin's main at most once a minute", async () => {
    const c = counted();
    const { update } = makeUpdate(s, { mainBase: c.fetch, now: c.now });
    await update.info();
    await update.info();
    expect(c.calls()).toBe(1);
    c.advance(UPDATE_FETCH_MS - 1);
    await update.info();
    expect(c.calls()).toBe(1);
    c.advance(1);
    s.push();
    expect((await update.info()).behind).toBe(1);
    expect(c.calls()).toBe(2);
  });

  it("shares one fetch between concurrent reads", async () => {
    const c = counted();
    const { update } = makeUpdate(s, { mainBase: c.fetch, now: c.now });
    const [a, b] = await Promise.all([update.info(), update.info()]);
    expect(a).toEqual(b);
    expect(c.calls()).toBe(1);
  });

  it("fetches afresh on start, and the next read uses that fetch", async () => {
    const c = counted();
    const { update } = makeUpdate(s, { mainBase: c.fetch, now: c.now, exit: () => {} });
    await update.info();
    s.push();
    await expect(update.start()).resolves.toEqual({ startedAt: "2026-12-20T10:00:00.000Z" });
    expect(c.calls()).toBe(2);
    expect((await update.info()).behind).toBe(1);
    expect(c.calls()).toBe(2);
  });
});

describe("HiveUpdate.start", () => {
  let s: Setup;
  beforeEach(() => (s = setup()));
  afterEach(() => {
    vi.useRealTimers();
    s.cleanup();
  });

  it("sends hive.updating, answers its startedAt and exits with 75 only after half a second", async () => {
    s.push();
    const { update, events, exit } = makeUpdate(s);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const started = await update.start();
    expect(started).toEqual({ startedAt: "2026-12-20T10:00:00.000Z" });
    expect(events).toEqual([{ type: "hive.updating", startedAt: "2026-12-20T10:00:00.000Z" }]);
    vi.advanceTimersByTime(UPDATE_EXIT_DELAY_MS - 1);
    expect(exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(exit).toHaveBeenCalledWith(UPDATE_EXIT_CODE);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("refuses a second press with 409 Already updating", async () => {
    s.push();
    const { update, events } = makeUpdate(s, { exit: () => {} });
    await update.start();
    await expect(update.start()).rejects.toEqual(new HttpError(409, UPDATE_REFUSALS.alreadyUpdating));
    expect(events).toHaveLength(1);
  });

  it("refuses two presses at once but the first", async () => {
    s.push();
    const { update, events } = makeUpdate(s, { exit: () => {} });
    const results = await Promise.allSettled([update.start(), update.start()]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(events).toHaveLength(1);
  });

  it("refuses with 409 and the refusal's words, sending nothing and never exiting", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { update, events, exit } = makeUpdate(s);
    const error = await update.start().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 409, message: UPDATE_REFUSALS.upToDate });
    vi.advanceTimersByTime(10_000);
    expect(events).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
    expect(update.updating).toBe(false);
  });
});

describe("countRunningTurns", () => {
  class Runner implements SessionRunner {
    turns: FakeTurn[] = [];
    throwNext = false;
    start(request: TurnRequest, handlers: TurnHandlers): RunningTurn {
      if (this.throwNext) throw new Error("no session");
      const turn = new FakeTurn(request, handlers);
      this.turns.push(turn);
      return turn;
    }
  }
  const request = {} as TurnRequest;
  const handlers = {} as TurnHandlers;

  it("counts a start until its done settles", async () => {
    const inner = new Runner();
    const runner = countRunningTurns(inner);
    expect(runner.running()).toBe(0);
    const a = runner.start(request, handlers);
    runner.start(request, handlers);
    expect(runner.running()).toBe(2);
    expect(a).toBe(inner.turns[0]);
    await inner.turns[0]!.end({ kind: "ok" } as TurnOutcome);
    expect(runner.running()).toBe(1);
  });

  it("takes one off when done rejects", async () => {
    let reject!: (e: Error) => void;
    const done = new Promise<TurnOutcome>((_, r) => (reject = r));
    const runner = countRunningTurns({ start: () => ({ done }) as unknown as RunningTurn });
    runner.start(request, handlers);
    expect(runner.running()).toBe(1);
    reject(new Error("gone"));
    await done.catch(() => {});
    await Promise.resolve();
    expect(runner.running()).toBe(0);
  });

  it("doesn't count a start that throws", () => {
    const inner = new Runner();
    inner.throwNext = true;
    const runner = countRunningTurns(inner);
    expect(() => runner.start(request, handlers)).toThrow("no session");
    expect(runner.running()).toBe(0);
  });
});

describe("takeRunEnv", () => {
  it("reads both variables and deletes them", () => {
    const last = { at: "2026-12-20T14:02:00.000Z", outcome: "updated", from: "v0.1.0-8-gab12cd3" };
    const env: NodeJS.ProcessEnv = { [RUN_SCRIPT_ENV]: "1", [LAST_UPDATE_ENV]: JSON.stringify(last), HOME: "/h" };
    expect(takeRunEnv(env)).toEqual({ byScript: true, last });
    expect(env).toEqual({ HOME: "/h" });
  });

  it("is no script and no last update without them", () => {
    expect(takeRunEnv({})).toEqual({ byScript: false, last: null });
  });

  it("gives last null for a malformed HIVE_LAST_UPDATE", () => {
    for (const raw of ["not json", "{}", JSON.stringify({ at: "t", outcome: "maybe", from: "v1" })]) {
      const env: NodeJS.ProcessEnv = { [RUN_SCRIPT_ENV]: "1", [LAST_UPDATE_ENV]: raw };
      expect(takeRunEnv(env)).toEqual({ byScript: true, last: null });
      expect(env).toEqual({});
    }
  });
});
