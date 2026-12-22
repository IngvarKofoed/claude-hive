// `npm run hive`: builds the page, runs the backend, and updates and restarts it when the hive exits with 75 (Update in
// Settings). Plain Node, no dependencies: it must keep running while the checkout it lives in changes under it.
// See docs/specs/2026-12-20-update-a-hive-from-settings.md, Design, The script. The two names and the code repeat
// packages/shared/src/update.ts, and packages/backend/src/runHive.test.ts checks they match.
import { execFile, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir, constants as osConstants } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const UPDATE_EXIT_CODE = 75;
export const RUN_SCRIPT_ENV = "HIVE_RUN_SCRIPT";
export const LAST_UPDATE_ENV = "HIVE_LAST_UPDATE";

// A SIGTERM the script wasn't sent itself (another session's pkill, say) starts the hive again, never fetching or
// building. Kills whose run lasted under KILL_BURST_MS count as one burst: the first KILL_FREE_RESTARTS restart at
// once, and each later one waits first, KILL_BACKOFF_MS doubling up to KILL_BACKOFF_MAX_MS. It never gives up: only
// 143 counts, which a crash loop can't produce. See docs/specs/2026-12-22-rename-the-backend-s-entry-file-so-other.md.
export const KILL_EXIT_CODE = 143;
export const KILL_BURST_MS = 60_000;
export const KILL_FREE_RESTARTS = 2;
export const KILL_BACKOFF_MS = 30_000;
export const KILL_BACKOFF_MAX_MS = 300_000;

const STOP_SIGNALS = { SIGTERM: 143, SIGHUP: 129, SIGINT: 130 };

/** Resolves with null after `ms`, or with the signal's exit code when SIGTERM, SIGHUP or SIGINT arrives first. */
function waitOrSignal(ms, signals) {
  return new Promise((done) => {
    const handlers = {};
    const end = (code) => {
      clearTimeout(timer);
      for (const [name, handler] of Object.entries(handlers)) signals.off(name, handler);
      done(code);
    };
    for (const [name, code] of Object.entries(STOP_SIGNALS)) {
      handlers[name] = () => end(code);
      signals.on(name, handlers[name]);
    }
    const timer = setTimeout(() => end(null), ms);
  });
}

const PREFIX = "[run-hive]";
const SCRIPT = "scripts/run-hive.mjs";

/** Runs git in `cwd`; never rejects. */
function git(cwd, args) {
  return new Promise((done) => {
    execFile("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
      done({ code, stdout: String(stdout).trim(), stderr: String(stderr).trim() });
    });
  });
}

function exitCodeOf(code, signal) {
  if (signal) return 128 + (osConstants.signals[signal] ?? 0);
  return code ?? 1;
}

/** Runs a child with inherited stdio, passing SIGTERM and SIGHUP on to it; resolves with its exit code. */
function runInherited(command, args, options) {
  return new Promise((done) => {
    const child = spawn(command, args, { ...options, stdio: "inherit" });
    const pass = (signal) => () => child.kill(signal);
    const onTerm = pass("SIGTERM");
    const onHup = pass("SIGHUP");
    process.on("SIGTERM", onTerm);
    process.on("SIGHUP", onHup);
    const end = (code) => {
      process.off("SIGTERM", onTerm);
      process.off("SIGHUP", onHup);
      done(code);
    };
    child.on("error", (error) => {
      console.error(`${PREFIX} Couldn't run ${command}: ${error.message}`);
      end(1);
    });
    child.on("close", (code, signal) => end(exitCodeOf(code, signal)));
  });
}

/** Runs a child whose output goes to the terminal as it happens and is captured too. */
function runTee(command, args, cwd) {
  return new Promise((done) => {
    let output = "";
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => { output += chunk; process.stdout.write(chunk); });
    child.stderr.on("data", (chunk) => { output += chunk; process.stderr.write(chunk); });
    child.on("error", (error) => done({ code: 1, output: output + `Couldn't run ${command}: ${error.message}\n` }));
    child.on("close", (code, signal) => done({ code: exitCodeOf(code, signal), output }));
  });
}

function defaultSteps(root) {
  return {
    build: () => runTee("npm", ["run", "build", "-w", "packages/frontend"], root),
    install: () => runTee("npm", ["ci"], root),
    async startHive(env) {
      const version = await runInherited(process.execPath, [join(root, "scripts", "gen-version.mjs")], { cwd: root, env });
      if (version !== 0) return version;
      // Not through npm, so the hive's own exit code reaches this script unchanged.
      return runInherited(join(root, "node_modules", ".bin", "tsx"), ["src/claude-hive.ts"], {
        cwd: join(root, "packages", "backend"),
        env,
      });
    },
    handOver: (state) =>
      runInherited(process.execPath, [join(root, SCRIPT), "--continue", JSON.stringify(state)], { cwd: root, env: process.env }),
  };
}

/** The folder beside the database, where logs/ lives: the backend resolves a relative HIVE_DB against its own cwd. */
function logFileOf(root, env) {
  const dir = env.HIVE_DB ? dirname(resolve(root, "packages", "backend", env.HIVE_DB)) : join(homedir(), ".claude-hive");
  return join(dir, "logs", "run-hive.log");
}

function versionOf(root) {
  try {
    const text = readFileSync(join(root, "packages", "shared", "src", "version.ts"), "utf8");
    return /APP_VERSION\s*=\s*"([^"]*)"/.exec(text)?.[1] ?? "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Runs the hive in a loop; resolves with the exit code the script should end with.
 * `steps` (build, install, startHive, handOver) may be replaced by tests, and so may `signals` (where SIGTERM, SIGHUP
 * and SIGINT arrive), `now` and `wait` (the back-off's wait, which ends early on a signal).
 */
export async function runHive({
  root,
  argv = [],
  env = process.env,
  steps = {},
  log,
  signals = process,
  now = Date.now,
  wait = waitOrSignal,
} = {}) {
  const s = { ...defaultSteps(root), ...steps };
  const logFile = logFileOf(root, env);
  const write = (text) => {
    try {
      mkdirSync(dirname(logFile), { recursive: true });
      appendFileSync(logFile, text);
    } catch { /* a log that can't be written never stops the hive */ }
  };
  const say = (line) => {
    const text = `${PREFIX} ${line}`;
    if (log) log(text);
    else console.error(text);
    write(`${new Date().toISOString()} ${text}\n`);
  };
  const sayOutput = (output) => {
    const lines = output.replace(/\n+$/, "").split("\n").map((line) => `${PREFIX} | ${line}\n`).join("");
    if (lines) write(lines);
  };

  const headOf = async () => (await git(root, ["rev-parse", "HEAD"])).stdout;

  /** Builds the page; false, after saying why, when a step failed. */
  const buildFrom = async (builtFrom) => {
    const head = await headOf();
    if (builtFrom !== undefined && head !== builtFrom) {
      const lock = await git(root, ["diff", "--quiet", builtFrom, head, "--", "package-lock.json"]);
      if (lock.code === 1) {
        say("package-lock.json changed: running npm ci.");
        const done = await s.install();
        if (done.code !== 0) {
          sayOutput(done.output ?? "");
          say(`npm ci failed with code ${done.code}. The hive stays down.`);
          return null;
        }
      }
    }
    if (builtFrom === undefined || head !== builtFrom) {
      say("Building the page.");
      const done = await s.build();
      if (done.code !== 0) {
        sayOutput(done.output ?? "");
        say(`The page build failed with code ${done.code}. The hive stays down.`);
        return null;
      }
    }
    return head;
  };

  /** Step 3: fetch and fast-forward, or refuse. Leaves the checkout untouched on a refusal. */
  const update = async () => {
    const from = versionOf(root);
    const before = await headOf();
    const refuse = (reason) => ({ outcome: "refused", reason });
    const outcome = await (async () => {
      const origin = await git(root, ["remote", "get-url", "origin"]);
      if (origin.code !== 0) return refuse("The hive's checkout has no origin to update from.");
      const fetched = await git(root, ["fetch", "origin", "main"]);
      if (fetched.code !== 0) {
        const why = fetched.stderr.split("\n").filter(Boolean).pop() ?? `git exited with ${fetched.code}`;
        return refuse(`Couldn't fetch origin's main: ${why}`);
      }
      const branch = await git(root, ["symbolic-ref", "--short", "HEAD"]);
      if (branch.code !== 0 || branch.stdout !== "main") {
        return refuse(`The hive's checkout is on ${branch.code === 0 ? branch.stdout : "a detached HEAD"}, not main.`);
      }
      const status = await git(root, ["status", "--porcelain", "--untracked-files=no"]);
      if (status.code !== 0 || status.stdout !== "") return refuse("The hive's checkout has uncommitted changes.");
      const behind = (await git(root, ["merge-base", "--is-ancestor", "HEAD", "origin/main"])).code === 0;
      const ahead = (await git(root, ["merge-base", "--is-ancestor", "origin/main", "HEAD"])).code === 0;
      if (!behind && !ahead) {
        return refuse("The checkout's main and origin's main have both moved on. Bring them together in its terminal.");
      }
      const merged = await git(root, ["merge", "--ff-only", "origin/main"]);
      if (merged.code !== 0) {
        return refuse(`Git refused the merge: ${(merged.stderr || merged.stdout).split("\n")[0]}`);
      }
      return { outcome: "updated" };
    })();
    const last = { at: new Date().toISOString(), outcome: outcome.outcome, from, ...(outcome.reason ? { reason: outcome.reason } : {}) };
    say(outcome.reason ? `Update refused: ${outcome.reason}` : "Update done: the checkout runs origin's main.");
    const after = await headOf();
    const selfChanged = after !== before && (await git(root, ["diff", "--quiet", before, after, "--", SCRIPT])).code === 1;
    return { last, selfChanged };
  };

  const startEnv = (last) => {
    const next = { ...env, [RUN_SCRIPT_ENV]: "1" };
    if (last) next[LAST_UPDATE_ENV] = JSON.stringify(last);
    else delete next[LAST_UPDATE_ENV];
    return next;
  };

  const at = argv.indexOf("--continue");
  let builtFrom;
  let last;
  let pending = false; // true: go straight to step 4
  if (at !== -1) {
    try {
      const state = JSON.parse(argv[at + 1] ?? "");
      builtFrom = state.builtFrom;
      last = state.last;
      pending = true;
    } catch {
      say("--continue needs the state as JSON.");
      return 1;
    }
  } else {
    builtFrom = await buildFrom(undefined);
    if (builtFrom === null) return 1;
  }

  let burst = 0; // kills in a row whose run lasted under KILL_BURST_MS
  for (;;) {
    if (!pending) {
      const startedAt = now();
      // Told to stop: a SIGTERM or SIGHUP to this script while the hive runs, which runInherited passes on.
      const stop = { asked: false };
      const ask = () => { stop.asked = true; };
      signals.on("SIGTERM", ask);
      signals.on("SIGHUP", ask);
      const code = await s.startHive(startEnv(last));
      signals.off("SIGTERM", ask);
      signals.off("SIGHUP", ask);
      if (code === KILL_EXIT_CODE && !stop.asked) {
        burst = now() - startedAt < KILL_BURST_MS ? burst + 1 : 1;
        say("The hive was killed by a signal (exit 143) that wasn't sent to npm run hive: starting it again.");
        if (burst > KILL_FREE_RESTARTS) {
          const ms = Math.min(KILL_BACKOFF_MS * 2 ** (burst - KILL_FREE_RESTARTS - 1), KILL_BACKOFF_MAX_MS);
          say(`Killed ${burst} times in a row: waiting ${ms / 1000} s first.`);
          const ended = await wait(ms, signals);
          if (ended) {
            say("Told to stop while waiting.");
            return ended;
          }
        }
        continue; // pending stays false: no update, no build, and `last` stays the last update
      }
      if (code !== UPDATE_EXIT_CODE) {
        say(`The hive exited with code ${code}.`);
        return code;
      }
      say("The hive exited to update.");
      const result = await update();
      last = result.last;
      if (result.selfChanged) {
        say("The script itself changed: handing over to the new one.");
        return s.handOver({ builtFrom, last });
      }
    }
    pending = false;
    builtFrom = await buildFrom(builtFrom);
    if (builtFrom === null) return 1;
  }
}

async function main() {
  // Ctrl+C reaches the whole process group: the hive's own exit (130) ends this script.
  process.on("SIGINT", () => {});
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const code = await runHive({ root, argv: process.argv.slice(2), env: process.env });
  process.exit(code);
}

let entry = false;
try {
  entry = !!process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
} catch { /* not run as a file */ }
if (entry) await main();
