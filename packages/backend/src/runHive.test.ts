// scripts/run-hive.mjs driven with fake steps over real git in temp folders (never a real project repo).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { EventEmitter } from "node:events";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LAST_UPDATE_ENV, RUN_SCRIPT_ENV, UPDATE_EXIT_CODE } from "@hive/shared";
import * as script from "../../../scripts/run-hive.mjs";

const { runHive } = script;

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
  }).trim();
}

function put(dir: string, file: string, text: string): void {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

function commit(dir: string, file: string, text: string): void {
  put(dir, file, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-m", `change ${file}`);
}

let tmp: string;
let origin: string;
let root: string;
let pusher: string;
let dataDir: string;
let logFile: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "run-hive-"));
  origin = join(tmp, "origin.git");
  root = join(tmp, "root");
  pusher = join(tmp, "pusher");
  dataDir = join(tmp, "data");
  logFile = join(dataDir, "logs", "run-hive.log");
  git(tmp, "init", "--bare", "-b", "main", origin);
  git(tmp, "clone", origin, pusher);
  git(pusher, "checkout", "-b", "main");
  put(pusher, "package-lock.json", "{}\n");
  put(pusher, "scripts/run-hive.mjs", "// v1\n");
  put(pusher, "app.txt", "one\n");
  git(pusher, "add", "-A");
  git(pusher, "commit", "-m", "first");
  git(pusher, "push", "-u", "origin", "main");
  git(tmp, "clone", origin, root);
  put(root, "packages/shared/src/version.ts", 'export const APP_VERSION = "v1";\n');
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

interface Calls { starts: Array<Record<string, string | undefined>>; order: string[]; handOvers: unknown[]; lines: string[]; waits: number[] }

function drive(opts: {
  exits: number[];
  argv?: string[];
  build?: { code: number; output?: string };
  install?: { code: number; output?: string };
  handOver?: number;
  onStart?: (n: number, signals: EventEmitter) => void;
  /** How long each run lasts on the fake clock, by run; 1 s when not given. */
  runMs?: number[];
  /** The real wait, on the test's emitter, instead of the recording one. */
  realWait?: boolean;
  /** Called with each line as it's said. */
  onLine?: (line: string, signals: EventEmitter) => void;
}) {
  const calls: Calls = { starts: [], order: [], handOvers: [], lines: [], waits: [] };
  const exits = [...opts.exits];
  const signals = new EventEmitter();
  let clock = 1_000_000;
  const run = runHive({
    root,
    argv: opts.argv ?? [],
    env: { HIVE_DB: join(dataDir, "hive.db"), [LAST_UPDATE_ENV]: "stale" },
    log: (line) => { calls.lines.push(line); opts.onLine?.(line, signals); },
    signals,
    now: () => clock,
    ...(opts.realWait ? {} : { wait: async (ms: number) => { calls.waits.push(ms); clock += ms; return null; } }),
    steps: {
      build: async () => { calls.order.push("build"); return opts.build ?? { code: 0, output: "" }; },
      install: async () => { calls.order.push("install"); return opts.install ?? { code: 0, output: "" }; },
      startHive: async (env) => {
        calls.order.push("start");
        calls.starts.push(env);
        const n = calls.starts.length;
        opts.onStart?.(n, signals);
        clock += opts.runMs?.[n - 1] ?? 1000;
        return exits.shift() ?? 0;
      },
      handOver: async (state) => { calls.order.push("handOver"); calls.handOvers.push(state); return opts.handOver ?? 0; },
    },
  });
  return { run, calls };
}

describe("run-hive's names", () => {
  it("match the shared contract", () => {
    expect(script.UPDATE_EXIT_CODE).toBe(UPDATE_EXIT_CODE);
    expect(script.RUN_SCRIPT_ENV).toBe(RUN_SCRIPT_ENV);
    expect(script.LAST_UPDATE_ENV).toBe(LAST_UPDATE_ENV);
  });

  it("have the spec's kill-restart values", () => {
    expect(script.KILL_EXIT_CODE).toBe(143);
    expect(script.KILL_BURST_MS).toBe(60_000);
    expect(script.KILL_FREE_RESTARTS).toBe(2);
    expect(script.KILL_BACKOFF_MS).toBe(30_000);
    expect(script.KILL_BACKOFF_MAX_MS).toBe(300_000);
  });
});

describe("runHive", () => {
  it("ends with 137 (SIGKILL) without a restart", async () => {
    const { run, calls } = drive({ exits: [137] });
    expect(await run).toBe(137);
    expect(calls.order).toEqual(["build", "start"]);
  });

  it.each([0, 1, 130])("ends with exit code %i without a restart", async (code) => {
    const { run, calls } = drive({ exits: [code] });
    expect(await run).toBe(code);
    expect(calls.starts).toHaveLength(1);
    expect(calls.order).toEqual(["build", "start"]);
    expect(calls.lines).toContain(`[run-hive] The hive exited with code ${code}.`);
    expect(calls.starts[0]![RUN_SCRIPT_ENV]).toBe("1");
    expect(LAST_UPDATE_ENV in calls.starts[0]!).toBe(false);
    expect(readFileSync(logFile, "utf8")).toContain(`The hive exited with code ${code}.`);
  });

  it("fast-forwards on 75, builds, skips install and restarts with the outcome", async () => {
    const { run, calls } = drive({ exits: [UPDATE_EXIT_CODE, 0], onStart: (n) => { if (n === 1) { commit(pusher, "app.txt", "two\n"); git(pusher, "push"); } } });
    expect(await run).toBe(0);
    expect(calls.order).toEqual(["build", "start", "build", "start"]);
    expect(readFileSync(join(root, "app.txt"), "utf8")).toBe("two\n");
    expect(git(root, "rev-parse", "HEAD")).toBe(git(origin, "rev-parse", "main"));
    const last = JSON.parse(calls.starts[1]![LAST_UPDATE_ENV]!);
    expect(last).toMatchObject({ outcome: "updated", from: "v1" });
    expect(last.reason).toBeUndefined();
    expect(calls.starts[1]![RUN_SCRIPT_ENV]).toBe("1");
  });

  it("installs before building when package-lock.json changed", async () => {
    const { run, calls } = drive({ exits: [UPDATE_EXIT_CODE, 0], onStart: (n) => { if (n === 1) { commit(pusher, "package-lock.json", '{"a":1}\n'); git(pusher, "push"); } } });
    expect(await run).toBe(0);
    expect(calls.order).toEqual(["build", "start", "install", "build", "start"]);
  });

  describe("refuses and leaves the checkout alone", () => {
    const cases: Array<[string, (n: number) => void, string]> = [
      ["a dirty tracked file", () => { commit(pusher, "app.txt", "two\n"); git(pusher, "push"); put(root, "app.txt", "dirty\n"); }, "uncommitted changes"],
      ["a checkout off main", () => { commit(pusher, "app.txt", "two\n"); git(pusher, "push"); git(root, "checkout", "-b", "other"); }, "is on other, not main"],
      ["a diverged main", () => { commit(pusher, "app.txt", "two\n"); git(pusher, "push"); commit(root, "local.txt", "x\n"); }, "both moved on"],
      ["a failed fetch", () => { git(root, "remote", "set-url", "origin", join(tmp, "missing.git")); }, "Couldn't fetch origin's main"],
    ];
    it.each(cases)("%s", async (_name, setup, reason) => {
      let headBefore = "";
      const { run, calls } = drive({
        exits: [UPDATE_EXIT_CODE, 0],
        onStart: (n) => { if (n === 1) { setup(n); headBefore = git(root, "rev-parse", "HEAD"); } },
      });
      expect(await run).toBe(0);
      expect(git(root, "rev-parse", "HEAD")).toBe(headBefore);
      expect(readFileSync(join(root, "app.txt"), "utf8")).toBe(_name === "a dirty tracked file" ? "dirty\n" : "one\n");
      // A local commit made while the hive ran still needs a build; the others change nothing.
      expect(calls.order).toEqual(_name === "a diverged main" ? ["build", "start", "build", "start"] : ["build", "start", "start"]);
      const last = JSON.parse(calls.starts[1]![LAST_UPDATE_ENV]!);
      expect(last.outcome).toBe("refused");
      expect(last.from).toBe("v1");
      expect(last.reason).toContain(reason);
    });
  });

  it("logs a failed build to the terminal lines and the log file, returns 1 and doesn't start the hive", async () => {
    const { run, calls } = drive({ exits: [], build: { code: 2, output: "vite: boom in Foo.tsx\n" } });
    expect(await run).toBe(1);
    expect(calls.starts).toHaveLength(0);
    expect(calls.lines.some((l) => l.startsWith("[run-hive]") && l.includes("build failed"))).toBe(true);
    const file = readFileSync(logFile, "utf8");
    expect(file).toContain("[run-hive] | vite: boom in Foo.tsx");
    expect(file).toContain("build failed");
  });

  it("stays down when the build after an update fails", async () => {
    let builds = 0;
    const lines: string[] = [];
    let starts = 0;
    const code = await runHive({
      root,
      env: { HIVE_DB: join(dataDir, "hive.db") },
      log: (l) => lines.push(l),
      steps: {
        build: async () => (++builds === 1 ? { code: 0, output: "" } : { code: 1, output: "second build broke\n" }),
        install: async () => ({ code: 0 }),
        startHive: async () => { starts++; commit(pusher, "app.txt", "two\n"); git(pusher, "push"); return UPDATE_EXIT_CODE; },
      },
    });
    expect(code).toBe(1);
    expect(starts).toBe(1);
    expect(readFileSync(logFile, "utf8")).toContain("second build broke");
  });

  it("hands over when the merge changes the script, with the state", async () => {
    const { run, calls } = drive({
      exits: [UPDATE_EXIT_CODE],
      handOver: 7,
      onStart: (n) => { if (n === 1) { commit(pusher, "scripts/run-hive.mjs", "// v2\n"); git(pusher, "push"); } },
    });
    const first = git(root, "rev-parse", "HEAD");
    expect(await run).toBe(7);
    expect(calls.order).toEqual(["build", "start", "handOver"]);
    const [state] = calls.handOvers as Array<{ builtFrom: string; last: { outcome: string; from: string } }>;
    expect(state!.builtFrom).toBe(first);
    expect(state!.last).toMatchObject({ outcome: "updated", from: "v1" });
    expect(existsSync(join(root, "scripts/run-hive.mjs"))).toBe(true);
  });

  it("--continue skips the first build and goes on from step 4", async () => {
    const builtFrom = git(root, "rev-parse", "HEAD");
    commit(pusher, "app.txt", "two\n");
    git(pusher, "push");
    git(root, "pull", "--ff-only");
    const last = { at: new Date().toISOString(), outcome: "updated", from: "v0" };
    const { run, calls } = drive({ exits: [0], argv: ["--continue", JSON.stringify({ builtFrom, last })] });
    expect(await run).toBe(0);
    expect(calls.order).toEqual(["build", "start"]);
    expect(JSON.parse(calls.starts[0]![LAST_UPDATE_ENV]!)).toEqual(last);
    expect(calls.starts[0]![RUN_SCRIPT_ENV]).toBe("1");
  });
});

const KILLED = "[run-hive] The hive was killed by a signal (exit 143) that wasn't sent to npm run hive: starting it again.";

describe("runHive after a stray SIGTERM (143)", () => {
  it("starts the hive again without update, install or build, with the same HIVE_LAST_UPDATE", async () => {
    const { run, calls } = drive({ exits: [143, 0] });
    expect(await run).toBe(0);
    expect(calls.order).toEqual(["build", "start", "start"]);
    expect(calls.lines).toContain(KILLED);
    expect(calls.lines.some((l) => l.includes("Update"))).toBe(false);
    expect(calls.starts[1]![LAST_UPDATE_ENV]).toBe(calls.starts[0]![LAST_UPDATE_ENV]);
    expect(calls.waits).toEqual([]);
    expect(readFileSync(logFile, "utf8")).toContain("killed by a signal (exit 143)");
  });

  it("keeps the update's HIVE_LAST_UPDATE across a kill-restart", async () => {
    const { run, calls } = drive({ exits: [UPDATE_EXIT_CODE, 143, 0] });
    expect(await run).toBe(0);
    expect(calls.order).toEqual(["build", "start", "start", "start"]);
    const last = calls.starts[1]![LAST_UPDATE_ENV];
    expect(JSON.parse(last!)).toMatchObject({ from: "v1" });
    expect(calls.starts[2]![LAST_UPDATE_ENV]).toBe(last);
  });

  it.each(["SIGTERM", "SIGHUP"])("ends with 143 when %s reached the script while the hive ran", async (signal) => {
    const { run, calls } = drive({ exits: [143, 0], onStart: (_n, signals) => { signals.emit(signal); } });
    expect(await run).toBe(143);
    expect(calls.order).toEqual(["build", "start"]);
    expect(calls.lines).not.toContain(KILLED);
    expect(calls.lines).toContain("[run-hive] The hive exited with code 143.");
  });

  it("doesn't count a SIGTERM between runs as told to stop", async () => {
    const { run, calls } = drive({
      exits: [143, 143, 0],
      onLine: (line, signals) => { if (line === KILLED && calls.starts.length === 1) signals.emit("SIGTERM"); },
    });
    expect(await run).toBe(0);
    expect(calls.order).toEqual(["build", "start", "start", "start"]);
    expect(calls.lines.filter((l) => l === KILLED)).toHaveLength(2);
  });

  it("backs off from the third kill within a minute: 30, 60, 120 s, then at most 300 s", async () => {
    const { run, calls } = drive({ exits: [143, 143, 143, 143, 143, 143, 143, 143, 0] });
    expect(await run).toBe(0);
    expect(calls.starts).toHaveLength(9);
    expect(calls.waits).toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000]);
    expect(calls.lines).toContain("[run-hive] Killed 3 times in a row: waiting 30 s first.");
    expect(calls.lines).toContain("[run-hive] Killed 4 times in a row: waiting 60 s first.");
    expect(calls.lines).toContain("[run-hive] Killed 8 times in a row: waiting 300 s first.");
    expect(calls.order.filter((o) => o === "build")).toHaveLength(1);
  });

  it("starts a new burst after a run that lasted a minute", async () => {
    const { run, calls } = drive({ exits: [143, 143, 143, 143, 0], runMs: [1000, 1000, 60_000, 1000, 1000] });
    expect(await run).toBe(0);
    // Kills 1 and 2 are free, the third run lasted 60 s so it starts a new burst (1), and the fourth is its second.
    expect(calls.waits).toEqual([]);
    expect(calls.starts).toHaveLength(5);
  });

  it.each([["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const)(
    "ends with the signal's code when %s arrives during a wait, starting no further hive",
    async (signal, code) => {
      let emitter: EventEmitter | undefined;
      const { run, calls } = drive({
        exits: [143, 143, 143, 0],
        realWait: true,
        onLine: (line, signals) => { emitter = signals; if (line.includes("waiting 30 s")) setImmediate(() => signals.emit(signal)); },
      });
      expect(await run).toBe(code);
      expect(emitter!.eventNames()).toEqual([]);
      expect(calls.starts).toHaveLength(3);
      expect(calls.lines).toContain("[run-hive] Told to stop while waiting.");
    },
  );
});
