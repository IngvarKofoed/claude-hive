// Whether you're at the Mac: how long since its last keyboard, mouse or trackpad input, and whether its screen is
// locked (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, What counts as in front). Stay quiet counts
// the Mac's page as in front only while you've used the Mac within the idle limit and it isn't locked.
//
// Read from macOS's own registry with `/usr/sbin/ioreg`, the way the sender runs terminal-notifier and the sounds run
// afplay: execFile with an argument array, no shell, a timeout. A read that can't tell gives null, and the gates then
// count the Mac as away: a notification you get twice beats one you never get.
import { execFile } from "node:child_process";

export const IOREG = "/usr/sbin/ioreg";
/** How long each ioreg call may take. */
const READ_TIMEOUT_MS = 2_000;
/** How long one read answers every caller: both channels of one wait, and waits ready together, decide alike. */
export const READ_KEPT_MS = 1_000;

/** Where you are with the Mac, as one read saw it. */
export interface MacReading {
  /** Time since the last keyboard, mouse or trackpad input (ms). */
  idleMs: number;
  /** The screen is locked. */
  locked: boolean;
}

/** How Presence asks whether you're at the Mac. Tests use a fake, so they never run ioreg. */
export interface MacActivity {
  /** Time since the last input, and whether the screen is locked; null when it can't be told. */
  read(): Promise<MacReading | null>;
}

/** execFile with an argument array, no shell and a timeout, answering what the child wrote to stdout. */
export type ReadFile = (file: string, args: string[], options: { timeout: number }) => Promise<string>;

export interface ActivityDeps {
  platform: NodeJS.Platform;
  execFile: ReadFile;
  log: (message: string) => void;
  now: () => number;
}

function defaultReadFile(file: string, args: string[], options: { timeout: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: options.timeout, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout));
    });
  });
}

/** `ioreg -c IOHIDSystem -d 1 -r -k HIDIdleTime`: the IOHIDSystem entry, whose HIDIdleTime is in nanoseconds. */
export const IDLE_ARGS = ["-c", "IOHIDSystem", "-d", "1", "-r", "-k", "HIDIdleTime"];
/** `ioreg -n Root -d 1`: the registry's root, with IOConsoleLocked and the console users. */
export const ROOT_ARGS = ["-n", "Root", "-d", "1"];

/** The first `"HIDIdleTime" = <n>`, nanoseconds made milliseconds, or null when there's none. */
export function parseIdle(stdout: string): number | null {
  const match = /"HIDIdleTime"\s*=\s*(\d+)/.exec(stdout);
  if (!match) return null;
  const ns = Number(match[1]);
  return Number.isFinite(ns) ? Math.floor(ns / 1_000_000) : null;
}

/**
 * Whether the root says the screen is locked: `"IOConsoleLocked" = Yes`, or the console user's entry in
 * `IOConsoleUsers` (the one with `"kCGSSessionOnConsoleKey"=Yes`) holds `"CGSSessionScreenIsLocked"=Yes`. macOS leaves
 * the key out while unlocked, so a missing key, or no IOConsoleUsers at all, reads as unlocked. Null when the output
 * isn't the root's.
 */
export function parseLocked(stdout: string): boolean | null {
  if (!/\+-o Root\b/.test(stdout)) return null;
  if (/"IOConsoleLocked"\s*=\s*Yes\b/.test(stdout)) return true;
  const users = /"IOConsoleUsers"\s*=\s*\((.*)\)\s*$/m.exec(stdout);
  if (!users) return false;
  for (const entry of users[1]!.match(/\{[^{}]*\}/g) ?? []) {
    if (/"kCGSSessionOnConsoleKey"\s*=\s*Yes\b/.test(entry) && /"CGSSessionScreenIsLocked"\s*=\s*Yes\b/.test(entry)) {
      return true;
    }
  }
  return false;
}

/** The Mac's activity read with ioreg: two calls in parallel, each read kept for 1 s. Null off macOS. */
export class IoregMacActivity implements MacActivity {
  private deps: ActivityDeps;
  /** The last read and when it started, kept for READ_KEPT_MS so calls in that time share it, in flight or done. */
  private last: { at: number; reading: Promise<MacReading | null> } | null = null;

  constructor(deps: Partial<ActivityDeps> = {}) {
    this.deps = {
      platform: deps.platform ?? process.platform,
      execFile: deps.execFile ?? defaultReadFile,
      log: deps.log ?? ((message) => console.log(message)),
      now: deps.now ?? Date.now,
    };
  }

  read(): Promise<MacReading | null> {
    const now = this.deps.now();
    if (this.last && now - this.last.at < READ_KEPT_MS && now >= this.last.at) return this.last.reading;
    const reading = this.readNow();
    this.last = { at: now, reading };
    return reading;
  }

  private async readNow(): Promise<MacReading | null> {
    if (this.deps.platform !== "darwin") return null;
    try {
      const options = { timeout: READ_TIMEOUT_MS };
      const [idleOut, rootOut] = await Promise.all([
        this.deps.execFile(IOREG, IDLE_ARGS, options),
        this.deps.execFile(IOREG, ROOT_ARGS, options),
      ]);
      const idleMs = parseIdle(idleOut);
      if (idleMs === null) throw new Error("ioreg gave no HIDIdleTime");
      const locked = parseLocked(rootOut);
      if (locked === null) throw new Error("ioreg gave no root entry");
      return { idleMs, locked };
    } catch (error) {
      this.deps.log(`Stay quiet: couldn't read the Mac's idle time: ${why(error)}`);
      return null;
    }
  }
}

function why(error: unknown): string {
  const e = error as { killed?: boolean; signal?: string | null; message?: string } | null;
  if (e && e.killed) return `ioreg took longer than ${READ_TIMEOUT_MS / 1000} s`;
  return e?.message?.trim() || String(error);
}
