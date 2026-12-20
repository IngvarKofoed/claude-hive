import { createHash, X509Certificate } from "node:crypto";
import { isIP } from "node:net";

interface Cert {
  data: string;
  issuerCert?: Cert | null;
}

/** Electron's `Certificate.data` is PEM; the fingerprint is over its DER. */
export function derOf(pem: string): Buffer {
  const body = pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return Buffer.from(body, "base64");
}

/** SHA-256 over DER in uppercase colon hex, the form the hive reports. */
export function fingerprintOf(der: Uint8Array): string {
  const hex = createHash("sha256").update(der).digest("hex").toUpperCase();
  return hex.match(/../g)!.join(":");
}

const normal = (fingerprint: string) => fingerprint.replace(/[^0-9a-f]/gi, "").toLowerCase();

/**
 * Whether each certificate in `path` (the leaf first) is issued and signed by the next, the last by `anchor`, every one
 * is within its dates, and the leaf names `hostname`.
 */
function chainsTo(path: X509Certificate[], anchor: X509Certificate, hostname: string, now: number): boolean {
  if (path.length === 0) return false;
  for (let i = 0; i < path.length; i++) {
    const cert = path[i]!;
    const issuer = path[i + 1] ?? anchor;
    if (!cert.checkIssued(issuer) || !cert.verify(issuer.publicKey)) return false;
    if (now < Date.parse(cert.validFrom) || now > Date.parse(cert.validTo)) return false;
  }
  const leaf = path[0]!;
  return isIP(hostname) ? leaf.checkIP(hostname) !== undefined : leaf.checkHost(hostname) !== undefined;
}

/**
 * The proc for `session.setCertificateVerifyProc`: 0 for a chain that ends at this Mac's hive root, -3 (Chromium's own
 * verdict, which trusts whatever macOS trusts) for everything else, and always -3 without a fingerprint.
 *
 * The hive serves its leaf alone, so the root comes with the app: `rootDer`, base64 DER, which counts only when its
 * fingerprint is the one written in at build time. A server that sends the root along has it matched by the fingerprint
 * too. Either way the leaf must chain to it by signature, be within its dates and name the host.
 */
export function makeCertVerifier(fingerprint: string | null, rootDer: string | null = null, now: () => number = Date.now) {
  const wanted = fingerprint ? normal(fingerprint) : null;
  let root: X509Certificate | null = null;
  if (wanted && rootDer) {
    try {
      const parsed = new X509Certificate(Buffer.from(rootDer, "base64"));
      if (normal(parsed.fingerprint256) === wanted) root = parsed;
    } catch {
      root = null;
    }
  }
  return (request: { hostname: string; certificate: Cert }, callback: (result: number) => void): void => {
    if (wanted) {
      try {
        const certs: X509Certificate[] = [];
        let cert: Cert | null | undefined = request.certificate;
        for (let i = 0; cert && i < 16; i++) {
          certs.push(new X509Certificate(derOf(cert.data)));
          cert = cert.issuerCert;
        }
        const last = certs.at(-1);
        if (last && normal(last.fingerprint256) === wanted && chainsTo(certs.slice(0, -1), last, request.hostname, now())) {
          return callback(0);
        }
        if (root && chainsTo(certs, root, request.hostname, now())) return callback(0);
      } catch {
        // Chromium's verdict.
      }
    }
    callback(-3);
  };
}
