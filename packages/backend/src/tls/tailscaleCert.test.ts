// docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, The certificate for the Tailscale name.
import { execFileSync } from "node:child_process";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TAILSCALE_PATHS } from "../net/addresses";
import {
  CERT_RUN_LIMIT_MS, CERTIFICATES_OFF, certRefused, parseCertOutput, REFUSED_RETRY_MS, TailscaleCert, type CertRunner,
  type CertRunResult, type CertSnapshot,
} from "./tailscaleCert";

const OPENSSL = "/usr/bin/openssl";
const NAME = "mac.tail4a2b.ts.net";
const OTHER = "other.tail4a2b.ts.net";
const HOUR = 60 * 60_000;

interface Made {
  leaf: string;
  ca: string;
  /** SEC1, `EC PRIVATE KEY`, as Go's tailscale writes it. */
  key: string;
  /** The same key as PKCS#8, `PRIVATE KEY`. */
  pkcs8: string;
  validTo: number;
}

/** A leaf for `name`, valid `days`, signed by a test CA standing in for Let's Encrypt; the chain is that CA. */
function makeLeaf(work: string, name: string, days: number, tag: string): Made {
  const p = (f: string) => join(work, `${tag}-${f}`);
  writeFileSync(p("ca.cnf"), [
    "[req]", "distinguished_name = dn", "prompt = no", "[dn]", "CN = Test Encrypt R3",
    "[v3_ca]", "basicConstraints = critical, CA:true", "keyUsage = critical, keyCertSign, cRLSign", "",
  ].join("\n"));
  execFileSync(OPENSSL, ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", p("ca.key")]);
  execFileSync(OPENSSL, [
    "req", "-x509", "-new", "-key", p("ca.key"), "-sha256", "-days", "365", "-config", p("ca.cnf"), "-extensions", "v3_ca",
    "-out", p("ca.crt"),
  ]);
  writeFileSync(p("leaf.cnf"), `[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = ${name}\n`);
  writeFileSync(p("leaf.ext"), `[v]\nextendedKeyUsage = serverAuth\nsubjectAltName = DNS:${name}\n`);
  execFileSync(OPENSSL, ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", p("leaf.key")]);
  execFileSync(OPENSSL, ["req", "-new", "-key", p("leaf.key"), "-config", p("leaf.cnf"), "-out", p("leaf.csr")]);
  execFileSync(OPENSSL, [
    "x509", "-req", "-in", p("leaf.csr"), "-CA", p("ca.crt"), "-CAkey", p("ca.key"), "-set_serial", "7", "-days", String(days),
    "-sha256", "-extfile", p("leaf.ext"), "-extensions", "v", "-out", p("leaf.crt"),
  ], { stdio: "pipe" });
  execFileSync(OPENSSL, ["pkcs8", "-topk8", "-nocrypt", "-in", p("leaf.key"), "-out", p("leaf.p8")]);
  const leaf = readFileSync(p("leaf.crt"), "utf8");
  return {
    leaf,
    ca: readFileSync(p("ca.crt"), "utf8"),
    key: readFileSync(p("leaf.key"), "utf8"),
    pkcs8: readFileSync(p("leaf.p8"), "utf8"),
    validTo: new Date(new X509Certificate(leaf).validTo).getTime(),
  };
}

/** A runner the test steers: each call takes the next answer, and every call is kept. */
class FakeCli {
  calls: { file: string; args: string[]; options: { timeout: number; maxBuffer: number } }[] = [];
  answers: (CertRunResult | Error | ((file: string) => CertRunResult | Error))[] = [];
  run: CertRunner = async (file, args, options) => {
    this.calls.push({ file, args, options });
    let answer = this.answers.shift() ?? new Error("no answer scripted");
    if (typeof answer === "function") answer = answer(file);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  ok(stdout: string) {
    this.answers.push({ stdout, stderr: "" });
  }
  fail(fields: { code?: string | number; killed?: boolean; stderr?: string; message?: string }) {
    this.answers.push(Object.assign(new Error(fields.message ?? "Command failed: tailscale cert"), fields));
  }
}

const on = (name = NAME): CertSnapshot => ({ tailscaleName: name, certDomains: [name] });
const off = (name = NAME): CertSnapshot => ({ tailscaleName: name, certDomains: [] });

describe("Tailscale's certificate", { timeout: 30_000 }, () => {
  let work: string;
  let good: Made;
  let renewed: Made;
  let other: Made;
  let short: Made;

  beforeAll(() => {
    work = mkdtempSync(join(tmpdir(), "hive-tailscale-cert-"));
    good = makeLeaf(work, NAME, 90, "good");
    renewed = makeLeaf(work, NAME, 90, "renewed");
    other = makeLeaf(work, OTHER, 90, "other");
    short = makeLeaf(work, NAME, 2, "short");
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  const make = (cli: FakeCli, now = () => Date.now()) => new TailscaleCert({ run: cli.run, now });

  it("says HTTPS Certificates are off, and runs nothing, while CertDomains doesn't list the name", async () => {
    const cli = new FakeCli();
    const cert = make(cli);
    await cert.ensure(off());
    expect(cert.problem()).toBe(
      "HTTPS Certificates are off for your tailnet. Turn them on in Tailscale's admin console, under DNS, so a phone " +
        "trusts the hive without installing anything.",
    );
    expect(cert.problem()).toBe(CERTIFICATES_OFF);
    expect(cert.pair()).toBeNull();
    expect(cert.info()).toBeNull();
    // Another name's certificate doesn't count either.
    await cert.ensure({ tailscaleName: NAME, certDomains: [OTHER] });
    expect(cert.problem()).toBe(CERTIFICATES_OFF);
    expect(cli.calls).toEqual([]);
  });

  it("has no problem and no pair, and runs nothing, while there's no Tailscale name", async () => {
    const cli = new FakeCli();
    const cert = make(cli);
    await cert.ensure({ tailscaleName: null, certDomains: [NAME] });
    expect(cert.problem()).toBeNull();
    expect(cert.pair()).toBeNull();
    expect(cli.calls).toEqual([]);
  });

  it("runs tailscale cert with both halves to stdout, a 30-day minimum and a 2-minute limit, through readTailscale's paths", async () => {
    const cli = new FakeCli();
    // The CLI isn't on PATH: the app's own is next.
    cli.answers.push(Object.assign(new Error("spawn tailscale ENOENT"), { code: "ENOENT" }));
    cli.ok(good.leaf + good.ca + good.key);
    const cert = make(cli);
    await cert.ensure(on());
    expect(cli.calls.map((c) => c.file)).toEqual(TAILSCALE_PATHS);
    for (const call of cli.calls) {
      expect(call.args).toEqual(["cert", "--cert-file", "-", "--key-file", "-", "--min-validity", "720h", NAME]);
      expect(call.options.timeout).toBe(CERT_RUN_LIMIT_MS);
      expect(CERT_RUN_LIMIT_MS).toBe(120_000);
      expect(call.options.maxBuffer).toBeGreaterThanOrEqual(1024 * 1024);
    }
    expect(cert.problem()).toBeNull();
    expect(cert.name()).toBe(NAME);
  });

  it("reads the pair whatever order the blocks come in, keeps leaf then chain, and takes any PRIVATE KEY", async () => {
    for (const stdout of [good.leaf + good.ca + good.key, good.key + good.leaf + good.ca, good.leaf + good.pkcs8 + good.ca]) {
      const cli = new FakeCli();
      cli.ok(`some notice\n${stdout}trailing words\n`);
      const cert = make(cli);
      await cert.ensure(on());
      expect(cert.problem()).toBeNull();
      const pair = cert.pair()!;
      expect(pair.cert.toString()).toBe(good.leaf + good.ca);
      expect(pair.key.toString()).toMatch(/^-----BEGIN (EC )?PRIVATE KEY-----\n[\s\S]+-----END (EC )?PRIVATE KEY-----\n$/);
      expect(new X509Certificate(pair.cert).checkPrivateKey(createPrivateKey(pair.key))).toBe(true);
      expect(cert.info()).toEqual({ validUntil: new Date(good.validTo).toISOString() });
    }
    expect(() => parseCertOutput(good.leaf)).toThrow("its output had no private key");
    expect(() => parseCertOutput(good.key)).toThrow("its output had no certificate");
  });

  it("keeps the pair in memory only: it writes no file", async () => {
    const before = readdirSync(work).sort();
    const cli = new FakeCli();
    cli.ok(good.leaf + good.ca + good.key);
    const cert = make(cli);
    await cert.ensure(on());
    expect(cert.pair()).not.toBeNull();
    expect(readdirSync(work).sort()).toEqual(before);
  });

  it("refuses a certificate for another name", async () => {
    const cli = new FakeCli();
    cli.ok(other.leaf + other.ca + other.key);
    const cert = make(cli);
    await cert.ensure(on());
    expect(cert.pair()).toBeNull();
    expect(cert.problem()).toBe(`tailscale cert failed: its certificate isn't for ${NAME}`);
  });

  it("refuses a key that isn't the certificate's", async () => {
    const cli = new FakeCli();
    cli.ok(good.leaf + good.ca + renewed.key);
    const cert = make(cli);
    await cert.ensure(on());
    expect(cert.pair()).toBeNull();
    expect(cert.problem()).toBe("tailscale cert failed: its key doesn't match its certificate");
  });

  it("refuses a certificate with a day or less left, and one that ran out", async () => {
    const cli = new FakeCli();
    cli.ok(short.leaf + short.ca + short.key);
    let now = short.validTo - 12 * HOUR;
    const cert = make(cli, () => now);
    await cert.ensure(on());
    expect(cert.pair()).toBeNull();
    expect(cert.problem()).toMatch(/^tailscale cert failed: its certificate runs out .+, with less than a day left$/);

    cli.ok(good.leaf + good.ca + good.key);
    now = good.validTo + HOUR;
    await cert.ensure(on());
    expect(cert.pair()).toBeNull();
    expect(cert.problem()).toMatch(/^tailscale cert failed: its certificate ran out /);

    // More than a day left is enough.
    cli.ok(short.leaf + short.ca + short.key);
    now = short.validTo - 25 * HOUR;
    await cert.ensure(on());
    expect(cert.pair()).not.toBeNull();
    expect(cert.problem()).toBeNull();
  });

  it("keeps the last good pair through a failed run, with the problem, and clears the problem once a run works", async () => {
    const cli = new FakeCli();
    const cert = make(cli);
    cli.ok(good.leaf + good.ca + good.key);
    await cert.ensure(on());
    const first = cert.pair();
    expect(first).not.toBeNull();

    cli.fail({ code: 1, stderr: "\n500 Internal Server Error: acme: rate limited\nretry later\n" });
    await cert.ensure(on());
    expect(cert.problem()).toBe("tailscale cert failed: 500 Internal Server Error: acme: rate limited");
    expect(cert.pair()).toBe(first);
    expect(cert.info()).toEqual({ validUntil: new Date(good.validTo).toISOString() });

    cli.fail({ killed: true, code: undefined, message: "Command failed" });
    await cert.ensure(on());
    expect(cert.problem()).toBe("tailscale cert failed: it took longer than 2 minutes and was stopped");
    expect(cert.pair()).toBe(first);

    cli.fail({ code: 1, stderr: "", message: "Command failed: tailscale cert --cert-file - …\nmore" });
    await cert.ensure(on());
    expect(cert.problem()).toBe("tailscale cert failed: Command failed: tailscale cert --cert-file - …");

    cli.ok("no pem here");
    await cert.ensure(on());
    expect(cert.problem()).toBe("tailscale cert failed: its output had no certificate");
    expect(cert.pair()).toBe(first);

    cli.ok(good.leaf + good.ca + good.key);
    await cert.ensure(on());
    expect(cert.problem()).toBeNull();
    // The same certificate again isn't a swap.
    expect(cert.pair()).toBe(first);
  });

  it("drops the pair when the name changes, even if the new name's run fails, and when HTTPS Certificates go off", async () => {
    const cli = new FakeCli();
    const cert = make(cli);
    cli.ok(good.leaf + good.ca + good.key);
    await cert.ensure(on());
    expect(cert.pair()).not.toBeNull();
    cli.fail({ code: 1, stderr: "boom" });
    await cert.ensure(on(OTHER));
    expect(cert.pair()).toBeNull();
    expect(cert.problem()).toBe("tailscale cert failed: boom");

    cli.ok(good.leaf + good.ca + good.key);
    await cert.ensure(on());
    expect(cert.pair()).not.toBeNull();
    await cert.ensure(off());
    expect(cert.pair()).toBeNull();
    expect(cert.problem()).toBe(CERTIFICATES_OFF);
    await cert.ensure({ tailscaleName: null, certDomains: [] });
    expect(cert.problem()).toBeNull();
  });

  it("runs again when the name or CertDomains change, and tells its subscribers only when the pair or problem changes", async () => {
    const cli = new FakeCli();
    const cert = make(cli);
    let told = 0;
    cert.subscribe(() => told++);

    await cert.ensure(off());
    expect(cli.calls).toHaveLength(0);
    expect(told).toBe(1);
    await cert.ensure(off());
    expect(told).toBe(1);

    // HTTPS Certificates turned on: same name, CertDomains changed.
    cli.ok(good.leaf + good.ca + good.key);
    await cert.ensure(on());
    expect(cli.calls.map((c) => c.args.at(-1))).toEqual([NAME]);
    expect(told).toBe(2);

    // Every ensure runs it, tailscaled answering from its copy: the same certificate tells nobody.
    cli.ok(good.leaf + good.ca + good.key);
    await cert.ensure(on());
    expect(cli.calls).toHaveLength(2);
    expect(told).toBe(2);

    // tailscaled renewed it.
    cli.ok(renewed.leaf + renewed.ca + renewed.key);
    await cert.ensure(on());
    expect(cert.pair()!.cert.toString()).toBe(renewed.leaf + renewed.ca);
    expect(told).toBe(3);

    // A new name runs for that name.
    cli.ok(other.leaf + other.ca + other.key);
    await cert.ensure(on(OTHER));
    expect(cli.calls.map((c) => c.args.at(-1))).toEqual([NAME, NAME, NAME, OTHER]);
    expect(cert.name()).toBe(OTHER);
    expect(told).toBe(4);
  });

  it("runs one at a time, and calls made while one runs share the next run, with the latest snapshot", async () => {
    const cli = new FakeCli();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let running = 0;
    let most = 0;
    const cert = new TailscaleCert({
      run: async (file, args, options) => {
        running++;
        most = Math.max(most, running);
        await gate;
        try {
          return await cli.run(file, args, options);
        } finally {
          running--;
        }
      },
    });
    cli.ok(good.leaf + good.ca + good.key);
    cli.ok(other.leaf + other.ca + other.key);
    const a = cert.ensure(on());
    await new Promise((r) => setTimeout(r, 10));
    const b = cert.ensure(on());
    const c = cert.ensure(on(OTHER));
    expect(c).toBe(b);
    release();
    await Promise.all([a, b, c]);
    expect(most).toBe(1);
    expect(cli.calls.map((x) => x.args.at(-1))).toEqual([NAME, OTHER]);
    expect(cert.name()).toBe(OTHER);
  });
  // docs/specs/2026-12-19-run-a-backend-on-linux.md, Tailscale on Linux: a plain user is refused until it's Tailscale's
  // operator, so the problem names the command, and the run is tried again by the minute until it isn't refused.
  describe("when tailscaled refuses this user", () => {
    const RETRY = 25;
    const DENIED = "Access denied: cert access denied\n\nUse 'sudo tailscale cert' or 'tailscale up --operator=$USER'.\n";
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const until = async (done: () => boolean) => {
      for (let i = 0; i < 200 && !done(); i++) await sleep(5);
      expect(done()).toBe(true);
    };
    const refusing = (cli: FakeCli, os: "linux" | "macos" = "linux") =>
      new TailscaleCert({ run: cli.run, os, retryMs: RETRY });

    it("names the operator command and the machine, and gets the certificate by itself once it isn't refused", async () => {
      expect(REFUSED_RETRY_MS).toBe(60_000);
      const cli = new FakeCli();
      const cert = refusing(cli);
      cli.fail({ code: 1, stderr: DENIED });
      cli.ok(good.leaf + good.ca + good.key);
      await cert.ensure(on());
      expect(cert.problem()).toBe(
        "Tailscale refused this user its certificate. Run `sudo tailscale set --operator=$USER` once on mac, and the " +
          "hive picks it up within a minute.",
      );
      expect(cert.problem()).toBe(certRefused("mac"));
      expect(cert.pair()).toBeNull();
      expect(cli.calls).toHaveLength(1);
      // No new ensure: the retry runs it again.
      await until(() => cert.pair() !== null);
      expect(cert.problem()).toBeNull();
      expect(cert.name()).toBe(NAME);
      await sleep(RETRY * 4);
      expect(cli.calls).toHaveLength(2);
      cert.close();
    });

    it("keeps trying while it's still refused", async () => {
      const cli = new FakeCli();
      const cert = refusing(cli);
      for (let i = 0; i < 3; i++) cli.fail({ code: 1, stderr: DENIED });
      cli.ok(good.leaf + good.ca + good.key);
      await cert.ensure(on());
      await until(() => cert.pair() !== null);
      expect(cli.calls).toHaveLength(4);
      cert.close();
    });

    it("says the Mac on macOS", async () => {
      const cli = new FakeCli();
      const cert = refusing(cli, "macos");
      cli.fail({ code: 1, stderr: DENIED });
      await cert.ensure(on());
      expect(cert.problem()).toBe(certRefused("the Mac"));
      cert.close();
    });

    // docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md: the hive's name comes before its label.
    it("names the machine by the hive's name on Linux, and says the Mac on macOS whatever the name", async () => {
      const cli = new FakeCli();
      const cert = new TailscaleCert({ run: cli.run, os: "linux", retryMs: RETRY, name: () => "Build box" });
      cli.fail({ code: 1, stderr: DENIED });
      await cert.ensure(on());
      expect(cert.problem()).toBe(certRefused("Build box"));
      cert.close();
      const mac = new TailscaleCert({ run: cli.run, os: "macos", retryMs: RETRY, name: () => "Build box" });
      cli.fail({ code: 1, stderr: DENIED });
      await mac.ensure(on());
      expect(mac.problem()).toBe(certRefused("the Mac"));
      mac.close();
    });

    it("tries again by itself only after a refusal, not after another failure", async () => {
      const cli = new FakeCli();
      const cert = refusing(cli);
      cli.fail({ code: 1, stderr: "500 Internal Server Error: acme: rate limited" });
      await cert.ensure(on());
      expect(cert.problem()).toBe("tailscale cert failed: 500 Internal Server Error: acme: rate limited");
      await sleep(RETRY * 4);
      expect(cli.calls).toHaveLength(1);
    });

    it("stops trying once another failure, a name gone or HTTPS Certificates off settles it", async () => {
      const cli = new FakeCli();
      const cert = refusing(cli);
      cli.fail({ code: 1, stderr: DENIED });
      cli.fail({ code: 1, stderr: "boom" });
      await cert.ensure(on());
      await until(() => cert.problem() === "tailscale cert failed: boom");
      await sleep(RETRY * 4);
      expect(cli.calls).toHaveLength(2);

      cli.fail({ code: 1, stderr: DENIED });
      await cert.ensure(on());
      await cert.ensure(off());
      expect(cert.problem()).toBe(CERTIFICATES_OFF);
      await sleep(RETRY * 4);
      expect(cli.calls).toHaveLength(3);

      cli.fail({ code: 1, stderr: DENIED });
      await cert.ensure(on());
      await cert.ensure({ tailscaleName: null, certDomains: [] });
      await sleep(RETRY * 4);
      expect(cli.calls).toHaveLength(4);
    });

    it("clears a pending retry on close()", async () => {
      const cli = new FakeCli();
      const cert = refusing(cli);
      cli.fail({ code: 1, stderr: DENIED });
      await cert.ensure(on());
      cert.close();
      await sleep(RETRY * 4);
      expect(cli.calls).toHaveLength(1);
    });
  });
});
