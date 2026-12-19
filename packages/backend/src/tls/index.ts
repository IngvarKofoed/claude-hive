// The hive's own certificate authority (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Certificates).
// A root, "Claude Hive", is made once and trusted once on the phone. Its name constraints let it vouch only for
// Tailscale's `.ts.net` names and its ranges, never the local network, so a leaked key can't be used against other
// sites. A root on disk with other constraints, the earlier build's wider ones included, is made again. The server
// certificate it signs names every address and name in the current set, and is made again when the set gains a name or
// less than 30 days are left, then swapped in with no restart.
//
// Made with /usr/bin/openssl through execFile, with no shell: LibreSSL on macOS, OpenSSL 3 on Linux. LibreSSL has no
// `-addext`, so every extension goes through -config and -extfile files written to a temporary folder, which OpenSSL 3
// reads the same (docs/specs/2026-12-19-run-a-backend-on-linux.md).
import { execFile } from "node:child_process";
import { createPrivateKey, randomBytes, X509Certificate } from "node:crypto";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isPermitted, PERMITTED_RANGES } from "../net/ranges";

export const ROOT_DAYS = 3650;
/** iOS refuses a server certificate valid for more than 825 days. */
export const SERVER_DAYS = 730;
const RENEW_MS = 30 * 24 * 60 * 60_000;
const OPENSSL_TIMEOUT_MS = 20_000;

export interface TlsPair {
  key: Buffer;
  cert: Buffer;
}

export interface CertificatesOptions {
  /** `dirname(HIVE_DB)/tls`: a test hive with its own database has its own root. */
  dir: string;
  openssl?: string;
  now?: () => number;
  log?: (message: string) => void;
}

interface Loaded {
  pair: TlsPair;
  x509: X509Certificate;
}

/** A name the root may vouch for: plain labels under `.ts.net`, or an address in Tailscale's ranges. */
export function isPermittedName(name: string): boolean {
  if (isIP(name)) return isPermitted(name);
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i.test(name) && /\.ts\.net$/i.test(name);
}

/** An address as a certificate and a Host header write it: IPv6 compressed and lowercase, names lowercase. */
export function normalName(name: string): string {
  if (isIP(name) === 6) {
    try {
      return new URL(`http://[${name}]/`).hostname.slice(1, -1);
    } catch {
      return name.toLowerCase();
    }
  }
  return name.toLowerCase();
}

/** The names a certificate's subjectAltName lists, normalised. */
function sanNames(x509: X509Certificate): Set<string> {
  const names = new Set<string>();
  for (const part of (x509.subjectAltName ?? "").split(/,\s*/)) {
    const m = /^(DNS|IP Address):(.+)$/.exec(part.trim());
    if (m?.[2]) names.add(normalName(m[2]));
  }
  return names;
}

/** `10.0.0.0/255.0.0.0`: openssl's ip/mask form of a range. */
function ipMask(net: string, prefix: number, type: "ipv4" | "ipv6"): string {
  const bits = type === "ipv4" ? 32 : 128;
  const mask: number[] = [];
  for (let i = 0; i < bits; i += 8) mask.push(Math.max(0, Math.min(8, prefix - i)));
  const bytes = mask.map((n) => (0xff << (8 - n)) & 0xff);
  if (type === "ipv4") return `${net}/${bytes.join(".")}`;
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) groups.push((((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0)).toString(16));
  return `${net}/${groups.join(":")}`;
}

/**
 * The root's name constraints: DNS `ts.net` and Tailscale's IP ranges, nothing on the local network. A mail address
 * subtree that can never match (`.invalid`) keeps it from vouching for anyone's mail address.
 */
export function nameConstraints(): string {
  return [
    "permitted;DNS:ts.net",
    ...PERMITTED_RANGES.map((r) => `permitted;IP:${ipMask(r.net, r.prefix, r.type)}`),
    "permitted;email:.invalid",
  ].join(", ");
}

/** A constraint as a comparable key: its type, and its value with IPs normalised and names lowercased. */
function constraintKey(type: string, value: string): string | null {
  if (type !== "IP") return `${type}:${value.toLowerCase()}`;
  const parts = value.split("/");
  if (parts.length !== 2 || !isIP(parts[0] ?? "") || !isIP(parts[1] ?? "")) return null;
  return `IP:${normalName(parts[0] ?? "")}/${normalName(parts[1] ?? "")}`;
}

/** The permitted subtrees `nameConstraints()` writes, as keys. */
function ourConstraints(): Set<string> {
  const keys = new Set<string>();
  for (const part of nameConstraints().split(/,\s*/)) {
    const m = /^permitted;(DNS|IP|email):(.+)$/.exec(part);
    const key = m ? constraintKey(m[1] ?? "", m[2] ?? "") : null;
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * Whether `openssl x509 -noout -text` of a root prints exactly the constraints the hive writes: `CA:TRUE, pathlen:0`,
 * nothing excluded, and a critical Name Constraints whose Permitted block holds our entries and no other. The block is
 * every line indented deeper than `Permitted:`: LibreSSL ends it with a blank line, OpenSSL 3 with the less-indented
 * `Signature Algorithm:`. Every line in it must be one `DNS:`, `IP:<addr>/<mask>` or `email:` entry, so an entry of
 * another type (`URI:`, `othername:`) fails, and IPs are compared after normalising (`FD7A:…:0:0` is `fd7a:…::`).
 */
export function constraintsAreOurs(text: string): boolean {
  if (!/CA:TRUE, pathlen:0/.test(text) || /Excluded:/.test(text)) return false;
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((line) => /^\s*(?:X509v3 )?Name Constraints: critical\s*$/.test(line));
  const head = at < 0 ? undefined : lines[at + 1];
  if (head === undefined || head.trim() !== "Permitted:") return false;
  const indent = (line: string) => /^[ \t]*/.exec(line)?.[0].length ?? 0;
  const depth = indent(head);
  const found: string[] = [];
  for (const line of lines.slice(at + 2)) {
    if (line.trim() === "" || indent(line) <= depth) break;
    const m = /^(DNS|IP|email):(\S+)$/.exec(line.trim());
    const key = m ? constraintKey(m[1] ?? "", m[2] ?? "") : null;
    if (!key) return false;
    found.push(key);
  }
  const ours = ourConstraints();
  return found.length === ours.size && new Set(found).size === ours.size && found.every((key) => ours.has(key));
}

export class Certificates {
  private readonly dir: string;
  private readonly openssl: string;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private root: X509Certificate | null = null;
  private server: Loaded | null = null;
  private failure: string | null = null;
  private readonly listeners = new Set<(pair: TlsPair) => void>();
  private queue: Promise<void> = Promise.resolve();

  constructor(options: CertificatesOptions) {
    this.dir = options.dir;
    this.openssl = options.openssl ?? "/usr/bin/openssl";
    this.now = options.now ?? Date.now;
    this.log = options.log ?? (() => {});
  }

  /**
   * Have a root, and a server certificate for these names: the one on disk while it names them all and has 30 days
   * left, else a new one for these names only. One at a time; a failure sets `problem()`.
   */
  ensure(names: string[]): Promise<void> {
    const run = this.queue.then(() => this.ensureNow(names));
    this.queue = run.catch(() => {});
    return run;
  }

  /** The key and certificate an HTTPS server serves, or null while there's none. */
  tlsOptions(): TlsPair | null {
    return this.server?.pair ?? null;
  }

  /** Runs on every swap of the server certificate. */
  subscribe(listener: (pair: TlsPair) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The root's SHA-256 fingerprint and its own dates, made once and valid 10 years, as ISO times: what the phone trusts. */
  info(): { fingerprint: string; madeAt: string; validUntil: string } | null {
    if (!this.root || !this.server) return null;
    return {
      fingerprint: this.root.fingerprint256,
      madeAt: new Date(this.root.validFrom).toISOString(),
      validUntil: new Date(this.root.validTo).toISOString(),
    };
  }

  /** The root as DER, for a phone to install. */
  rootDer(): Buffer | null {
    return this.root?.raw ?? null;
  }

  /** Why the certificate couldn't be made, or null. */
  problem(): string | null {
    return this.failure;
  }

  private path(name: string) {
    return join(this.dir, name);
  }

  private async ensureNow(wanted: string[]): Promise<void> {
    const names = [...new Set(wanted.map(normalName).filter(isPermittedName))];
    try {
      this.ownFolder();
      await this.ensureRoot();
      const current = this.server ?? this.loadServer();
      const covers = current && names.every((n) => sanNames(current.x509).has(n));
      const fresh = current && new Date(current.x509.validTo).getTime() - this.now() >= RENEW_MS;
      if (current && (covers || names.length === 0) && fresh) {
        if (current !== this.server) this.swap(current);
        this.failure = null;
        return;
      }
      if (names.length === 0) {
        if (current) this.swap(current);
        return;
      }
      this.swap(await this.makeServer(names));
      this.failure = null;
    } catch (error) {
      this.failure = `The hive couldn't make its certificate: ${firstLine(error)}`;
      this.log(this.failure);
    }
  }

  private swap(loaded: Loaded): void {
    this.server = loaded;
    for (const listener of this.listeners) {
      try {
        listener(loaded.pair);
      } catch (error) {
        this.log(`A certificate listener failed: ${firstLine(error)}`);
      }
    }
  }

  /**
   * The folder, made for this user alone, or found as one: a link, or a folder of another user's, is refused, since
   * whoever controls it controls the root the phone trusts; one others may read is closed to them.
   */
  private ownFolder(): void {
    if (!existsSync(this.dir)) {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      return;
    }
    const stat = lstatSync(this.dir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error(`${this.dir} isn't a folder of its own: it's a link or a file`);
    }
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      throw new Error(`${this.dir} belongs to another user`);
    }
    if ((stat.mode & 0o077) !== 0) chmodSync(this.dir, 0o700);
  }

  /** Whether a root on disk is one the hive made: a CA whose key is the one beside it, with exactly our constraints. */
  private async rootIsOurs(x509: X509Certificate, keyPem: Buffer): Promise<boolean> {
    if (!x509.ca) return false;
    try {
      if (!x509.checkPrivateKey(createPrivateKey(keyPem))) return false;
    } catch {
      return false;
    }
    return constraintsAreOurs(await this.output(["x509", "-in", this.path("ca.crt"), "-noout", "-text"]));
  }

  /**
   * The root on disk, when it's one the hive made, or a new one: made once, the first time the hive starts without one,
   * and again over a root it didn't make, as a process with the user's rights could leave there.
   */
  private async ensureRoot(): Promise<void> {
    if (this.root) return;
    const crt = this.path("ca.crt");
    const key = this.path("ca.key");
    if (existsSync(crt) && existsSync(key)) {
      try {
        const keyPem = readFileSync(key);
        const x509 = new X509Certificate(readFileSync(crt));
        if (await this.rootIsOurs(x509, keyPem)) {
          chmodSync(key, 0o600);
          this.root = x509;
          return;
        }
        this.log(`The root certificate in ${this.dir} isn't one this hive made: making a new one.`);
      } catch {
        // unreadable: made again below
      }
    }
    const work = mkdtempSync(join(tmpdir(), "hive-tls-"));
    try {
      writeFileSync(join(work, "ca.cnf"), [
        "[req]", "distinguished_name = dn", "prompt = no",
        "[dn]", "CN = Claude Hive",
        "[v3_ca]",
        // It signs servers only, and no CA under it: a key that leaks can't be stretched further than that.
        "basicConstraints = critical, CA:true, pathlen:0",
        "keyUsage = critical, keyCertSign, cRLSign",
        "extendedKeyUsage = serverAuth",
        "subjectKeyIdentifier = hash",
        `nameConstraints = critical, ${nameConstraints()}`,
        "",
      ].join("\n"));
      await this.run(["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", join(work, "ca.key")]);
      await this.run([
        "req", "-x509", "-new", "-key", join(work, "ca.key"), "-sha256", "-days", String(ROOT_DAYS),
        "-config", join(work, "ca.cnf"), "-extensions", "v3_ca", "-out", join(work, "ca.crt"),
      ]);
      const pem = readFileSync(join(work, "ca.crt"));
      const x509 = new X509Certificate(pem);
      writeSecret(key, readFileSync(join(work, "ca.key")));
      writePublic(crt, pem);
      // A new root can't have signed the old server certificate.
      rmSync(this.path("server.crt"), { force: true });
      this.server = null;
      this.root = x509;
      this.log("Made the hive's root certificate.");
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  /** The server certificate on disk, when the root signed it. */
  private loadServer(): Loaded | null {
    try {
      const cert = readFileSync(this.path("server.crt"));
      const key = readFileSync(this.path("server.key"));
      const x509 = new X509Certificate(cert);
      if (!this.root || !x509.checkIssued(this.root) || !x509.verify(this.root.publicKey)) return null;
      chmodSync(this.path("server.key"), 0o600);
      return { pair: { key, cert }, x509 };
    } catch {
      return null;
    }
  }

  private async makeServer(names: string[]): Promise<Loaded> {
    const work = mkdtempSync(join(tmpdir(), "hive-tls-"));
    try {
      const dns = names.filter((n) => !isIP(n));
      const cn = dns[0] ?? names[0];
      writeFileSync(join(work, "server.cnf"), [
        "[req]", "distinguished_name = dn", "prompt = no", "[dn]", `CN = ${cn}`, "",
      ].join("\n"));
      writeFileSync(join(work, "server.ext"), [
        "[v3_server]",
        "basicConstraints = critical, CA:false",
        "keyUsage = critical, digitalSignature",
        "extendedKeyUsage = serverAuth",
        "subjectKeyIdentifier = hash",
        "authorityKeyIdentifier = keyid",
        `subjectAltName = ${names.map((n) => (isIP(n) ? `IP:${n}` : `DNS:${n}`)).join(", ")}`,
        "",
      ].join("\n"));
      const serial = randomBytes(16);
      serial[0] = (serial[0] ?? 0) & 0x7f;
      await this.run(["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", join(work, "server.key")]);
      await this.run([
        "req", "-new", "-key", join(work, "server.key"), "-config", join(work, "server.cnf"), "-out", join(work, "server.csr"),
      ]);
      await this.run([
        "x509", "-req", "-in", join(work, "server.csr"), "-CA", this.path("ca.crt"), "-CAkey", this.path("ca.key"),
        "-set_serial", `0x${serial.toString("hex")}`, "-days", String(SERVER_DAYS), "-sha256",
        "-extfile", join(work, "server.ext"), "-extensions", "v3_server", "-out", join(work, "server.crt"),
      ]);
      const cert = readFileSync(join(work, "server.crt"));
      const key = readFileSync(join(work, "server.key"));
      const x509 = new X509Certificate(cert);
      writeSecret(this.path("server.key"), key);
      writePublic(this.path("server.crt"), cert);
      this.log(`Made the hive's server certificate for ${names.join(", ")}.`);
      return { pair: { key, cert }, x509 };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  private run(args: string[]): Promise<void> {
    return this.output(args).then(() => {});
  }

  private output(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(this.openssl, args, { timeout: OPENSSL_TIMEOUT_MS }, (error, stdout, stderr) => {
        if (error) reject(new Error(String(stderr).trim() || error.message));
        else resolve(String(stdout));
      });
    });
  }
}

/** A key: mode 0600, written beside its place and renamed over it. */
function writeSecret(path: string, data: Buffer): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

function writePublic(path: string, data: Buffer): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data, { mode: 0o644 });
  renameSync(tmp, path);
}

function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split("\n")[0] || "unknown error";
}
