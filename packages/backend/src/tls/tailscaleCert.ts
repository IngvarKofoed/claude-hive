// Tailscale's certificate for the Mac's Tailscale name (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md,
// The certificate for the Tailscale name). iOS warns about the hive's own root even once it's installed and trusted, so
// the name is served with a publicly trusted certificate instead: `tailscale cert` asks Let's Encrypt for one through
// tailscaled, which keeps its own copy and renews it with 30 days to go (`--min-validity 720h`). It runs only while
// `CertDomains` lists the name, that is while HTTPS Certificates are on for the tailnet. The pair is read from stdout
// and kept in memory only: the hive never writes the key. A failed run keeps the last good pair for the same name.
// On Linux a plain user is refused until it's Tailscale's operator: the problem then names the command, and the run is
// tried again every minute until it isn't refused (docs/specs/2026-12-19-run-a-backend-on-linux.md, Tailscale on Linux).
import { execFile } from "node:child_process";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { machineWords, type HostOs } from "@hive/shared";
import { hostOs, ownLabel } from "../machine";
import { TAILSCALE_PATHS, type AddressSnapshot } from "../net/addresses";
import type { TlsPair } from ".";

/** What `problem()` says while `CertDomains` doesn't list the name. */
export const CERTIFICATES_OFF =
  "HTTPS Certificates are off for your tailnet. Turn them on in Tailscale's admin console, under DNS, so a phone trusts " +
  "the hive without installing anything.";

/** What `problem()` says while `tailscale cert` is refused: this user isn't root or Tailscale's operator. */
export function certRefused(machine: string): string {
  return `Tailscale refused this user its certificate. Run \`sudo tailscale set --operator=$USER\` once on ${machine}, ` +
    "and the hive picks it up within a minute.";
}

/** How long after a refused run it runs again by itself. */
export const REFUSED_RETRY_MS = 60_000;

/** The first issue waits on Let's Encrypt. */
export const CERT_RUN_LIMIT_MS = 2 * 60_000;
/** A pair with a day or less left isn't taken: tailscaled renews with 30 days to go, so it means something's wrong. */
const MIN_LEFT_MS = 24 * 60 * 60_000;
const MAX_BUFFER = 16 * 1024 * 1024;

/** `tailscale cert`'s arguments for a name: both halves to stdout, renewed by tailscaled with 30 days to go. */
export function certArgs(name: string): string[] {
  return ["cert", "--cert-file", "-", "--key-file", "-", "--min-validity", "720h", name];
}

export interface CertRunResult {
  stdout: string;
  stderr: string;
}

/**
 * Runs a command as `execFile` does. A failure rejects with an error carrying `code` (`"ENOENT"` when the file isn't
 * there, else the exit code), `killed` when the time limit ended it, and the run's `stderr`.
 */
export type CertRunner = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<CertRunResult>;

export interface TailscaleCertOptions {
  run?: CertRunner;
  /** Where the CLI is looked for, in order: `readTailscale`'s paths when left out. */
  paths?: string[];
  now?: () => number;
  log?: (message: string) => void;
  /** The machine's OS, for the words that name it in a refusal: `hostOs()` when left out. */
  os?: HostOs;
  /** The name the hive was given, used before the label (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md). */
  name?: () => string | null;
  /** How long after a refused run it runs again: `REFUSED_RETRY_MS` when left out. */
  retryMs?: number;
}

/** A run tailscaled refused for want of rights, as `tailscale cert` says it: "Access denied: cert access denied". */
class Refused extends Error {}

/** What `ensure` reads of the address set. */
export type CertSnapshot = Pick<AddressSnapshot, "tailscaleName" | "certDomains">;

interface Held {
  /** The name it's for, lowercase. */
  name: string;
  pair: TlsPair;
  x509: X509Certificate;
}

const execRunner: CertRunner = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { ...options, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stdout: String(stdout), stderr: String(stderr) }));
      else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });

/** The PEM blocks in a text, by their type, in the order they come. */
function pemBlocks(text: string): { type: string; pem: string }[] {
  const blocks: { type: string; pem: string }[] = [];
  const re = /-----BEGIN ([A-Z0-9 ]+)-----\r?\n[\s\S]*?-----END \1-----/g;
  for (let m = re.exec(text); m; m = re.exec(text)) blocks.push({ type: m[1]!, pem: `${m[0]}\n` });
  return blocks;
}

/** The pair in `tailscale cert`'s stdout: the CERTIFICATE blocks (leaf, then chain) and the private key, in any order. */
export function parseCertOutput(stdout: string): TlsPair {
  const blocks = pemBlocks(stdout);
  const certs = blocks.filter((b) => b.type === "CERTIFICATE");
  const keys = blocks.filter((b) => /(^| )PRIVATE KEY$/.test(b.type));
  if (certs.length === 0) throw new Error("its output had no certificate");
  if (keys.length !== 1) throw new Error(keys.length === 0 ? "its output had no private key" : "its output had more than one private key");
  return { cert: Buffer.from(certs.map((b) => b.pem).join("")), key: Buffer.from(keys[0]!.pem) };
}

function firstLine(text: string | undefined): string {
  return (text ?? "").split("\n").map((line) => line.trim()).find(Boolean) ?? "";
}

export class TailscaleCert {
  private readonly run: CertRunner;
  private readonly paths: string[];
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private held: Held | null = null;
  private failure: string | null = null;
  private readonly listeners = new Set<() => void>();
  private queue: Promise<void> = Promise.resolve();
  /** A run that's queued and hasn't started: later calls share it, and it reads the latest snapshot. */
  private queued: Promise<void> | null = null;
  private wanted: CertSnapshot = { tailscaleName: null, certDomains: [] };
  private readonly os: HostOs;
  private readonly nameOf: (() => string | null) | undefined;
  private readonly retryMs: number;
  /** Armed while the last run was refused: it runs again with the latest snapshot. */
  private retry: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(options: TailscaleCertOptions = {}) {
    this.run = options.run ?? execRunner;
    this.paths = options.paths ?? TAILSCALE_PATHS;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? (() => {});
    this.os = options.os ?? hostOs();
    this.nameOf = options.name;
    this.retryMs = options.retryMs ?? REFUSED_RETRY_MS;
  }

  /**
   * Ask tailscaled for the name's certificate, when `CertDomains` lists the name. One run at a time; calls made while
   * one waits to start share it, with the latest snapshot. Every call runs `tailscale cert`: tailscaled answers from
   * its own copy until 30 days are left, so a run is a local call, and a failure is tried again on the next call.
   */
  ensure(snapshot: CertSnapshot): Promise<void> {
    this.wanted = snapshot;
    if (this.queued) return this.queued;
    const run = this.queue.then(() => {
      this.queued = null;
      return this.ensureNow(this.wanted);
    });
    this.queued = run;
    this.queue = run.catch(() => {});
    return run;
  }

  /** The key and certificate (leaf, then chain) for the name, or null while there's no good one. */
  pair(): TlsPair | null {
    return this.held?.pair ?? null;
  }

  /** The name the pair is for, lowercase, or null while there's no pair. */
  name(): string | null {
    return this.held?.name ?? null;
  }

  /** When the pair's certificate runs out, as an ISO time, or null while there's no pair. */
  info(): { validUntil: string } | null {
    return this.held ? { validUntil: new Date(this.held.x509.validTo).toISOString() } : null;
  }

  /** Why there's no Tailscale certificate, or why the last run failed; null otherwise, and while there's no name. */
  problem(): string | null {
    return this.failure;
  }

  /** Clears a pending retry, and arms no other. */
  close(): void {
    this.closed = true;
    this.clearRetry();
  }

  /** Runs whenever the pair or the problem changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async ensureNow(snapshot: CertSnapshot): Promise<void> {
    const name = snapshot.tailscaleName?.replace(/\.$/, "").toLowerCase() || null;
    // Only a refusal is tried again by the minute; anything else waits for the next set change or the 12-hour run.
    if (!name || !snapshot.certDomains.includes(name)) this.clearRetry();
    // Without a name there's nothing to ask for and nothing to say: Other devices has no name to talk about.
    if (!name) return this.settle(null, null);
    // HTTPS Certificates turned off: Tailscale no longer stands behind the name, so neither does the hive.
    if (!snapshot.certDomains.includes(name)) return this.settle(null, CERTIFICATES_OFF);
    const kept = this.held && this.held.name === name && this.goodFor(this.held.x509, name) === null ? this.held : null;
    try {
      const held = await this.fetch(name);
      this.clearRetry();
      this.settle(held, null);
    } catch (error) {
      if (error instanceof Refused) {
        this.armRetry();
        this.settle(kept, certRefused(machineWords(this.os, this.nameOf?.() ?? ownLabel(name)).the));
      } else {
        this.clearRetry();
        this.settle(kept, `tailscale cert failed: ${(error as Error).message}`);
      }
    }
  }

  private armRetry(): void {
    this.clearRetry();
    if (this.closed) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      void this.ensure(this.wanted);
    }, this.retryMs);
    this.retry.unref?.();
  }

  private clearRetry(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }

  /** Runs the CLI, from the first path that's there, and takes its pair only when it's good for the name. */
  private async fetch(name: string): Promise<Held> {
    for (const file of this.paths) {
      let out: CertRunResult;
      try {
        out = await this.run(file, certArgs(name), { timeout: CERT_RUN_LIMIT_MS, maxBuffer: MAX_BUFFER });
      } catch (error) {
        const e = error as NodeJS.ErrnoException & { killed?: boolean; stderr?: string };
        if (e.code === "ENOENT") continue;
        if (e.killed) throw new Error("it took longer than 2 minutes and was stopped");
        if (/access denied/i.test(e.stderr ?? "")) throw new Refused(firstLine(e.stderr));
        throw new Error(firstLine(e.stderr) || firstLine(e.message) || "it failed");
      }
      const pair = parseCertOutput(out.stdout);
      let x509: X509Certificate;
      try {
        x509 = new X509Certificate(pair.cert);
      } catch {
        throw new Error("its certificate couldn't be read");
      }
      const bad = this.goodFor(x509, name);
      if (bad) throw new Error(bad);
      try {
        if (!x509.checkPrivateKey(createPrivateKey(pair.key))) throw new Error();
      } catch {
        throw new Error("its key doesn't match its certificate");
      }
      return { name, pair, x509 };
    }
    throw new Error("Tailscale's command line wasn't found");
  }

  /** Why a certificate isn't good for the name now, or null: it must name it, and have more than a day left. */
  private goodFor(x509: X509Certificate, name: string): string | null {
    if (x509.checkHost(name) === undefined) return `its certificate isn't for ${name}`;
    const until = new Date(x509.validTo).getTime();
    if (until - this.now() <= MIN_LEFT_MS) {
      return `its certificate ${until <= this.now() ? "ran out" : "runs out"} ${new Date(until).toISOString()}, with less than a day left`;
    }
    return null;
  }

  /** Holds `next` and `problem`, telling the subscribers when either changed. The same certificate isn't a swap. */
  private settle(next: Held | null, problem: string | null): void {
    const same = next && this.held && next.pair.cert.equals(this.held.pair.cert) && next.pair.key.equals(this.held.pair.key);
    const held = same ? this.held : next;
    const changed = held !== this.held || problem !== this.failure;
    if (held !== this.held && held) {
      this.log(`Got Tailscale's certificate for ${held.name}, valid until ${new Date(held.x509.validTo).toISOString()}.`);
    }
    if (problem !== this.failure && problem) this.log(problem);
    this.held = held;
    this.failure = problem;
    if (!changed) return;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        this.log(`A Tailscale certificate listener failed: ${(error as Error).message}`);
      }
    }
  }
}
