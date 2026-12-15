// Test doubles: the session runner and trust probe as fakes (tests never call the real Claude API), plus
// throwaway git repos in a temp folder (tests never touch a real project repo).
import { execFileSync } from "node:child_process";
import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKUsageReport } from "@anthropic-ai/claude-agent-sdk";
import type {
  HiveEvent, NotifyStatus, PhoneSubscriptionBody, PlainIssue, PlaySoundResult, TestNotificationResult,
} from "@hive/shared";
import type {
  RunningTurn, SessionRunner, TranscriptMessage, SpecSummary, TranscriptReader, TrustProbe, TurnHandlers, TurnOutcome, TurnRequest,
} from "./sessions/types";
import type { NotificationSender, Note } from "./notifications/sender";
import type { HiveDb } from "./db";
import { ImageStore } from "./images/store";
import type { SystemSounds } from "./notifications/sounds";
import type { MacActivity, MacReading } from "./notifications/activity";
import type { ReadAccount, UsageRead } from "./usage/classify";
import type { Hive } from "./hive";
import type { UsageSource } from "./usage/sdkUsage";
import type { ClaudeCommand } from "@hive/shared";
import type { CommandLists } from "./sessions/commands";

export class FakeTurn implements RunningTurn {
  pushed: string[] = [];
  interrupted = false;
  /** Set to make push() report that the input has already ended. */
  inputEnded = false;
  private finish!: (outcome: TurnOutcome) => void;
  readonly done = new Promise<TurnOutcome>((resolve) => (this.finish = resolve));

  constructor(readonly request: TurnRequest, readonly handlers: TurnHandlers) {}

  push(text: string): boolean {
    if (this.inputEnded) return false;
    this.pushed.push(text);
    return true;
  }

  async interrupt(): Promise<void> {
    this.interrupted = true;
    this.finish({ kind: "ok", interrupted: true });
  }

  /** End the turn; resolves once the hive has handled the outcome. */
  async end(outcome: TurnOutcome = { kind: "ok" }): Promise<void> {
    this.finish(outcome);
    await this.done;
    await settle();
  }
}

/** A setup report that sets nothing up, for the fake runner's default setup turns. */
export const EMPTY_SETUP_REPORT = {
  status: "done", blockedReason: null, installed: "Nothing to install.", start: [], test: "", shared: [], notes: "",
};

export class FakeRunner implements SessionRunner {
  turns: FakeTurn[] = [];
  /**
   * The worktree setup's turns, kept apart so a test about other lanes never meets one as `last`. Unless
   * `holdSetup` is set, each one ends at once with EMPTY_SETUP_REPORT.
   */
  setupTurns: FakeTurn[] = [];
  holdSetup = false;

  start(request: TurnRequest, handlers: TurnHandlers): RunningTurn {
    const turn = new FakeTurn(request, handlers);
    if (request.role.name === "setup") {
      this.setupTurns.push(turn);
      if (!this.holdSetup) setTimeout(() => void turn.end({ kind: "ok", report: EMPTY_SETUP_REPORT }), 0);
      return turn;
    }
    this.turns.push(turn);
    return turn;
  }

  get last(): FakeTurn {
    const turn = this.turns.at(-1);
    if (!turn) throw new Error("No turn has started");
    return turn;
  }
}

/**
 * Transcripts as a fake, keyed by session id (tests never read ~/.claude/projects). A session that was never `put`, or
 * was `remove`d, reads as a file that isn't there.
 */
export class FakeTranscripts implements TranscriptReader {
  private sessions = new Map<string, { title: string | null; messages: TranscriptMessage[] }>();
  /** Every read, with the folder it was asked to look in. */
  reads: { sessionId: string; cwd: string }[] = [];

  put(sessionId: string, messages: TranscriptMessage[], title: string | null = "A session"): void {
    this.sessions.set(sessionId, { title, messages });
  }

  remove(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  async info(sessionId: string, cwd: string): Promise<{ title: string } | null> {
    this.reads.push({ sessionId, cwd });
    const s = this.sessions.get(sessionId);
    return s && s.title !== null ? { title: s.title } : null;
  }

  async messages(sessionId: string, cwd: string): Promise<TranscriptMessage[]> {
    this.reads.push({ sessionId, cwd });
    return this.sessions.get(sessionId)?.messages ?? [];
  }
}

/**
 * An image store in a temporary folder (tests never touch ~/.claude-hive), on the test's database. Pass the same one to
 * the hive and the chats when a test moves images between them.
 */
export function tempImageStore(db: HiveDb): ImageStore {
  return new ImageStore({ db, dir: join(mkdtempSync(join(tmpdir(), "hive-images-")), "images") });
}

/** The smallest PNG there is: a 1×1 pixel. */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export class FakeProbe implements TrustProbe {
  calls: string[] = [];
  constructor(public loads = true) {}
  async loadsProjectClaudeMd(root: string): Promise<boolean> {
    this.calls.push(root);
    return this.loads;
  }
}

/** A fake spec summary: records each spec it's given and answers `reply`, or throws it when it's an Error. */
export class FakeSpecSummary implements SpecSummary {
  calls: string[] = [];
  reply: string | Error = "A short summary.";
  async summarize(specText: string): Promise<string> {
    this.calls.push(specText);
    if (this.reply instanceof Error) throw this.reply;
    return this.reply;
  }
}

/** A `/usage` read that came back with the session and all-models week rows (docs/specs/2026-11-29-usage-status.md). */
export function okUsageRead(session = 16, week = 2, text = "", account?: ReadAccount): UsageRead {
  const row = (kind: string, group: string, percent: number, resets_at: string) =>
    ({ kind, group, percent, resets_at, scope: null, severity: "normal", is_active: kind === "session" });
  const report = {
    session: { total_cost_usd: 0, total_api_duration_ms: 0, total_duration_ms: 0, total_lines_added: 0, total_lines_removed: 0, model_usage: {} },
    rate_limits: {
      limits: [
        row("session", "session", session, "2026-11-29T10:00:00.000Z"),
        row("weekly_all", "weekly", week, "2026-12-06T02:00:00.000Z"),
      ],
    },
  } as SDKUsageReport;
  return { kind: "done", resultSubtype: "success", report, text, ...(account !== undefined ? { account } : {}) };
}

/** The command lists as a fake: the scripted list for a folder, `[]` for any other, and the folders read, in order. */
export class FakeCommandLists implements CommandLists {
  reads: string[] = [];
  private lists = new Map<string, ClaudeCommand[]>();

  set(dir: string, list: ClaudeCommand[]): void {
    this.lists.set(dir, list);
  }

  async list(dir: string): Promise<ClaudeCommand[]> {
    this.reads.push(dir);
    return this.lists.get(dir) ?? [];
  }
}

/** The usage source as a fake: answers its scripted reads in order (then `okUsageRead()`), and counts the calls. */
export class FakeUsageSource implements UsageSource {
  calls = 0;
  reads: UsageRead[] = [];
  /** Set to hold each read until `release()`. */
  held = false;
  private waiting: (() => void)[] = [];

  async read(): Promise<UsageRead> {
    this.calls++;
    const answer = this.reads.shift() ?? okUsageRead();
    if (this.held) await new Promise<void>((resolve) => this.waiting.push(resolve));
    return answer;
  }

  /** Let every held read answer. */
  release(): void {
    for (const resolve of this.waiting.splice(0)) resolve();
  }
}

/**
 * Holds one call of a test double until `release()`, to stop a slow step half way (a sign-off's spec commit). `arm`
 * picks the call; the first one that matches waits, and every call after it passes, so a restarted hive that shares
 * the double runs its own call for real while the first stays held.
 */
export function holdOnce<A extends unknown[]>() {
  let match: ((...args: A) => boolean) | null = null;
  let open = () => {};
  let gate = Promise.resolve();
  let signal = () => {};
  let reached = Promise.resolve();
  return {
    /** Hold the next call `matches` accepts. */
    arm(matches: (...args: A) => boolean = () => true): void {
      match = matches;
      gate = new Promise((resolve) => (open = resolve));
      reached = new Promise((resolve) => (signal = resolve));
    },
    /** Resolves once the armed call is held. */
    reached: (): Promise<void> => reached,
    /** Let the held call go on. */
    release: (): void => open(),
    /** For the double: waits while this call is the held one, else returns at once. */
    async pass(...args: A): Promise<void> {
      if (!match || !match(...args)) return;
      match = null;
      signal();
      await gate;
    },
  };
}

/** Whether `events` told the page the card waits for you: ● needs you on the board, or turn.ended. */
export const waitedForYou = (events: HiveEvent[], cardId: string): boolean =>
  events.some((e) => (e.type === "turn.ended" && e.cardId === cardId)
    || (e.type === "card.updated" && e.card.id === cardId && e.card.state === "needs-you"));

/**
 * The notification sender as a fake: records every note it's asked to send, and answers with `next` (default ok). The
 * test scripts its status; a send that fails sets `lastFailure`, as the real sender does.
 */
export class FakeSender implements NotificationSender {
  sent: Note[] = [];
  next: TestNotificationResult = { ok: true };
  statusCalls: { fresh: boolean }[] = [];
  state: NotifyStatus = {
    macos: true, helper: { path: "/opt/homebrew/bin/terminal-notifier", version: "3.1.0" }, helperTooOld: false,
    lastFailure: null, lastSentAt: null,
  };

  async send(note: Note): Promise<TestNotificationResult> {
    if (!this.state.macos || !this.state.helper) return { ok: false, message: "Can't send." };
    this.sent.push(note);
    const result = this.next;
    const at = new Date().toISOString();
    if (result.ok) this.state = { ...this.state, lastFailure: null, lastSentAt: at };
    else this.state = { ...this.state, lastFailure: { at, message: result.message, blocked: false } };
    return result;
  }

  async status(options: { fresh: boolean }): Promise<NotifyStatus> {
    this.statusCalls.push(options);
    return structuredClone(this.state);
  }
}

/** The system sounds, faked: a settable list and platform, plays recorded and answered from `next`. */
export class FakeSounds implements SystemSounds {
  macos = true;
  sounds: string[] = ["Basso", "Glass", "Hero", "Tink"];
  played: string[] = [];
  next: PlaySoundResult = { ok: true };

  list(): string[] {
    return [...this.sounds];
  }

  async play(sound: string): Promise<PlaySoundResult> {
    this.played.push(sound);
    return this.next;
  }
}

/** The Mac's idle time and lock for Stay quiet: whatever `value` holds, counting each read. */
export class FakeMacActivity implements MacActivity {
  value: MacReading | null = { idleMs: 0, locked: false };
  reads = 0;

  async read(): Promise<MacReading | null> {
    this.reads++;
    return this.value;
  }
}

/** One POST the fake push service took: its headers lowercased, the note it decrypts to, and the VAPID JWT's claims. */
export interface PushCall {
  url: string;
  headers: Record<string, string>;
  payload: unknown;
  claims: unknown;
}

export interface FakePushService {
  /** A unique endpoint on Apple's push host. */
  endpoint: string;
  /** The subscription as the page's push manager would PUT it. */
  subscription(): PhoneSubscriptionBody;
  /** As `fetch`: records the call, then answers with the next scripted answer, or 201. */
  fetch: typeof fetch;
  calls: PushCall[];
  /** The next POST answers this status and body. Answers queue, one per POST. */
  answer(status: number, body?: string): void;
  /** The next POST rejects with this error, as a network failure does. */
  failWith(error: Error): void;
  /** The next POST never answers: it rejects only when its signal aborts, as on the timeout. */
  hang(): void;
}

function hkdfOne(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, length);
}

/**
 * Apple's push service and one iPhone as a fake (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md):
 * it holds the iPhone's keys, so it decrypts every body it takes as the iPhone would (RFC 8291), and reads the VAPID
 * JWT's claims.
 */
export function fakePushService(): FakePushService {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = randomBytes(16);
  const endpoint = `https://web.push.apple.com/${randomBytes(12).toString("base64url")}`;
  const calls: PushCall[] = [];
  type Script = { kind: "answer"; status: number; body: string } | { kind: "fail"; error: Error } | { kind: "hang" };
  const scripts: Script[] = [];

  const decrypt = (body: Buffer): unknown => {
    const salt = body.subarray(0, 16);
    const idlen = body.readUInt8(20);
    const asPublic = body.subarray(21, 21 + idlen);
    const ciphertext = body.subarray(21 + idlen);
    const secret = ua.computeSecret(asPublic);
    const ikm = hkdfOne(auth, secret, Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), ua.getPublicKey(), asPublic]), 32);
    const cek = hkdfOne(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0", "latin1"), 16);
    const nonce = hkdfOne(salt, ikm, Buffer.from("Content-Encoding: nonce\0", "latin1"), 12);
    const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
    const padded = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
    return JSON.parse(padded.subarray(0, padded.length - 1).toString("utf8"));
  };

  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[key.toLowerCase()] = value;
    const jwt = /^vapid t=([^,]+),/.exec(headers.authorization ?? "")?.[1] ?? "";
    const claims = jwt ? JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString()) : null;
    calls.push({ url: String(input), headers, payload: decrypt(Buffer.from(init?.body as Uint8Array)), claims });
    const script = scripts.shift() ?? { kind: "answer", status: 201, body: "" };
    if (script.kind === "fail") throw script.error;
    if (script.kind === "hang") {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => reject(signal.reason));
      });
    }
    return new Response(script.body || null, { status: script.status });
  }) as typeof fetch;

  return {
    endpoint,
    subscription: () => ({ endpoint, keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } }),
    fetch: fakeFetch,
    calls,
    answer: (status, body = "") => scripts.push({ kind: "answer", status, body }),
    failWith: (error) => scripts.push({ kind: "fail", error }),
    hang: () => scripts.push({ kind: "hang" }),
  };
}

/**
 * Delete card as it was before the bin: to the bin, then Delete for good at once, answering what git left
 * (docs/specs/2026-12-14-bin-for-deleted-cards.md).
 */
export async function deleteForGood(hive: Hive, id: string, also: readonly string[] = []): Promise<{ left: string[] }> {
  await hive.deleteCard(id, also);
  return hive.deleteForGood(id);
}

/** Let promise callbacks run. */
export const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Wait until `condition` holds, for work that runs real git processes in the background (Build's start and end). */
export async function waitFor(condition: () => boolean, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** The ids of the issues a spec keeper message asks to judge, in order (docs/specs/2026-11-28-spec-keeper.md). */
export const keeperIssueIds = (message: string): string[] =>
  [...message.matchAll(/^- id (\S+), found in /gm)].map((m) => m[1]!);

export interface KeeperJudgmentInput {
  verdict?: "spec-wrong" | "code-wrong" | "no-change";
  level?: "minor" | "changes-signoff" | "severe";
  reason?: string;
  recommendation?: string;
  repeats?: string | null;
  /**
   * The judgment's plain words, sent as given (malformed ones too, for the lenient parse). Left out by default, so a
   * test gets the look from before plain words.
   */
  plain?: PlainIssue | null | unknown;
}

/** A full set of plain words for a keeper judgment (docs/specs/2026-11-29-readable-spec-keeper-questions.md). */
export function plainWords(overrides: Partial<PlainIssue> = {}): PlainIssue {
  return {
    headline: "Font sizes are saved in a file, not a table",
    spec: "The spec says each printer's font size is saved with the printer.",
    built: "The sizes are saved together in one settings file.",
    advice: "Keep it as built: it works the same for you, and the spec can say so.",
    specChanges: "The sizes stay in one file, and the spec says so.",
    codeChanges: "The developer moves the sizes onto each printer, as the spec says.",
    ...overrides,
  };
}

/**
 * A spec keeper report judging every issue its message lists, each as `judge` says for its index; by default
 * `no-change` and `minor`, which settles an issue without moving anything, with no plain words.
 */
export function keeperReport(message: string, judge: (index: number, issueId: string) => KeeperJudgmentInput = () => ({})) {
  return {
    status: "done", blockedReason: null, summary: "Judged.",
    judgments: keeperIssueIds(message).map((issueId, i) => ({
      issueId, verdict: "no-change", level: "minor", reason: "Not about the spec.", recommendation: "", repeats: null,
      ...judge(i, issueId),
    })),
  };
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

export interface TempRepo {
  root: string;
  git: (...args: string[]) => string;
  cleanup(): void;
}

/** A throwaway repo with one commit on `branch` (default main). */
export function makeRepo(options: { branch?: string; claudeMd?: boolean } = {}): TempRepo {
  const base = mkdtempSync(join(tmpdir(), "hive-test-"));
  const root = join(base, "repo");
  execFileSync("mkdir", ["-p", root]);
  git(root, "init", "-q", "-b", options.branch ?? "main");
  // A local identity, so the hive's own commits (sign-off) work without the machine's global git config.
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  writeFileSync(join(root, "app.txt"), "hello\n");
  if (options.claudeMd) writeFileSync(join(root, "CLAUDE.md"), "# Test project\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return { root, git: (...args) => git(root, ...args), cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

/** A throwaway spec-format folder with a format.md and a review.md. */
export function makeSpecFormat(): { dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), "hive-spec-format-"));
  writeFileSync(join(dir, "format.md"), "# What a spec contains\nWrite a spec.\n");
  writeFileSync(join(dir, "review.md"), "# The fresh-eyes review\n## For the reviewer\nReview it.\n");
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
