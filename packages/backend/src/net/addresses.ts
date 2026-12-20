// The address set (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Certificates): where other devices
// reach the hive, which is Tailscale alone. Tailscale's own addresses on the Mac (`Self.TailscaleIPs`, in 100.64.0.0/10
// and fd7a:115c:a1e0::/48, matched against the network interfaces) and its name (`Self.DNSName`), read at startup and
// every minute. Local-network addresses and the Mac's `.local` name aren't in it: home, café and office Wi-Fi hand out
// the same private ranges, so the hive never listens there. The hive listens on the addresses, the server certificate
// names them all, and the guard takes them as the Host allowlist. A name leaves the set only when a read succeeds and no
// longer finds it, so a blip never refuses a phone in use. With Tailscale not running the set is empty, and the hive
// answers only the Mac. The same read gives `CertDomains`, the names Tailscale will issue a certificate for, which say
// whether HTTPS Certificates are on for the tailnet (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md).
import { execFile } from "node:child_process";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { machineWords, type HostOs } from "@hive/shared";
import { hostOs, ownLabel } from "../machine";
import { normalName, isPermittedName } from "../tls";
import { isTailscale } from "./ranges";

export interface AddressSnapshot {
  /** Tailscale's own addresses on this Mac, to listen on, sorted: IPv4 first. */
  addresses: string[];
  /** The certificate's names and the guard's Host allowlist: the Tailscale name, then the addresses. */
  names: string[];
  /** Tailscale's name for this Mac, without its trailing dot, or null. */
  tailscaleName: string | null;
  /**
   * The names Tailscale will issue a certificate for (`CertDomains`), lowercase, without trailing dots: empty while HTTPS
   * Certificates are off for the tailnet (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md). A change
   * here is a change of the snapshot, so its subscribers hear when they're turned on, though the name stays the same.
   */
  certDomains: string[];
}

/** What Tailscale says of this Mac: its name, its own addresses, and the names it may get a certificate for. */
export interface TailscaleSelf {
  name: string | null;
  ips: string[];
  /** `tailscale status --json`'s top-level `CertDomains`, lowercase, without trailing dots; `[]` when it's missing. */
  certDomains?: string[];
}

export interface AddressReaders {
  interfaces: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
  /** Tailscale's `Self.DNSName` and `Self.TailscaleIPs`, or null when Tailscale isn't there. Throws when the read fails. */
  tailscale: () => Promise<TailscaleSelf | null>;
}

export interface AddressSetOptions {
  readers?: Partial<AddressReaders>;
  intervalMs?: number;
  timeoutMs?: number;
  log?: (message: string) => void;
  /** The machine's OS, for the words that name it in the log: `hostOs()` when left out. */
  os?: HostOs;
  /** The name the hive was given, used before the label in the sentences (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md). */
  name?: () => string | null;
}

/** Where Tailscale's command line is looked for, in order: on PATH, then inside the app. */
export const TAILSCALE_PATHS = ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];

function run(file: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout));
    });
  });
}

/**
 * `tailscale status --json`'s Self (its DNSName and TailscaleIPs) and its CertDomains, from the CLI on PATH or inside
 * the app. Not installed: null.
 */
export async function readTailscale(timeoutMs = 5000): Promise<TailscaleSelf | null> {
  let missing = 0;
  for (const file of TAILSCALE_PATHS) {
    let out: string;
    try {
      out = await run(file, ["status", "--json"], timeoutMs);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        missing += 1;
        continue;
      }
      throw error;
    }
    return parseTailscaleStatus(out);
  }
  if (missing === TAILSCALE_PATHS.length) return null;
  throw new Error("tailscale status gave nothing");
}

/** What the snapshot takes from `tailscale status --json`'s output. Throws on output that isn't JSON. */
export function parseTailscaleStatus(out: string): TailscaleSelf {
  const status = JSON.parse(out) as { Self?: { DNSName?: unknown; TailscaleIPs?: unknown }; CertDomains?: unknown };
  const self = status.Self;
  const name = self?.DNSName;
  const ips = Array.isArray(self?.TailscaleIPs) ? self.TailscaleIPs.filter((ip): ip is string => typeof ip === "string") : [];
  return { name: typeof name === "string" && name ? name.replace(/\.$/, "") : null, ips, certDomains: certDomainsOf(status.CertDomains) };
}

/** CertDomains as the snapshot keeps them: strings only, lowercase, without a trailing dot, sorted, once each. */
export function certDomainsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = value.filter((d): d is string => typeof d === "string" && d.length > 0).map((d) => d.replace(/\.$/, "").toLowerCase());
  return [...new Set(names.filter(Boolean))].sort();
}

/** With a time limit of its own, so a read that hangs counts as failed. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    promise.then((v) => {
      clearTimeout(timer);
      resolve(v);
    }, (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

export class AddressSet {
  private readonly readers: AddressReaders;
  private readonly intervalMs: number;
  private readonly timeoutMs: number;
  private readonly log: (message: string) => void;
  private readonly listeners = new Set<(snapshot: AddressSnapshot) => void>();
  private current: AddressSnapshot = { addresses: [], names: [], tailscaleName: null, certDomains: [] };
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Tailscale's own addresses, as its last good read gave them. */
  private tailscaleIps = new Set<string>();
  private reading: Promise<void> | null = null;
  private readonly os: HostOs;
  private readonly name: (() => string | null) | undefined;

  constructor(options: AddressSetOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.readers = {
      interfaces: options.readers?.interfaces ?? networkInterfaces,
      tailscale: options.readers?.tailscale ?? (() => readTailscale(this.timeoutMs)),
    };
    this.intervalMs = options.intervalMs ?? 60_000;
    this.log = options.log ?? (() => {});
    this.os = options.os ?? hostOs();
    this.name = options.name;
  }

  /** The first read, then one every minute. */
  async start(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  snapshot(): AddressSnapshot {
    return this.current;
  }

  /** Runs only when the snapshot changes. */
  subscribe(listener: (snapshot: AddressSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Read Tailscale and the interfaces again; a read already under way is shared. */
  refresh(): Promise<void> {
    this.reading ??= this.read().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async read(): Promise<void> {
    const [tailscale] = await Promise.allSettled([withTimeout(this.readers.tailscale(), this.timeoutMs)]);
    if (tailscale.status === "fulfilled") this.tailscaleIps = new Set((tailscale.value?.ips ?? []).map(normalName));
    const tailscaleName = tailscale.status === "fulfilled"
      ? cleanName(tailscale.value?.name ?? null)
      : this.current.tailscaleName;
    let addresses: string[] = this.current.addresses;
    try {
      const found = new Set<string>();
      for (const infos of Object.values(this.readers.interfaces())) {
        for (const info of infos ?? []) {
          if (info.internal) continue;
          const address = normalName(info.address);
          // Only Tailscale's own addresses: 100.64.0.0/10 is carrier-grade NAT too, which an ISP can hand the Mac, and
          // every other private address is some local network's.
          if (isTailscale(address) && this.tailscaleIps.has(address)) found.add(address);
        }
      }
      addresses = [...found].sort(compareAddresses);
    } catch (error) {
      const machine = machineWords(this.os, this.name?.() ?? ownLabel(tailscaleName)).this;
      this.log(`Couldn't read ${machine}'s network interfaces: ${(error as Error).message}`);
    }
    const certDomains = tailscale.status === "fulfilled"
      ? certDomainsOf(tailscale.value?.certDomains ?? [])
      : this.current.certDomains;
    const names = [...(tailscaleName ? [tailscaleName] : []), ...addresses];
    const next: AddressSnapshot = { addresses, names, tailscaleName, certDomains };
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.current = next;
    for (const listener of this.listeners) {
      try {
        listener(next);
      } catch (error) {
        this.log(`An address listener failed: ${(error as Error).message}`);
      }
    }
  }
}

/** A `.ts.net` name the root may vouch for, lowercase, without a trailing dot; anything else is dropped. */
function cleanName(name: string | null): string | null {
  if (!name) return null;
  const clean = normalName(name.replace(/\.$/, ""));
  return /\.ts\.net$/i.test(clean) && isPermittedName(clean) ? clean : null;
}

/** IPv4 before IPv6, then by text. */
function compareAddresses(a: string, b: string): number {
  const rank = (ip: string) => (ip.includes(":") ? 1 : 0);
  return rank(a) - rank(b) || a.localeCompare(b);
}
