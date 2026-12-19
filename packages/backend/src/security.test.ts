// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Who's asking: the guard.
import { describe, expect, it } from "vitest";
import { classify, tailnetOf, type Facts, type GuardOptions } from "./security";

const PORT = 4317;
const make = (): GuardOptions => ({
  ports: [PORT, 5173],
  hivePort: PORT,
  names: () => ["mac.tail4a2b.ts.net", "100.96.100.101", "fd7a:115c:a1e0::1"],
});

/** The Mac's own page, by default. */
const mac = (over: Partial<Facts> = {}): Facts => ({
  remote: "127.0.0.1", tls: false, host: `localhost:${PORT}`, origin: undefined, method: "GET",
  path: "/api/board", url: "/api/board", ...over,
});
/** A phone over Tailscale, by default. */
const phone = (over: Partial<Facts> = {}): Facts => ({
  remote: "100.101.1.2", tls: true, host: `mac.tail4a2b.ts.net:${PORT}`, origin: undefined,
  method: "GET", path: "/api/board", url: "/api/board", ...over,
});

describe("classify: the Mac", () => {
  it("is a loopback socket with a localhost or 127.0.0.1 Host on one of the page's ports", () => {
    for (const remote of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      for (const host of [`localhost:${PORT}`, `127.0.0.1:${PORT}`, "localhost:5173", `LOCALHOST:${PORT}`]) {
        expect(classify(mac({ remote, host }), make())).toEqual({ client: { kind: "mac" } });
      }
    }
  });

  it("keeps today's Origin rules: its own page, the dev page, and null only for a mockup read", () => {
    const opts = make();
    expect(classify(mac({ origin: `http://localhost:${PORT}` }), opts)).toEqual({ client: { kind: "mac" } });
    expect(classify(mac({ origin: "http://127.0.0.1:5173" }), opts)).toEqual({ client: { kind: "mac" } });
    expect(classify(mac({ origin: "https://evil.example" }), opts)).toMatchObject({ status: 403 });
    expect(classify(mac({ origin: `https://localhost:${PORT}` }), opts)).toMatchObject({ status: 403 });
    expect(classify(mac({ origin: "null" }), opts)).toMatchObject({ status: 403 });
    expect(classify(mac({ origin: "null", path: "/api/cards/c1/mockup/index.html" }), opts)).toEqual({ client: { kind: "mac" } });
    expect(classify(mac({ origin: "null", method: "POST", path: "/api/cards/c1/mockup/index.html" }), opts))
      .toMatchObject({ status: 403 });
  });

  // The adversarial pass: a card's app reached through the Try it proxy may relay to the hive on loopback.
  it("never takes a request that came through the Try it proxy for the Mac's page", () => {
    expect(classify(mac({ viaDeviceProxy: true }), make())).toEqual({ status: 308, location: `https://localhost:${PORT}/api/board` });
    expect(classify(mac({ viaDeviceProxy: true, host: `127.0.0.1:${PORT}` }), make())).toMatchObject({ status: 308 });
  });
});

describe("classify: plain HTTP that isn't the Mac", () => {
  it("gets only a bodyless 308 to https://<host><path>", () => {
    expect(classify(phone({ tls: false, url: "/cards/c1?x=1" }), make())).toEqual({
      status: 308, location: `https://mac.tail4a2b.ts.net:${PORT}/cards/c1?x=1`,
    });
  });

  it("redirects a non-loopback socket even with a localhost Host", () => {
    expect(classify(mac({ remote: "100.101.1.2" }), make())).toEqual({ status: 308, location: `https://localhost:${PORT}/api/board` });
  });

  it("redirects a loopback socket with a Host that isn't local, as DNS rebinding sends", () => {
    expect(classify(mac({ host: `evil.example:${PORT}` }), make())).toEqual({
      status: 308, location: `https://evil.example:${PORT}/api/board`,
    });
  });

  it("refuses a missing or broken Host with nothing", () => {
    expect(classify(phone({ tls: false, host: undefined }), make())).toEqual({ status: 400, body: null });
    expect(classify(phone({ tls: false, host: "a b" }), make())).toEqual({ status: 400, body: null });
  });
});

describe("classify: over TLS", () => {
  it("refuses a Host outside the certificate's names, or on another port: DNS rebinding", () => {
    for (const host of [
      `evil.example:${PORT}`, "mac.tail4a2b.ts.net:5173", "mac.tail4a2b.ts.net", `mac.local:${PORT}`, `localhost:${PORT}`,
      `127.0.0.1:${PORT}`, `192.168.1.24:${PORT}`,
    ]) {
      expect([host, classify(phone({ host }), make())]).toEqual([host, { status: 403, body: { error: "This hive only answers its own page." } }]);
    }
    // A loopback socket over TLS with a foreign Host is no different.
    expect(classify(phone({ remote: "127.0.0.1", host: `evil.example:${PORT}` }), make())).toMatchObject({ status: 403 });
  });

  it("lets any device in at one of the set's names, IPv6 bracketed, in any case: there's no pairing", () => {
    for (const host of [
      `mac.tail4a2b.ts.net:${PORT}`, `MAC.TAIL4A2B.TS.NET:${PORT}`, `100.96.100.101:${PORT}`, `[fd7a:115c:a1e0::1]:${PORT}`,
    ]) {
      expect([host, classify(phone({ host }), make())]).toEqual([host, { client: { kind: "device" } }]);
    }
    for (const [method, path] of [["GET", "/"], ["POST", "/api/cards"], ["GET", "/api/events"], ["GET", "/api/devices"]] as const) {
      expect([method, path, classify(phone({ method, path }), make())]).toEqual([method, path, { client: { kind: "device" } }]);
    }
  });

  it("refuses a foreign Origin, and takes its own https Origin", () => {
    expect(classify(phone({ origin: "https://evil.example" }), make())).toEqual({ status: 403, body: { error: "Requests from other sites are refused." } });
    expect(classify(phone({ origin: `http://mac.tail4a2b.ts.net:${PORT}` }), make())).toMatchObject({ status: 403 });
    expect(classify(phone({ origin: `https://mac.tail4a2b.ts.net:6223` }), make())).toMatchObject({ status: 403 });
    expect(classify(phone({ origin: `https://mac.tail4a2b.ts.net:${PORT}` }), make())).toEqual({ client: { kind: "device" } });
    expect(classify(phone({ origin: `https://100.96.100.101:${PORT}` }), make())).toEqual({ client: { kind: "device" } });
  });

  it("takes Origin null only on a read of a mockup file, as on the Mac", () => {
    const opts = make();
    const mockup = { origin: "null", path: "/api/cards/c1/mockup/js/app.js" };
    expect(classify(phone(mockup), opts)).toEqual({ client: { kind: "device" } });
    expect(classify(phone({ ...mockup, method: "HEAD" }), opts)).toEqual({ client: { kind: "device" } });
    expect(classify(phone({ ...mockup, method: "POST" }), opts)).toMatchObject({ status: 403 });
    expect(classify(phone({ ...mockup, path: "/api/board" }), opts)).toMatchObject({ status: 403 });
    expect(classify(phone({ ...mockup, path: "/api/cards/c1/mockup/" }), opts)).toMatchObject({ status: 403 });
  });
});

// docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md, The guard and CORS.
describe("classify: another hive's page on the tailnet", () => {
  const TAILNET = "tail4a2b.ts.net";
  const withTailnet = (tailnet: string | null = TAILNET): GuardOptions => ({ ...make(), tailnet: () => tailnet });
  const refused = { status: 403, body: { error: "Requests from other sites are refused." } };

  it("lets a device in from https://<label>.<tailnet>:<hive port>, and returns that Origin as corsOrigin", () => {
    for (const origin of [`https://studio.${TAILNET}:${PORT}`, `https://mini-2.${TAILNET}:${PORT}`]) {
      expect(classify(phone({ origin }), withTailnet())).toEqual({ client: { kind: "device" }, corsOrigin: origin });
    }
    expect(classify(phone({ origin: `https://studio.${TAILNET}:${PORT}`, method: "OPTIONS" }), withTailnet()))
      .toEqual({ client: { kind: "device" }, corsOrigin: `https://studio.${TAILNET}:${PORT}` });
  });

  it("gives the hive's own https Origin, and a mockup's null, no corsOrigin", () => {
    expect(classify(phone({ origin: `https://mac.${TAILNET}:${PORT}` }), withTailnet())).toEqual({ client: { kind: "device" } });
    expect(classify(phone({ origin: "null", path: "/api/cards/c1/mockup/index.html" }), withTailnet()))
      .toEqual({ client: { kind: "device" } });
    expect(classify(phone(), withTailnet())).toEqual({ client: { kind: "device" } });
  });

  it("refuses the hive's port + 1000 (a Try it app), no port, an IP, two labels, another tailnet or plain http", () => {
    const opts = withTailnet();
    for (const origin of [
      `https://mac.${TAILNET}:${PORT + 1000}`,
      `https://studio.${TAILNET}:${PORT + 1000}`,
      `https://studio.${TAILNET}`,
      `https://studio.${TAILNET}:`,
      `https://studio.${TAILNET}:0${PORT}`,
      `https://100.96.100.102:${PORT}`,
      `https://[fd7a:115c:a1e0::2]:${PORT}`,
      `https://a.studio.${TAILNET}:${PORT}`,
      `https://.${TAILNET}:${PORT}`,
      `https://${TAILNET}:${PORT}`,
      `https://studio_x.${TAILNET}:${PORT}`,
      `https://studio.tail9999.ts.net:${PORT}`,
      `https://studio.evil${TAILNET}:${PORT}`,
      `https://studio.${TAILNET}.evil.example:${PORT}`,
      `http://studio.${TAILNET}:${PORT}`,
      "https://evil.example",
    ]) {
      expect(classify(phone({ origin }), opts), origin).toEqual(refused);
    }
  });

  it("refuses every tailnet Origin while the hive has no Tailscale name", () => {
    expect(classify(phone({ origin: `https://studio.${TAILNET}:${PORT}` }), withTailnet(null))).toEqual(refused);
    expect(classify(phone({ origin: `https://studio.${TAILNET}:${PORT}` }), make())).toEqual(refused);
  });

  it("still asks the Host rule first, and leaves the Mac's localhost rules as they were", () => {
    const opts = withTailnet();
    const origin = `https://studio.${TAILNET}:${PORT}`;
    expect(classify(phone({ origin, host: `studio.${TAILNET}:${PORT}` }), opts))
      .toEqual({ status: 403, body: { error: "This hive only answers its own page." } });
    expect(classify(phone({ origin, tls: false }), opts)).toMatchObject({ status: 308 });
    expect(classify(mac({ origin }), opts)).toEqual(refused);
    expect(classify(mac({ origin: `http://localhost:${PORT}` }), opts)).toEqual({ client: { kind: "mac" } });
  });
});

describe("tailnetOf", () => {
  it("gives the name minus its first label, lowercase", () => {
    expect(tailnetOf("mac.tail4a2b.ts.net")).toBe("tail4a2b.ts.net");
    expect(tailnetOf("Mac.Tail4A2B.ts.net.")).toBe("tail4a2b.ts.net");
  });

  it("is null for no name, or a name with no dot", () => {
    expect(tailnetOf(null)).toBeNull();
    expect(tailnetOf("")).toBeNull();
    expect(tailnetOf("mac")).toBeNull();
    expect(tailnetOf("mac.")).toBeNull();
  });
});

describe("classify: the Mac's own Tailscale tab", () => {
  const OWN = "100.96.100.101";
  const own = (): GuardOptions => ({ ...make(), ownAddresses: () => [OWN, "fd7a:115c:a1e0::1"] });

  it("is marked fromThisMachine for a TLS request from one of the hive's own addresses, and stays a device", () => {
    for (const remote of [OWN, `::ffff:${OWN}`, "fd7a:115c:a1e0::1"]) {
      expect(classify(phone({ remote }), own())).toEqual({ client: { kind: "device" }, fromThisMachine: true });
    }
  });

  it("keeps CORS for another hive's page, and marks it", () => {
    const opts = { ...own(), tailnet: () => "tail4a2b.ts.net" };
    const origin = `https://studio.tail4a2b.ts.net:${PORT}`;
    expect(classify(phone({ remote: OWN, origin }), opts)).toEqual({
      client: { kind: "device" }, corsOrigin: origin, fromThisMachine: true,
    });
  });

  it("is not marked for another Tailscale address", () => {
    expect(classify(phone({ remote: "100.101.1.2" }), own())).toEqual({ client: { kind: "device" } });
  });

  it("is not marked when the Try it proxy forwarded it", () => {
    expect(classify(phone({ remote: OWN, viaDeviceProxy: true }), own())).toEqual({ client: { kind: "device" } });
  });

  it("is never marked on the loopback Mac page", () => {
    expect(classify(mac(), own())).toEqual({ client: { kind: "mac" } });
  });

  it("changes no refusal", () => {
    expect(classify(phone({ remote: OWN, host: "evil.example" }), own())).toMatchObject({ status: 403 });
    expect(classify(phone({ remote: OWN, origin: "https://evil.example" }), own())).toMatchObject({ status: 403 });
    expect(classify(phone({ remote: OWN, tls: false }), own())).toMatchObject({ status: 308 });
  });
});
