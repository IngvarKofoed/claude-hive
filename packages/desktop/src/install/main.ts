// `npm run mac-app`: the one place the install steps meet the real machine. Runs under tsx.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { APP_VERSION } from "@hive/shared";
import { parseArgs } from "./args.js";
import type { InstallDeps, Runner } from "./deps.js";
import { runInstall } from "./install.js";

const require = createRequire(import.meta.url);
const desktopDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const run: Runner = (cmd, args, opts) =>
  new Promise((resolve) => {
    // No timeout: codesign waits on a keychain prompt for as long as you take.
    execFile(cmd, args, { cwd: opts?.cwd, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
      resolve({ code, stdout: String(stdout), stderr: String(stderr || (error && typeof error.code !== "number" ? error.message : "")) });
    });
  });

async function main(): Promise<number> {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.log((e as Error).message);
    return 1;
  }
  const electronDir = dirname(require.resolve("electron/package.json"));
  const deps: InstallDeps = {
    platform: process.platform,
    arch: process.arch,
    env: process.env,
    home: homedir(),
    repoRoot: join(desktopDir, "..", ".."),
    desktopDir,
    appVersion: APP_VERSION,
    electronVersion: (require("electron/package.json") as { version: string }).version,
    electronDir,
    nodePath: process.execPath,
    log: (line) => console.log(line),
    run,
    fetchJson: async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return res.json();
    },
    fetchBytes: async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
    fs: {
      exists: existsSync,
      list: (p) => (existsSync(p) ? readdirSync(p) : []),
      isDir: (p) => statSync(p).isDirectory(),
      mkdir: (p) => void mkdirSync(p, { recursive: true }),
      write: (p, text) => {
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, text);
      },
      copy: (from, to) => cpSync(from, to, { recursive: true, force: true }),
      remove: (p) => rmSync(p, { recursive: true, force: true }),
    },
    packager: async (options) => {
      const { packager } = await import("@electron/packager");
      return packager({ ...options, arch: options.arch as "arm64" | "x64" });
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    randomPassword: () => randomBytes(18).toString("hex"),
  };
  return runInstall(deps, opts);
}

process.exitCode = await main();
