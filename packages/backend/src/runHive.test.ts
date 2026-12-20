// scripts/run-hive.mjs driven with fake steps over real git in temp folders (never a real project repo).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

interface Calls { starts: Array<Record<string, string | undefined>>; order: string[]; handOvers: unknown[]; lines: string[] }

function drive(opts: {
  exits: number[];
  argv?: string[];
  build?: { code: number; output?: string };
  install?: { code: number; output?: string };
  handOver?: number;
  onStart?: (n: number) => void;
}) {
  const calls: Calls = { starts: [], order: [], handOvers: [], lines: [] };
  const exits = [...opts.exits];
  const run = runHive({
    root,
    argv: opts.argv ?? [],
    env: { HIVE_DB: join(dataDir, "hive.db"), [LAST_UPDATE_ENV]: "stale" },
    log: (line) => calls.lines.push(line),
    steps: {
      build: async () => { calls.order.push("build"); return opts.build ?? { code: 0, output: "" }; },
      install: async () => { calls.order.push("install"); return opts.install ?? { code: 0, output: "" }; },
      startHive: async (env) => {
        calls.order.push("start");
        calls.starts.push(env);
        opts.onStart?.(calls.starts.length);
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
});

describe("runHive", () => {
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
