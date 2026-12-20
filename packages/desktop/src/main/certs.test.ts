// The app's certificate check: a chain that ends at this Mac's hive root, matched by its fingerprint, against throwaway
// certificates made once with openssl (fixtures/): the hive's root and a leaf it signed for mac.tail1234.ts.net and
// 100.96.100.101, valid until 2126, and a stranger's root and leaf for the same names.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { derOf, fingerprintOf, makeCertVerifier } from "./certs.js";

const pem = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", `${name}.crt`), "utf8");
const ROOT = pem("hive-root");
const LEAF = pem("hive-leaf");
const STRANGER_ROOT = pem("stranger-root");
const STRANGER_LEAF = pem("stranger-leaf");
const FINGERPRINT = fingerprintOf(derOf(ROOT));
const ROOT_DER = derOf(ROOT).toString("base64");
const HOST = "mac.tail1234.ts.net";

function verdict(
  verify: ReturnType<typeof makeCertVerifier>,
  certificate: { data: string; issuerCert?: unknown },
  hostname = HOST,
): number | undefined {
  let got: number | undefined;
  verify({ hostname, certificate: certificate as { data: string } }, (r) => (got = r));
  return got;
}

describe("cert verifier", () => {
  it("fingerprints the DER as uppercase colon hex", () => {
    expect(FINGERPRINT).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });

  it("answers 0 for the hive's leaf alone, which is what the hive serves, with the root the app carries", () => {
    for (const f of [FINGERPRINT, FINGERPRINT.toLowerCase()]) {
      expect(verdict(makeCertVerifier(f, ROOT_DER), { data: LEAF })).toBe(0);
    }
    expect(verdict(makeCertVerifier(FINGERPRINT, ROOT_DER), { data: LEAF }, "100.96.100.101")).toBe(0);
  });

  it("answers 0 for a chain that ends at the fingerprint, with no root carried", () => {
    expect(verdict(makeCertVerifier(FINGERPRINT), { data: LEAF, issuerCert: { data: ROOT } })).toBe(0);
  });

  it("answers -3 for another root's leaf, another host, a carried root that isn't the fingerprint's, or no fingerprint", () => {
    const verify = makeCertVerifier(FINGERPRINT, ROOT_DER);
    expect(verdict(verify, { data: STRANGER_LEAF })).toBe(-3);
    expect(verdict(verify, { data: STRANGER_LEAF, issuerCert: { data: STRANGER_ROOT } })).toBe(-3);
    expect(verdict(verify, { data: LEAF }, "other.tail1234.ts.net")).toBe(-3);
    // A stranger's root sent along under the hive's leaf doesn't match the fingerprint, and doesn't sign the leaf.
    expect(verdict(makeCertVerifier(FINGERPRINT), { data: LEAF, issuerCert: { data: STRANGER_ROOT } })).toBe(-3);
    expect(verdict(makeCertVerifier(FINGERPRINT, derOf(STRANGER_ROOT).toString("base64")), { data: LEAF })).toBe(-3);
    expect(verdict(makeCertVerifier(null, ROOT_DER), { data: LEAF })).toBe(-3);
    expect(verdict(makeCertVerifier(FINGERPRINT, ROOT_DER), { data: "not a certificate" })).toBe(-3);
  });

  it("answers -3 once the leaf is out of its dates", () => {
    const later = makeCertVerifier(FINGERPRINT, ROOT_DER, () => Date.parse("2127-01-01T00:00:00Z"));
    expect(verdict(later, { data: LEAF })).toBe(-3);
  });
});
