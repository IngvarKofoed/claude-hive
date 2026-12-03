// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Listening: one port, two protocols.
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { createServer, type AddressInfo, connect } from "node:net";
import { connect as tlsConnect, createSecureContext, type SecureContext } from "node:tls";
import { X509Certificate } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Certificates, type TlsPair } from "../tls";
import { listenOn, type Listening } from "./listener";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

class FakeTls {
  private listeners = new Set<(pair: TlsPair) => void>();
  /** Set to pick a context by SNI, as DeviceTls does. */
  contextFor?: (servername: string) => SecureContext | undefined;
  constructor(public pair: TlsPair | null) {}
  tlsOptions() {
    return this.pair;
  }
  subscribe(listener: (pair: TlsPair) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  swap(pair: TlsPair) {
    this.pair = pair;
    for (const l of this.listeners) l(pair);
  }
}

class FakeSet {
  private listeners = new Set<(s: { addresses: string[] }) => void>();
  constructor(public addresses: string[]) {}
  snapshot() {
    return { addresses: this.addresses };
  }
  subscribe(listener: (s: { addresses: string[] }) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  set(addresses: string[]) {
    this.addresses = addresses;
    for (const l of this.listeners) l({ addresses });
  }
}

interface Seen {
  status: number;
  body: string;
  cert?: string;
}

const handler = (req: IncomingMessage, res: ServerResponse) => {
  res.end(JSON.stringify({ encrypted: !!(req.socket as TLSSocket).encrypted, path: req.url }));
};

describe("listenOn", { timeout: 30_000 }, () => {
  let dir: string;
  let first: TlsPair;
  let second: TlsPair;
  let third: TlsPair;
  let listening: Listening | null = null;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "hive-listener-"));
    const a = new Certificates({ dir: join(dir, "a") });
    await a.ensure(["mac.tail4a2b.ts.net"]);
    first = a.tlsOptions()!;
    const b = new Certificates({ dir: join(dir, "b") });
    await b.ensure(["other.tail4a2b.ts.net"]);
    second = b.tlsOptions()!;
    const c = new Certificates({ dir: join(dir, "c") });
    await c.ensure(["mac.tail4a2b.ts.net"]);
    third = c.tlsOptions()!;
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  afterEach(async () => {
    await listening?.close();
    listening = null;
  });

  const plain = (host: string, port: number, path = "/") =>
    new Promise<Seen>((resolve, reject) => {
      const req = httpRequest({ host, port, path }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode!, body }));
      });
      req.on("error", reject);
      req.end();
    });
  const secure = (host: string, port: number, path = "/") =>
    new Promise<Seen>((resolve, reject) => {
      const req = httpsRequest({ host, port, path, rejectUnauthorized: false, agent: false }, (res) => {
        const cert = (res.socket as TLSSocket).getPeerCertificate().fingerprint256;
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode!, body, cert }));
      });
      req.on("error", reject);
      req.end();
    });

  it("serves plain HTTP and HTTPS on one port, to one handler", async () => {
    const port = await freePort();
    listening = listenOn({ port, loopback: true, addresses: new FakeSet([]), tls: new FakeTls(first), handlers: { http: handler, https: handler } });
    await listening.ready;
    expect(JSON.parse((await plain("127.0.0.1", port, "/a")).body)).toEqual({ encrypted: false, path: "/a" });
    expect(JSON.parse((await secure("127.0.0.1", port, "/b")).body)).toEqual({ encrypted: true, path: "/b" });
    expect(JSON.parse((await plain("::1", port, "/c")).body)).toEqual({ encrypted: false, path: "/c" });
    expect(listening.listening().sort()).toEqual(["127.0.0.1", "::1"]);
  });

  it("closes a TLS hello while there's no certificate, and plain HTTP when there's no plain handler", async () => {
    const port = await freePort();
    listening = listenOn({ port, loopback: true, addresses: new FakeSet([]), tls: new FakeTls(null), handlers: { http: handler, https: handler } });
    await listening.ready;
    await expect(secure("127.0.0.1", port)).rejects.toThrow();
    expect((await plain("127.0.0.1", port)).status).toBe(200);
    await listening.close();

    const proxyPort = await freePort();
    listening = listenOn({ port: proxyPort, loopback: true, addresses: new FakeSet([]), tls: new FakeTls(first), handlers: { https: handler } });
    await listening.ready;
    await expect(plain("127.0.0.1", proxyPort)).rejects.toThrow();
    expect((await secure("127.0.0.1", proxyPort)).status).toBe(200);
  });

  it("closes a connection that sends nothing", async () => {
    const port = await freePort();
    listening = listenOn({
      port, loopback: true, addresses: new FakeSet([]), tls: new FakeTls(first), handlers: { http: handler, https: handler }, idleMs: 100,
    });
    await listening.ready;
    const closedAfter = await new Promise<number>((resolve) => {
      const start = Date.now();
      const socket = connect(port, "127.0.0.1");
      socket.on("close", () => resolve(Date.now() - start));
      socket.on("error", () => {});
    });
    expect(closedAfter).toBeGreaterThanOrEqual(90);
    expect(closedAfter).toBeLessThan(2000);
  });

  it("serves a swapped certificate on the next handshake, with no restart", async () => {
    const tls = new FakeTls(first);
    const port = await freePort();
    listening = listenOn({ port, loopback: true, addresses: new FakeSet([]), tls, handlers: { http: handler, https: handler } });
    await listening.ready;
    const before = (await secure("127.0.0.1", port)).cert;
    tls.swap(second);
    const after = (await secure("127.0.0.1", port)).cert;
    expect(before).toBeTruthy();
    expect(after).not.toBe(before);
  });

  // docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, The certificate for the Tailscale name.
  describe("picking a certificate by the name a client asks for (SNI)", () => {
    const fingerprint = (pair: TlsPair) => new X509Certificate(pair.cert).fingerprint256;
    /** A raw handshake: with `servername`, the client sends SNI; without, as for an IP address, it sends none. */
    const handshake = (port: number, servername?: string) =>
      new Promise<{ cert: string; socket: TLSSocket }>((resolve, reject) => {
        const socket = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false, ...(servername ? { servername } : {}) }, () => {
          resolve({ cert: socket.getPeerCertificate().fingerprint256, socket });
        });
        socket.on("error", reject);
      });

    it("gives the name its own context, and the default pair to no SNI, another name, or a context that throws", async () => {
      const tls = new FakeTls(first);
      const tailscale = createSecureContext(second);
      const asked: string[] = [];
      tls.contextFor = (servername) => {
        asked.push(servername);
        if (servername === "boom.tail4a2b.ts.net") throw new Error("boom");
        return servername === "mac.tail4a2b.ts.net" ? tailscale : undefined;
      };
      const port = await freePort();
      listening = listenOn({ port, loopback: true, addresses: new FakeSet([]), tls, handlers: { http: handler, https: handler } });
      await listening.ready;
      const seen = async (servername?: string) => {
        const { cert, socket } = await handshake(port, servername);
        socket.destroy();
        return cert;
      };
      expect(await seen("mac.tail4a2b.ts.net")).toBe(fingerprint(second));
      expect(await seen()).toBe(fingerprint(first));
      expect(await seen("other.tail4a2b.ts.net")).toBe(fingerprint(first));
      expect(await seen("boom.tail4a2b.ts.net")).toBe(fingerprint(first));
      // A client with no SNI is never asked about.
      expect(asked).toEqual(["mac.tail4a2b.ts.net", "other.tail4a2b.ts.net", "boom.tail4a2b.ts.net"]);
      // And an HTTPS request by name goes through to the handler.
      const answered = await new Promise<{ body: string; cert: string }>((resolve, reject) => {
        const req = httpsRequest({ host: "127.0.0.1", port, servername: "mac.tail4a2b.ts.net", rejectUnauthorized: false, agent: false }, (res) => {
          const cert = (res.socket as TLSSocket).getPeerCertificate().fingerprint256;
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ body, cert }));
        });
        req.on("error", reject);
        req.end();
      });
      expect(answered.cert).toBe(fingerprint(second));
      expect(JSON.parse(answered.body)).toEqual({ encrypted: true, path: "/" });
    });

    it("keeps following the default pair's swaps for clients the name's context passes over, and an open connection keeps its own", async () => {
      const tls = new FakeTls(first);
      let tailscale: SecureContext | undefined = createSecureContext(second);
      tls.contextFor = (servername) => (servername === "mac.tail4a2b.ts.net" ? tailscale : undefined);
      const port = await freePort();
      listening = listenOn({ port, loopback: true, addresses: new FakeSet([]), tls, handlers: { http: handler, https: handler } });
      await listening.ready;

      const open = await handshake(port);
      expect(open.cert).toBe(fingerprint(first));
      tls.swap(third);
      const ip = await handshake(port);
      const byName = await handshake(port, "mac.tail4a2b.ts.net");
      expect(ip.cert).toBe(fingerprint(third));
      expect(byName.cert).toBe(fingerprint(second));
      expect(open.socket.getPeerCertificate().fingerprint256).toBe(fingerprint(first));

      // The name's context swapped: a new connection gets the new one, an open one keeps the old.
      tailscale = createSecureContext(first);
      const renewed = await handshake(port, "mac.tail4a2b.ts.net");
      expect(renewed.cert).toBe(fingerprint(first));
      expect(byName.socket.getPeerCertificate().fingerprint256).toBe(fingerprint(second));
      // No context for the name: it gets the default pair.
      tailscale = undefined;
      const none = await handshake(port, "mac.tail4a2b.ts.net");
      expect(none.cert).toBe(fingerprint(third));
      for (const c of [open, ip, byName, renewed, none]) c.socket.destroy();
    });
  });

  it("follows the set: listens on an added address and closes a dropped one", async () => {
    const set = new FakeSet(["127.0.0.1"]);
    const port = await freePort();
    listening = listenOn({ port, loopback: false, addresses: set, tls: new FakeTls(first), handlers: { http: handler, https: handler } });
    await listening.ready;
    expect(listening.listening()).toEqual(["127.0.0.1"]);
    await expect(plain("::1", port)).rejects.toThrow();
    set.set(["127.0.0.1", "::1"]);
    await listening.reconcile();
    expect((await secure("::1", port)).status).toBe(200);
    set.set(["::1"]);
    await listening.reconcile();
    expect(listening.listening()).toEqual(["::1"]);
    await expect(plain("127.0.0.1", port)).rejects.toThrow();
  });

  // The adversarial pass: sockets handed to the servers never start Node's own header and request time limits, so a
  // client that sends half a request's headers would hold its socket forever.
  it("ends a request whose headers never finish, over plain HTTP and over TLS", async () => {
    const port = await freePort();
    listening = listenOn({
      port, loopback: true, addresses: new FakeSet([]), tls: new FakeTls(first), handlers: { http: handler, https: handler },
      timeouts: { headersMs: 300, requestMs: 600, checkEveryMs: 100 },
    });
    await listening.ready;
    const stalled = (secure: boolean) =>
      new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => resolve("still open"), 3000);
        const send = (socket: import("node:net").Socket) => socket.write("GET / HTTP/1.1\r\nHost: x\r\n");
        const socket = secure
          ? (tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false }, () => send(socket)) as unknown as import("node:net").Socket)
          : connect(port, "127.0.0.1", () => send(socket));
        let text = "";
        socket.on("data", (c) => (text += c));
        socket.on("close", () => {
          clearTimeout(timer);
          resolve(text.split("\r\n")[0] || "closed");
        });
        socket.on("error", reject);
      });
    expect(await stalled(false)).toBe("HTTP/1.1 408 Request Timeout");
    expect(await stalled(true)).toBe("HTTP/1.1 408 Request Timeout");
  });

  it("caps the connections from the set's addresses, and leaves loopback's alone", async () => {
    const port = await freePort();
    listening = listenOn({
      port, loopback: false, addresses: new FakeSet(["127.0.0.1"]), tls: new FakeTls(first), handlers: { http: handler, https: handler },
      maxConnections: 2,
    });
    await listening.ready;
    const held = [connect(port, "127.0.0.1"), connect(port, "127.0.0.1")];
    await Promise.all(held.map((s) => new Promise((r) => s.once("connect", r))));
    await new Promise((r) => setTimeout(r, 50));
    const third = await new Promise<string>((resolve) => {
      const s = connect(port, "127.0.0.1");
      s.on("close", () => resolve("closed"));
      s.on("error", () => resolve("closed"));
      setTimeout(() => resolve("open"), 500);
    });
    expect(third).toBe("closed");
    for (const s of held) s.destroy();
  });

  it("reports an address it can't listen on, and the others keep working", async () => {
    const port = await freePort();
    const taken = createServer().listen(port, "127.0.0.1");
    await new Promise((r) => taken.once("listening", r));
    try {
      listening = listenOn({ port, loopback: true, addresses: new FakeSet([]), tls: new FakeTls(first), handlers: { http: handler, https: handler } });
      await listening.ready;
      expect(listening.problems()).toEqual([`Couldn't listen on 127.0.0.1:${port}: EADDRINUSE`]);
      expect(listening.failed("127.0.0.1")).toMatch(/EADDRINUSE/);
      expect(listening.listening()).toEqual(["::1"]);
      expect((await plain("::1", port)).status).toBe(200);
    } finally {
      taken.close();
    }
  });
});
