// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Certificates.
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Certificates, type CertificatesOptions, constraintsAreOurs, isPermittedName, nameConstraints, normalName } from ".";

/** Another openssl for the whole file, e.g. Homebrew's OpenSSL 3, to cover the family Linux ships from the Mac. */
const OPENSSL = process.env.HIVE_TEST_OPENSSL ?? "/usr/bin/openssl";
const certificates = (options: CertificatesOptions) => new Certificates({ openssl: OPENSSL, ...options });
const DAY = 24 * 60 * 60_000;

describe("the hive's certificates", { timeout: 30_000 }, () => {
  let dir: string;
  let certs: Certificates;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-tls-test-"));
    certs = certificates({ dir: join(dir, "tls") });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const text = (file: string) => execFileSync(OPENSSL, ["x509", "-in", file, "-noout", "-text"]).toString();
  const verify = (file: string) => {
    try {
      execFileSync(OPENSSL, ["verify", "-CAfile", join(dir, "tls", "ca.crt"), file], { stdio: "pipe" });
      return true;
    } catch {
      return false;
    }
  };
  const sans = () => new X509Certificate(readFileSync(join(dir, "tls", "server.crt"))).subjectAltName;

  // The person's Try it feedback: localhost and Tailscale, nothing else. The root vouches for Tailscale's names and
  // ranges alone, not the local network's.
  it("makes a root that's a CA permitted only .ts.net and Tailscale's ranges", async () => {
    await certs.ensure(["mac.tail4a2b.ts.net", "100.101.1.5"]);
    expect(certs.problem()).toBeNull();
    const root = text(join(dir, "tls", "ca.crt"));
    expect(root).toMatch(/Basic Constraints: critical\s+CA:TRUE/);
    expect(root).toMatch(/Name Constraints: critical\s+Permitted:/);
    for (const name of ["DNS:ts.net", "IP:100.64.0.0/255.192.0.0", "IP:FD7A:115C:A1E0:0:0:0:0:0/FFFF:FFFF:FFFF:0:0:0:0:0"]) {
      expect(root).toContain(name);
    }
    for (const name of ["DNS:local", "IP:10.0.0.0", "IP:172.16.0.0", "IP:192.168.0.0", "IP:FC00:"]) {
      expect(root).not.toContain(name);
    }
    expect(root).toContain("Subject: CN=Claude Hive");
    expect(certs.rootDer()).toEqual(new X509Certificate(readFileSync(join(dir, "tls", "ca.crt"))).raw);
    expect(certs.info()?.fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });

  it("signs a server certificate the root vouches for, and a leaf for another site fails", async () => {
    await certs.ensure(["mac.tail4a2b.ts.net", "100.101.1.2", "fd7a:115c:a1e0::1"]);
    expect(verify(join(dir, "tls", "server.crt"))).toBe(true);
    const server = text(join(dir, "tls", "server.crt"));
    expect(server).toContain("TLS Web Server Authentication");
    expect(server).toContain("Subject: CN=mac.tail4a2b.ts.net");
    expect(sans()).toBe(
      "DNS:mac.tail4a2b.ts.net, IP Address:100.101.1.2, IP Address:FD7A:115C:A1E0:0:0:0:0:1",
    );
    // A leaf for example.com, signed by the same root, is refused: the name constraints hold.
    const work = mkdtempSync(join(tmpdir(), "hive-tls-leaf-"));
    try {
      writeFileSync(join(work, "leaf.cnf"), "[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = example.com\n");
      writeFileSync(join(work, "leaf.ext"), "[v]\nextendedKeyUsage = serverAuth\nsubjectAltName = DNS:example.com\n");
      execFileSync(OPENSSL, ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", join(work, "leaf.key")]);
      execFileSync(OPENSSL, ["req", "-new", "-key", join(work, "leaf.key"), "-config", join(work, "leaf.cnf"), "-out", join(work, "leaf.csr")]);
      execFileSync(OPENSSL, [
        "x509", "-req", "-in", join(work, "leaf.csr"), "-CA", join(dir, "tls", "ca.crt"), "-CAkey", join(dir, "tls", "ca.key"),
        "-set_serial", "7", "-days", "30", "-extfile", join(work, "leaf.ext"), "-extensions", "v", "-out", join(work, "leaf.crt"),
      ], { stdio: "pipe" });
      expect(verify(join(work, "leaf.crt"))).toBe(false);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("makes the server certificate for 730 days, and keeps the keys at 0600", async () => {
    await certs.ensure(["mac.tail4a2b.ts.net"]);
    const server = new X509Certificate(readFileSync(join(dir, "tls", "server.crt")));
    const days = (new Date(server.validTo).getTime() - new Date(server.validFrom).getTime()) / DAY;
    expect(days).toBe(730);
    for (const key of ["ca.key", "server.key"]) expect(statSync(join(dir, "tls", key)).mode & 0o777).toBe(0o600);
    expect(certs.tlsOptions()?.cert.toString()).toContain("BEGIN CERTIFICATE");
  });

  // Settings shows the root's dates beside the root's fingerprint: made once, valid 10 years. A new server certificate,
  // on a new network, never changes them, so nobody comparing thinks the root changed (the spec keeper's fix).
  it("gives the root's fingerprint with the root's own dates, which a new server certificate doesn't change", async () => {
    await certs.ensure(["mac.tail4a2b.ts.net"]);
    const root = new X509Certificate(readFileSync(join(dir, "tls", "ca.crt")));
    const info = certs.info()!;
    expect(info).toEqual({
      fingerprint: root.fingerprint256,
      madeAt: new Date(root.validFrom).toISOString(),
      validUntil: new Date(root.validTo).toISOString(),
    });
    expect((new Date(info.validUntil).getTime() - new Date(info.madeAt).getTime()) / DAY).toBe(3650);
    await certs.ensure(["mac.tail4a2b.ts.net", "100.101.0.7"]);
    expect(certs.info()).toEqual(info);
  });

  it("makes the server certificate again when a name is added, for the current names only, and never the root", async () => {
    const swaps: string[] = [];
    certs.subscribe((pair) => swaps.push(pair.cert.toString()));
    await certs.ensure(["mac.tail4a2b.ts.net", "100.101.1.5"]);
    const root = readFileSync(join(dir, "tls", "ca.crt")).toString();
    const first = readFileSync(join(dir, "tls", "server.crt")).toString();
    expect(swaps).toEqual([first]);
    // A name leaving keeps the certificate: it still names every current one.
    await certs.ensure(["mac.tail4a2b.ts.net"]);
    expect(readFileSync(join(dir, "tls", "server.crt")).toString()).toBe(first);
    expect(swaps).toHaveLength(1);
    await certs.ensure(["mac.tail4a2b.ts.net", "100.101.0.7"]);
    expect(sans()).toBe("DNS:mac.tail4a2b.ts.net, IP Address:100.101.0.7");
    expect(swaps).toHaveLength(2);
    expect(readFileSync(join(dir, "tls", "ca.crt")).toString()).toBe(root);
    // A new Certificates over the same folder reads them back as they are.
    const again = certificates({ dir: join(dir, "tls") });
    await again.ensure(["mac.tail4a2b.ts.net", "100.101.0.7"]);
    expect(again.tlsOptions()?.cert.toString()).toBe(readFileSync(join(dir, "tls", "server.crt")).toString());
    expect(again.info()?.fingerprint).toBe(certs.info()?.fingerprint);
  });

  // docs/specs/2026-12-19-run-a-backend-on-linux.md: OpenSSL 3 printed the constraints so the old check failed, and
  // every start made the root again, breaking the phone's trust. Run with HIVE_TEST_OPENSSL to cover OpenSSL 3 and 4.
  it("keeps the root it made across a second start, byte for byte", async () => {
    const logs: string[] = [];
    const first = certificates({ dir: join(dir, "tls"), log: (m) => logs.push(m) });
    await first.ensure(["mac.tail4a2b.ts.net"]);
    expect(first.problem()).toBeNull();
    const root = readFileSync(join(dir, "tls", "ca.crt"));
    expect(logs.filter((m) => m === "Made the hive's root certificate.")).toHaveLength(1);
    const second = certificates({ dir: join(dir, "tls"), log: (m) => logs.push(m) });
    await second.ensure(["mac.tail4a2b.ts.net"]);
    expect(second.problem()).toBeNull();
    expect(readFileSync(join(dir, "tls", "ca.crt"))).toEqual(root);
    expect(logs.filter((m) => m === "Made the hive's root certificate.")).toHaveLength(1);
    expect(logs.some((m) => m.includes("isn't one this hive made"))).toBe(false);
    expect(second.info()?.fingerprint).toBe(first.info()?.fingerprint);
  });

  it("makes it again with fewer than 30 days left", async () => {
    await certs.ensure(["mac.tail4a2b.ts.net"]);
    const first = readFileSync(join(dir, "tls", "server.crt")).toString();
    const later = certificates({ dir: join(dir, "tls"), now: () => Date.now() + 701 * DAY });
    await later.ensure(["mac.tail4a2b.ts.net"]);
    expect(readFileSync(join(dir, "tls", "server.crt")).toString()).not.toBe(first);
    const sooner = certificates({ dir: join(dir, "tls"), now: () => Date.now() + 699 * DAY });
    const second = readFileSync(join(dir, "tls", "server.crt")).toString();
    await sooner.ensure(["mac.tail4a2b.ts.net"]);
    expect(readFileSync(join(dir, "tls", "server.crt")).toString()).toBe(second);
  });

  it("leaves out names the root can't vouch for", async () => {
    await certs.ensure([
      "mac.tail4a2b.ts.net", "mac.local", "example.com", "8.8.8.8", "fe80::1", "bad name.ts.net", "192.168.1.5", "100.101.1.5",
    ]);
    expect(sans()).toBe("DNS:mac.tail4a2b.ts.net, IP Address:100.101.1.5");
  });

  // The adversarial pass: what the root can vouch for if its key is ever taken, and a root found on disk.
  describe("hardening", () => {
    /** A leaf signed with the root in `tls`, for the extensions given; whether openssl verify accepts it. */
    const leaf = (ext: string, purpose: string[] = []) => {
      const work = mkdtempSync(join(tmpdir(), "hive-tls-leaf-"));
      try {
        writeFileSync(join(work, "leaf.cnf"), "[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = leaf\n");
        writeFileSync(join(work, "leaf.ext"), `[v]\n${ext}\n`);
        execFileSync(OPENSSL, ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", join(work, "leaf.key")]);
        execFileSync(OPENSSL, ["req", "-new", "-key", join(work, "leaf.key"), "-config", join(work, "leaf.cnf"), "-out", join(work, "leaf.csr")]);
        execFileSync(OPENSSL, [
          "x509", "-req", "-in", join(work, "leaf.csr"), "-CA", join(dir, "tls", "ca.crt"), "-CAkey", join(dir, "tls", "ca.key"),
          "-set_serial", "9", "-days", "30", "-extfile", join(work, "leaf.ext"), "-extensions", "v", "-out", join(work, "leaf.crt"),
        ], { stdio: "pipe" });
        try {
          execFileSync(OPENSSL, ["verify", "-CAfile", join(dir, "tls", "ca.crt"), ...purpose, join(work, "leaf.crt")], { stdio: "pipe" });
          return true;
        } catch {
          return false;
        }
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    };

    it("makes a root that signs no other CA and no mail certificate, only servers", async () => {
      await certs.ensure(["mac.tail4a2b.ts.net"]);
      const root = text(join(dir, "tls", "ca.crt"));
      expect(root).toMatch(/CA:TRUE, pathlen:0/);
      expect(root).toMatch(/Extended Key Usage:\s+TLS Web Server Authentication/);
      expect(root).toContain("email:.invalid");
      expect(leaf("subjectAltName = email:ceo@bank.example\nextendedKeyUsage = emailProtection", ["-purpose", "smimesign"])).toBe(false);
      expect(leaf("subjectAltName = DNS:mac.tail4a2b.ts.net\nextendedKeyUsage = serverAuth", ["-purpose", "sslserver"])).toBe(true);
    });

    it("makes a new root over one on disk that isn't the hive's own, or whose key doesn't match", async () => {
      const tls = join(dir, "tls");
      mkdirSync(tls, { recursive: true, mode: 0o700 });
      // A plain CA, as a process with the user's rights could leave there before the phone trusts the root.
      writeFileSync(join(tls, "plain.cnf"), "[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = Claude Hive\n[v3]\nbasicConstraints = critical, CA:true\n");
      execFileSync(OPENSSL, ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", join(tls, "ca.key")]);
      execFileSync(OPENSSL, ["req", "-x509", "-new", "-key", join(tls, "ca.key"), "-days", "30", "-config", join(tls, "plain.cnf"), "-extensions", "v3", "-out", join(tls, "ca.crt")]);
      const planted = readFileSync(join(tls, "ca.crt")).toString();
      await certs.ensure(["mac.tail4a2b.ts.net"]);
      expect(readFileSync(join(tls, "ca.crt")).toString()).not.toBe(planted);
      expect(text(join(tls, "ca.crt"))).toContain("Name Constraints: critical");

      // Our own certificate with another key beside it.
      const ours = readFileSync(join(tls, "ca.crt")).toString();
      execFileSync(OPENSSL, ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", join(tls, "ca.key")]);
      const again = certificates({ dir: tls });
      await again.ensure(["mac.tail4a2b.ts.net"]);
      expect(readFileSync(join(tls, "ca.crt")).toString()).not.toBe(ours);
      expect(verify(join(tls, "server.crt"))).toBe(true);
    });

    // The person's Try it feedback: a root made by the earlier build, which also vouched for .local names and the
    // local network's ranges, is made again with Tailscale's alone.
    it("makes a new root over the earlier build's, which also vouched for the local network", async () => {
      const tls = join(dir, "tls");
      mkdirSync(tls, { recursive: true, mode: 0o700 });
      writeFileSync(join(tls, "old.cnf"),
        "[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = Claude Hive\n[v3]\nbasicConstraints = critical, CA:true, pathlen:0\n" +
        "keyUsage = critical, keyCertSign, cRLSign\nextendedKeyUsage = serverAuth\nnameConstraints = critical, " +
        "permitted;DNS:ts.net, permitted;DNS:local, permitted;IP:10.0.0.0/255.0.0.0, permitted;IP:172.16.0.0/255.240.0.0, " +
        "permitted;IP:192.168.0.0/255.255.0.0, permitted;IP:100.64.0.0/255.192.0.0, permitted;IP:fc00::/fe00:0:0:0:0:0:0:0, " +
        "permitted;email:.invalid\n");
      execFileSync(OPENSSL, ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", join(tls, "ca.key")]);
      execFileSync(OPENSSL, ["req", "-x509", "-new", "-key", join(tls, "ca.key"), "-days", "30", "-config", join(tls, "old.cnf"), "-extensions", "v3", "-out", join(tls, "ca.crt")]);
      expect(text(join(tls, "ca.crt"))).toContain("DNS:local");
      await certs.ensure(["mac.tail4a2b.ts.net"]);
      const root = text(join(tls, "ca.crt"));
      expect(root).not.toContain("DNS:local");
      expect(root).not.toContain("IP:192.168.0.0");
      expect(root).toContain("IP:FD7A:115C:A1E0:0:0:0:0:0/FFFF:FFFF:FFFF:0:0:0:0:0");
      expect(verify(join(tls, "server.crt"))).toBe(true);
    });

    it("keeps its folder to the user, and refuses a folder that's a link", async () => {
      const tls = join(dir, "tls");
      mkdirSync(tls, { recursive: true, mode: 0o755 });
      chmodSync(tls, 0o755);
      await certs.ensure(["mac.tail4a2b.ts.net"]);
      expect(statSync(tls).mode & 0o777).toBe(0o700);

      const elsewhere = join(dir, "elsewhere");
      mkdirSync(elsewhere, { mode: 0o700 });
      symlinkSync(elsewhere, join(dir, "linked"));
      const linked = certificates({ dir: join(dir, "linked") });
      await linked.ensure(["mac.tail4a2b.ts.net"]);
      expect(linked.problem()).toMatch(/isn't a folder of its own/);
      expect(linked.tlsOptions()).toBeNull();
    });
  });

  it("says why when openssl can't run, with no certificate to serve", async () => {
    const broken = certificates({ dir: join(dir, "broken"), openssl: join(dir, "no-openssl-here") });
    await broken.ensure(["mac.tail4a2b.ts.net"]);
    expect(broken.problem()).toMatch(/^The hive couldn't make its certificate: /);
    expect(broken.tlsOptions()).toBeNull();
    expect(broken.info()).toBeNull();
  });
});

describe("names", () => {
  it("permits .ts.net and Tailscale's addresses only", () => {
    for (const ok of ["mac.tail4a2b.ts.net", "100.64.0.1", "100.127.255.254", "fd7a:115c:a1e0::1"]) {
      expect([ok, isPermittedName(ok)]).toEqual([ok, true]);
    }
    for (const no of [
      "mac.local", "10.1.2.3", "172.31.0.1", "192.168.0.10", "fd00::1", "100.128.0.1", "fd7a:115c:a1e1::1",
      "example.com", "local", "ts.net.evil.com", "8.8.8.8", "fe80::1", "2001:db8::1", "a b.ts.net", "-x.ts.net",
    ]) {
      expect([no, isPermittedName(no)]).toEqual([no, false]);
    }
  });

  it("normalises IPv6 and case", () => {
    expect(normalName("FD7A:115C:A1E0:0:0:0:0:1")).toBe("fd7a:115c:a1e0::1");
    expect(normalName("Mac.Tail4a2b.TS.net")).toBe("mac.tail4a2b.ts.net");
  });

  it("writes the constraints in openssl's ip/mask form", () => {
    expect(nameConstraints()).toBe(
      "permitted;DNS:ts.net, permitted;IP:100.64.0.0/255.192.0.0, permitted;IP:fd7a:115c:a1e0::/ffff:ffff:ffff:0:0:0:0:0, " +
        "permitted;email:.invalid",
    );
  });
});

// docs/specs/2026-12-19-run-a-backend-on-linux.md, Certificates: the root check reads the Permitted block by its
// indentation, whichever openssl printed it.
describe("the root's printed constraints", () => {
  const head = [
    "        X509v3 extensions:",
    "            X509v3 Basic Constraints: critical",
    "                CA:TRUE, pathlen:0",
    "            X509v3 Key Usage: critical",
    "                Certificate Sign, CRL Sign",
    "            X509v3 Extended Key Usage: ",
    "                TLS Web Server Authentication",
    "            X509v3 Subject Key Identifier: ",
    "                F8:1C:C8:D1:19:DD:5B:0B:D8:F0:E1:4D:1A:D7:2A:30:69:B0:0D:4F",
    "            X509v3 Name Constraints: critical",
    "                Permitted:",
  ];
  const entries = [
    "                  DNS:ts.net",
    "                  IP:100.64.0.0/255.192.0.0",
    "                  IP:FD7A:115C:A1E0:0:0:0:0:0/FFFF:FFFF:FFFF:0:0:0:0:0",
    "                  email:.invalid",
  ];
  /** LibreSSL 3.3.6, macOS's: the block ends with a blank line. */
  const libre = (lines = entries) => [
    ...head, ...lines, "", "    Signature Algorithm: ecdsa-with-SHA256", "         30:46:02:21:00:d4:ba:49:8f:88:c9:f5", "",
  ].join("\n");
  /** OpenSSL 3 and 4: straight on to the signature, itself indented. */
  const openssl3 = (lines = entries) => [
    ...head, ...lines, "    Signature Algorithm: ecdsa-with-SHA256", "    Signature Value:",
    "        30:46:02:21:00:d4:ba:49:8f:88:c9:f5", "",
  ].join("\n");

  it("reads LibreSSL's block, which ends in a blank line, and OpenSSL 3's, which runs into the signature", () => {
    expect(constraintsAreOurs(libre())).toBe(true);
    expect(constraintsAreOurs(openssl3())).toBe(true);
  });

  it("ends the block at a less-indented extension after it", () => {
    const text = [...head, ...entries, "            X509v3 Authority Key Identifier: ", "                F8:1C", ""].join("\n");
    expect(constraintsAreOurs(text)).toBe(true);
  });

  it("refuses an extra entry of another type, a missing entry, an extra one of ours, and an excluded block", () => {
    for (const print of [libre, openssl3]) {
      expect(constraintsAreOurs(print([...entries, "                  URI:.example.com"]))).toBe(false);
      expect(constraintsAreOurs(print([...entries, "                  othername: 1.2.3.4::x"]))).toBe(false);
      expect(constraintsAreOurs(print(entries.slice(0, 3)))).toBe(false);
      expect(constraintsAreOurs(print([...entries, "                  DNS:local"]))).toBe(false);
      expect(constraintsAreOurs(print([...entries, "                  DNS:ts.net"]))).toBe(false);
      expect(constraintsAreOurs(print([...entries, "                Excluded:", "                  DNS:evil.ts.net"]))).toBe(false);
      expect(constraintsAreOurs(print(["                  DNS:ts.net IP:100.64.0.0/255.192.0.0", ...entries.slice(2)]))).toBe(false);
    }
  });

  it("refuses a root that isn't CA:TRUE, pathlen:0 or whose constraints aren't critical", () => {
    expect(constraintsAreOurs(libre().replace("CA:TRUE, pathlen:0", "CA:TRUE"))).toBe(false);
    expect(constraintsAreOurs(openssl3().replace("Name Constraints: critical", "Name Constraints: "))).toBe(false);
    expect(constraintsAreOurs(head.slice(0, 9).join("\n"))).toBe(false);
  });

  it("compares IPs by value, in either form", () => {
    const compressed = entries.map((line) =>
      line.replace("IP:FD7A:115C:A1E0:0:0:0:0:0/FFFF:FFFF:FFFF:0:0:0:0:0", "IP:fd7a:115c:a1e0::/ffff:ffff:ffff::"));
    expect(constraintsAreOurs(openssl3(compressed))).toBe(true);
    const wider = entries.map((line) => line.replace("255.192.0.0", "255.0.0.0"));
    expect(constraintsAreOurs(libre(wider))).toBe(false);
  });
});
