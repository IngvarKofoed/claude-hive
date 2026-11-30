// Sending a macOS notification through terminal-notifier 3.x from Homebrew
// (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Sending). It's the one helper that opens a URL on
// click (-open) and replaces a card's earlier notification (-group). It isn't bundled, so the sender finds it, reads
// its version, and reports whether a notification can reach you.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NotifySound, NotifyStatus, TestNotificationResult } from "@hive/shared";

/** One notification, as the notifier builds it. */
export interface Note {
  title: string;
  /** Empty: the notification has no subtitle. */
  subtitle: string;
  message: string;
  /** The page to open on click. */
  open: string;
  /** A card's newer notification replaces its older one in Notification Center. */
  group: string;
  /** None, macOS's own notification sound, or a sound in /System/Library/Sounds by name. */
  sound: NotifySound;
}

/**
 * The helper's arguments for one note: -subtitle only when there is one, -sound unless it's None, and -contentImage
 * last when there is an image (an absolute path, so it needs no `literal()`).
 */
export function noteArgs(note: Note, image: string | null = null): string[] {
  const args = ["-title", literal(note.title)];
  if (note.subtitle) args.push("-subtitle", literal(note.subtitle));
  args.push("-message", literal(note.message), "-open", note.open, "-group", note.group);
  if (note.sound !== "none") args.push("-sound", note.sound);
  if (image !== null) args.push("-contentImage", image);
  return args;
}

/** How the log names a note: its title, and its subtitle when it has one. */
function noteName(note: Note): string {
  return note.subtitle ? `${note.title} · ${note.subtitle}` : note.title;
}

export interface NotificationSender {
  send(note: Note): Promise<TestNotificationResult>;
  /**
   * What Settings shows. `fresh` looks for the helper again now; otherwise it looks again only when the last look is
   * over a minute old.
   */
  status(options: { fresh: boolean }): Promise<NotifyStatus>;
}

/** How a run of the helper ended. `code` is null when it was killed, as after a timeout. */
export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Why it couldn't run at all, e.g. ENOENT. */
  error: string | null;
}

export interface SenderDeps {
  platform: NodeJS.Platform;
  exists: (path: string) => boolean;
  /** Runs a file with an argument array and no shell. */
  run: (file: string, args: string[], options: { timeout: number }) => Promise<RunResult>;
  /** The PATH to search last. */
  path: string | undefined;
  now: () => Date;
  log: (message: string) => void;
  /**
   * The PNG every notification carries as its image (terminal-notifier's -contentImage), or null for none. It's a
   * rendering of packages/frontend/public/favicon.svg at 256 × 256 (`rsvg-convert -w 256 -h 256`), so a change to one
   * goes into both.
   */
  image: string | null;
}

/** Where Homebrew puts the helper, looked at before PATH: the hive may be started without Homebrew on its PATH. */
export const HELPER_PATHS = ["/opt/homebrew/bin/terminal-notifier", "/usr/local/bin/terminal-notifier"];
const HELPER = "terminal-notifier";
const SEND_TIMEOUT_MS = 10_000;
const LOOK_AGAIN_MS = 60_000;
/** terminal-notifier's exit code for "Notifications are not authorized" (its README, Exit codes; 3.0 and later). */
const NOT_AUTHORIZED = 3;

/** execFile with no shell, never rejecting: every outcome comes back as a RunResult. */
export function execRun(file: string, args: string[], options: { timeout: number }): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: options.timeout, encoding: "utf8" }, (error, stdout, stderr) => {
      const failed = error as (NodeJS.ErrnoException & { killed?: boolean; signal?: string; code?: unknown }) | null;
      const timedOut = !!failed && failed.killed === true && failed.signal === "SIGTERM";
      const code = !failed ? 0 : typeof failed.code === "number" ? failed.code : null;
      const couldntRun = !!failed && typeof failed.code === "string";
      resolve({
        code,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        timedOut,
        error: couldntRun ? failed!.message : null,
      });
    });
  });
}

export function defaultSenderDeps(log: (message: string) => void = (m) => console.log(m)): SenderDeps {
  return {
    platform: process.platform,
    exists: existsSync,
    run: execRun,
    path: process.env.PATH,
    now: () => new Date(),
    log,
    image: resolve(fileURLToPath(new URL(".", import.meta.url)), "../../assets/hive-icon.png"),
  };
}

/** The first `x.y` or `x.y.z` in the helper's output: `-version` prints "terminal-notifier 3.1.0.". */
export function parseVersion(text: string): string | null {
  return /(\d+\.\d+(?:\.\d+)?)/.exec(text)?.[1] ?? null;
}

/** Below 3.0, clicks may not open the card on macOS 26. An unknown version isn't flagged. */
export function tooOld(version: string | null): boolean {
  if (!version) return false;
  const major = Number(version.split(".")[0]);
  return Number.isFinite(major) && major < 3;
}

/**
 * A value the helper reads as plain text. It reads its arguments through NSUserDefaults: a value starting with `[`, `(`,
 * `{`, `"` or `<` is read as a property list, and one starting with `-` as the next option. The helper's own advice is
 * a backslash before the first, which it strips, and a leading space before a dash.
 */
export function literal(value: string): string {
  if (/^[[({"<]/.test(value)) return `\\${value}`;
  if (value.startsWith("-")) return ` ${value}`;
  return value;
}

export class TerminalNotifierSender implements NotificationSender {
  private helper: { path: string; version: string | null } | null = null;
  private lookedAt: number | null = null;
  private lastFailure: NotifyStatus["lastFailure"] = null;
  private lastSentAt: string | null = null;

  constructor(private deps: SenderDeps = defaultSenderDeps()) {}

  async status(options: { fresh: boolean }): Promise<NotifyStatus> {
    if (this.deps.platform !== "darwin") {
      return { macos: false, helper: null, helperTooOld: false, lastFailure: this.lastFailure, lastSentAt: this.lastSentAt };
    }
    const stale = this.lookedAt === null || this.deps.now().getTime() - this.lookedAt > LOOK_AGAIN_MS;
    if (options.fresh || stale) await this.look();
    return {
      macos: true,
      helper: this.helper ? { ...this.helper } : null,
      helperTooOld: tooOld(this.helper?.version ?? null),
      lastFailure: this.lastFailure ? { ...this.lastFailure } : null,
      lastSentAt: this.lastSentAt,
    };
  }

  async send(note: Note): Promise<TestNotificationResult> {
    const status = await this.status({ fresh: false });
    // Nothing can be sent: not a failure of a send, so lastFailure stays as it was.
    if (!status.macos) return { ok: false, message: "Notifications need macOS." };
    if (!status.helper) return { ok: false, message: "terminal-notifier isn't installed, so nothing is sent." };
    // Looked for on every send, not cached with the helper: a missing image only means no image.
    let image = this.deps.image;
    if (image !== null && !this.deps.exists(image)) {
      this.deps.log(`Notification image not found at ${image}, so it goes out without one.`);
      image = null;
    }
    const result = await this.deps.run(status.helper.path, noteArgs(note, image), { timeout: SEND_TIMEOUT_MS });
    const stderr = result.stderr.trim();
    const at = this.deps.now().toISOString();
    let failure: string | null = null;
    if (result.error) failure = `terminal-notifier couldn't run: ${result.error}`;
    else if (result.timedOut) {
      failure = `terminal-notifier didn't finish within ${SEND_TIMEOUT_MS / 1000} seconds. macOS may be asking whether it may send notifications.`;
    } else if (result.code !== 0) failure = stderr || `terminal-notifier exited with code ${result.code ?? "unknown"}.`;
    else if (stderr) failure = stderr;
    if (failure !== null) {
      const blocked = result.code === NOT_AUTHORIZED;
      this.lastFailure = { at, message: failure, blocked };
      this.deps.log(`Notification "${noteName(note)}" didn't go out${blocked ? " (macOS blocks it)" : ""}: ${failure}`);
      return { ok: false, message: failure };
    }
    this.lastFailure = null;
    this.lastSentAt = at;
    this.deps.log(`Notification sent: ${noteName(note)}`);
    return { ok: true };
  }

  /** Finds the helper, Homebrew's places before PATH, and reads its version. */
  private async look(): Promise<void> {
    this.lookedAt = this.deps.now().getTime();
    const path = this.find();
    if (!path) {
      this.helper = null;
      return;
    }
    this.helper = { path, version: await this.version(path) };
  }

  private find(): string | null {
    for (const candidate of HELPER_PATHS) if (this.deps.exists(candidate)) return candidate;
    for (const dir of (this.deps.path ?? "").split(delimiter)) {
      if (!dir) continue;
      const candidate = join(dir, HELPER);
      if (this.deps.exists(candidate)) return candidate;
    }
    return null;
  }

  /** `-version` prints "terminal-notifier 3.1.0."; older helpers put "(x.y.z)" on the first line of `-help`. */
  private async version(path: string): Promise<string | null> {
    const fromVersion = await this.deps.run(path, ["-version"], { timeout: SEND_TIMEOUT_MS });
    const version = fromVersion.code === 0 ? parseVersion(fromVersion.stdout) : null;
    if (version) return version;
    const fromHelp = await this.deps.run(path, ["-help"], { timeout: SEND_TIMEOUT_MS });
    const firstLine = `${fromHelp.stdout}\n${fromHelp.stderr}`.trim().split("\n")[0] ?? "";
    return /\((\d+\.\d+(?:\.\d+)?)\)/.exec(firstLine)?.[1] ?? null;
  }
}
