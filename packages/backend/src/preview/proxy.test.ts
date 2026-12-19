// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Try it apps from a device.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { request as httpsRequest } from "node:https";
import { createServer as createNet, connect, Server as NetServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppProcess } from "@hive/shared";
import { X509Certificate } from "node:crypto";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import type { ListenTls } from "../net/listener";
import { Certificates, type TlsPair } from "../tls";
import { DeviceTls } from "../tls/deviceTls";
import { TailscaleCert } from "../tls/tailscaleCert";
import type { AppRunner } from "./apps";
import { heldOnAllAddresses } from "./ports";
import { withDeviceProxies } from "./proxy";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createNet().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

/** A port whose + 1000 is free too. */
async function pair(): Promise<number> {
  for (;;) {
    const port = await freePort();
    if (port > 60000) continue;
    const other = await new Promise<boolean>((resolve) => {
      const s = createNet().once("error", () => resolve(false)).listen(port + 1000, "127.0.0.1", () => s.close(() => resolve(true)));
    });
    if (other) return port;
  }
}

class FakeSet {
  constructor(public addresses: string[]) {}
  snapshot() {
    return { addresses: this.addresses };
  }
  subscribe() {
    return () => {};
  }
}

/** An inner runner the test steers. */
function innerRunner() {
  const procs = new Map<string, AppProcess[]>();
  const onChange = new Map<string, (kind: "state" | "output") => void>();
  const runner: AppRunner = {
    start(cardId, entries, _w, change) {
      onChange.set(cardId, change);
      procs.set(cardId, entries.map((e) => ({
        what: e.what, port: e.port, url: e.url, state: "running", reason: null, output: [], devicePort: null, deviceReason: null,
      })));
      change("state");
    },
    livePorts: () => [],
    settled: async () => {},
    async stop(cardId) {
      for (const p of procs.get(cardId) ?? []) p.state = "stopped";
    },
    async clear(cardId) {
      procs.delete(cardId);
    },
    status: (cardId) => (procs.get(cardId) ?? []).map((p) => ({ ...p })),
    killAll() {},
  };
  return {
    runner,
    exit(cardId: string) {
      for (const p of procs.get(cardId) ?? []) p.state = "stopped";
      onChange.get(cardId)?.("state");
    },
  };
}

interface Got {
  status: number;
  headers: IncomingMessage["headers"];
  body: string;
}

describe("withDeviceProxies", { timeout: 30_000 }, () => {
  let dir: string;
  let tls: TlsPair;
  /** Two pairs for the Tailscale name, standing in for Let's Encrypt's. */
  let issued: TlsPair;
  let renewed: TlsPair;
  let port: number;
  let upstream: Server;
  let seen: IncomingMessage["headers"];
  let upstreamHeaders: Record<string, string | string[]>;
  /** What the app's upgrade answer carries besides its status line. */
  let upgradeHeaders: string;
  let proxied: AppRunner;
  const extra: { close(): unknown }[] = [];
  const sockets = new Set<Socket>();

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "hive-proxy-"));
    const certificates = new Certificates({ dir });
    await certificates.ensure(["mac.tail4a2b.ts.net"]);
    tls = certificates.tlsOptions()!;
    const a = new Certificates({ dir: join(dir, "a") });
    await a.ensure(["mac.tail4a2b.ts.net"]);
    issued = a.tlsOptions()!;
    const b = new Certificates({ dir: join(dir, "b") });
    await b.ensure(["mac.tail4a2b.ts.net"]);
    renewed = b.tlsOptions()!;
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  beforeEach(async () => {
    port = await pair();
    seen = {};
    upstreamHeaders = {};
    upgradeHeaders = "";
    upstream = createServer((req, res) => {
      seen = req.headers;
      res.writeHead(200, upstreamHeaders);
      req.pipe(res);
    });
    upstream.on("connection", (s) => {
      sockets.add(s);
      s.on("close", () => sockets.delete(s));
    });
    upstream.on("upgrade", (req, socket) => {
      seen = req.headers;
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${upgradeHeaders}\r\n`);
      socket.on("data", (d) => socket.write(d));
      socket.on("error", () => {});
    });
    await new Promise<void>((r) => upstream.listen(port, "127.0.0.1", r));
  });
  afterEach(async () => {
    await proxied?.clear("c1");
    for (const e of extra.splice(0)) await e.close();
    for (const s of sockets) s.destroy();
    await new Promise((r) => upstream.close(r));
  });

  /**
   * The proxy over a steered runner. `heldOnAllAddresses` says no by default, so no test waits on a real lsof under
   * load; the one that checks a wildcard listener passes the real one.
   */
  function build(options: {
    onChange?: () => void; heldOnAllAddresses?: (port: number) => Promise<boolean>; certificates?: ListenTls;
    machine?: () => string;
  } = {}) {
    const inner = innerRunner();
    const changes: string[] = [];
    proxied = withDeviceProxies(inner.runner, {
      addresses: new FakeSet(["127.0.0.1"]),
      certificates: options.certificates ?? { tlsOptions: () => tls, subscribe: () => () => {} },
      heldOnAllAddresses: options.heldOnAllAddresses ?? (async () => false),
      ...(options.machine ? { machine: options.machine } : {}),
    });
    proxied.start("c1", [{ what: "web", command: "x", dir: ".", port, url: null }], "/tmp", () => {
      changes.push("state");
      options.onChange?.();
    });
    return { inner, changes };
  }

  /** Waits until `done` holds, checking every 20 ms, for up to 15 s: never a fixed sleep. */
  const until = async (done: () => boolean) => {
    for (let waited = 0; !done() && waited < 15_000; waited += 20) await new Promise((r) => setTimeout(r, 20));
  };

  const ask = (path: string, headers: Record<string, string>, method = "GET", body?: string) =>
    new Promise<Got>((resolve, reject) => {
      const req = httpsRequest({ host: "127.0.0.1", port: port + 1000, path, method, headers, rejectUnauthorized: false, agent: false }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: text }));
      });
      req.on("error", reject);
      req.end(body);
    });

  const websocket = (cookie: string | null, keep?: (socket: Socket, headers: IncomingMessage["headers"]) => void) =>
    new Promise<{ status: number; echo?: string }>((resolve, reject) => {
      const headers: Record<string, string> = { Connection: "Upgrade", Upgrade: "websocket" };
      if (cookie) headers.Cookie = cookie;
      const req = httpsRequest({ host: "127.0.0.1", port: port + 1000, path: "/ws", headers, rejectUnauthorized: false, agent: false });
      req.on("upgrade", (res, socket) => {
        if (keep) {
          keep(socket as Socket, res.headers);
          resolve({ status: res.statusCode! });
          return;
        }
        socket.on("data", (d) => {
          resolve({ status: res.statusCode!, echo: d.toString() });
          socket.destroy();
        });
        socket.write("ping");
      });
      req.on("response", (res) => {
        res.resume();
        resolve({ status: res.statusCode! });
      });
      req.on("error", reject);
      req.end();
    });

  const refused = () =>
    new Promise<boolean>((resolve) => {
      const s = connect(port + 1000, "127.0.0.1");
      s.once("connect", () => {
        s.destroy();
        resolve(false);
      });
      s.once("error", () => resolve(true));
    });

  /** Waits until the device port accepts connections. */
  const up = async () => {
    for (let i = 0; i < 100 && (await refused()); i++) await new Promise((r) => setTimeout(r, 20));
  };

  it("lets any device in, with no cookie: there's no pairing", async () => {
    build();
    await up();
    const got = await ask("/", {}, "POST", "hello");
    expect(got.status).toBe(200);
    expect(got.body).toBe("hello");
    expect(await websocket(null)).toEqual({ status: 101, echo: "ping" });
  });

  it("forwards a request with the Mac's host, origin and referer, and the app's own cookies both ways", async () => {
    build();
    await up();
    upstreamHeaders = {
      Location: `http://localhost:${port}/next?a=1`,
      "Set-Cookie": ["session=abc; Path=/", "theme=dark"],
    };
    const got = await ask("/page?x=1", {
      Cookie: "a=1; b=2",
      Origin: `https://127.0.0.1:${port + 1000}`,
      Referer: `https://127.0.0.1:${port + 1000}/from?q=2`,
    }, "POST", "hello");
    expect(got.status).toBe(200);
    expect(got.body).toBe("hello");
    expect(seen.host).toBe(`localhost:${port}`);
    expect(seen.origin).toBe(`http://localhost:${port}`);
    expect(seen.referer).toBe(`http://localhost:${port}/from?q=2`);
    expect(seen.cookie).toBe("a=1; b=2");
    expect(got.headers.location).toBe(`https://127.0.0.1:${port + 1000}/next?a=1`);
    expect(got.headers["set-cookie"]).toEqual(["session=abc; Path=/", "theme=dark"]);
  });

  it("passes a foreign Location as it is", async () => {
    build();
    await up();
    upstreamHeaders = { Location: "http://example.com/x" };
    const got = await ask("/", {});
    expect(got.headers.location).toBe("http://example.com/x");
  });

  it("answers 502 when the app isn't reachable", async () => {
    build();
    await up();
    await new Promise((r) => upstream.close(r));
    for (const s of sockets) s.destroy();
    const got = await ask("/", {});
    expect(got.status).toBe(502);
    upstream = createServer();
    await new Promise<void>((r) => upstream.listen(port, "127.0.0.1", r));
  });

  it("carries a WebSocket both ways", async () => {
    build();
    await up();
    expect(await websocket(null)).toEqual({ status: 101, echo: "ping" });
  });

  // The adversarial pass (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Try it apps from a device).
  describe("against a hostile page or app", () => {
    it("rewrites Origin and Referer only from the device's own host, not another one on the same port", async () => {
      build();
      await up();
      await ask("/", {
        Origin: `https://evil.tail1234.ts.net:${port + 1000}`,
        Referer: `https://evil.tail1234.ts.net:${port + 1000}/x`,
      }, "POST", "x");
      expect(seen.origin).toBe(`https://evil.tail1234.ts.net:${port + 1000}`);
      expect(seen.referer).toBe(`https://evil.tail1234.ts.net:${port + 1000}/x`);
    });

    it("marks every request and upgrade it forwards, so the hive never takes one for the Mac's own page", async () => {
      build();
      await up();
      await ask("/", { "X-Hive-Device-Proxy": "0" });
      expect(seen["x-hive-device-proxy"]).toBe("1");
      await websocket(null);
      expect(seen["x-hive-device-proxy"]).toBe("1");
    });

    it("keeps running on a status line the device's browser couldn't be sent: the reason dropped, a bad status a 502", async () => {
      await new Promise((r) => upstream.close(r));
      for (const s of sockets) s.destroy();
      for (const [line, status] of [["HTTP/1.1 200 O\x01K", 200], ["HTTP/1.1 099 X", 502]] as const) {
        const raw = createNet((socket) => {
          socket.on("data", () => socket.end(`${line}\r\nContent-Length: 2\r\n\r\nok`));
          socket.on("error", () => {});
        });
        await new Promise<void>((r) => raw.listen(port, "127.0.0.1", r));
        build();
        await up();
        const got = await ask("/", {});
        expect([line, got.status]).toEqual([line, status]);
        await proxied.clear("c1");
        await new Promise((r) => raw.close(r));
      }
      upstream = createServer();
      await new Promise<void>((r) => upstream.listen(port, "127.0.0.1", r));
    });

    it("never lets the app clear the hive's own page's storage, on a request or an upgrade", async () => {
      build();
      await up();
      upstreamHeaders = { "Clear-Site-Data": '"cookies", "storage"', "Set-Cookie": ["session=abc; Path=/"] };
      const got = await ask("/", {});
      expect(got.headers["clear-site-data"]).toBeUndefined();
      expect(got.headers["set-cookie"]).toEqual(["session=abc; Path=/"]);
      upgradeHeaders = 'Clear-Site-Data: "cookies"\r\nSet-Cookie: theme=dark\r\n';
      let answered: IncomingMessage["headers"] = {};
      let socket: Socket | null = null;
      await websocket(null, (s, headers) => {
        socket = s;
        answered = headers;
      });
      expect(answered["set-cookie"]).toEqual(["theme=dark"]);
      expect(answered["clear-site-data"]).toBeUndefined();
      (socket as Socket | null)?.destroy();
    });

    // The person's Try it feedback: the hive binds localhost and Tailscale's addresses, nothing else, not even for a
    // moment while it checks whether another program holds the port.
    it("binds nothing but loopback and the set's addresses, even while it checks the port", async () => {
      const hosts: unknown[] = [];
      const listen = NetServer.prototype.listen;
      const spy = vi.spyOn(NetServer.prototype, "listen").mockImplementation(function (this: NetServer, ...args: any[]) {
        const first = args[0];
        hosts.push(typeof first === "object" && first !== null ? first.host : typeof args[1] === "string" ? args[1] : undefined);
        return (listen as any).apply(this, args);
      });
      try {
        build();
        await up();
      } finally {
        spy.mockRestore();
      }
      expect(hosts.length).toBeGreaterThan(0);
      expect(hosts.filter((h) => h !== "127.0.0.1" && h !== "::1")).toEqual([]);
    });

    it("reports a port another program holds on all addresses as taken", async () => {
      const taken = createNet();
      await new Promise<void>((r) => taken.listen(port + 1000, "0.0.0.0", r));
      extra.push({ close: () => new Promise((r) => taken.close(r)) });
      // The real lsof, which finds the wildcard listener without binding anything.
      build({ heldOnAllAddresses });
      await until(() => proxied.status("c1")[0]?.deviceReason != null);
      expect(proxied.status("c1")[0]).toMatchObject({
        devicePort: null,
        deviceReason: `Can't open from other devices: port ${port + 1000} is taken on the Mac.`,
      });
    });
  });

  // docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md: the Try it proxy picks the certificate by SNI,
  // as the hive's own port does.
  it("gives the Tailscale name Tailscale's certificate and an IP the hive's own, and follows a renewal", async () => {
    const state = { next: issued };
    const tailscale = new TailscaleCert({ run: async () => ({ stdout: state.next.cert.toString() + state.next.key.toString(), stderr: "" }) });
    await tailscale.ensure({ tailscaleName: "mac.tail4a2b.ts.net", certDomains: ["mac.tail4a2b.ts.net"] });
    build({ certificates: new DeviceTls({ own: { tlsOptions: () => tls, subscribe: () => () => {} }, tailscale }) });
    await up();
    const fingerprint = (pair: TlsPair) => new X509Certificate(pair.cert).fingerprint256;
    const handshake = (servername?: string) =>
      new Promise<{ cert: string; socket: TLSSocket }>((resolve, reject) => {
        const socket = tlsConnect({ host: "127.0.0.1", port: port + 1000, rejectUnauthorized: false, ...(servername ? { servername } : {}) }, () =>
          resolve({ cert: socket.getPeerCertificate().fingerprint256, socket }));
        socket.on("error", reject);
      });
    const byName = await handshake("mac.tail4a2b.ts.net");
    const ip = await handshake();
    expect(byName.cert).toBe(fingerprint(issued));
    expect(ip.cert).toBe(fingerprint(tls));

    // A request by name still reaches the app.
    const got = await new Promise<{ status: number; cert: string }>((resolve, reject) => {
      const req = httpsRequest({
        host: "127.0.0.1", port: port + 1000, path: "/", servername: "mac.tail4a2b.ts.net", rejectUnauthorized: false, agent: false,
        headers: { host: `mac.tail4a2b.ts.net:${port + 1000}` },
      }, (res) => {
        res.resume();
        res.on("end", () => resolve({ status: res.statusCode!, cert: (res.socket as TLSSocket).getPeerCertificate().fingerprint256 }));
      });
      req.on("error", reject);
      req.end();
    });
    expect(got).toEqual({ status: 200, cert: fingerprint(issued) });

    state.next = renewed;
    await tailscale.ensure({ tailscaleName: "mac.tail4a2b.ts.net", certDomains: ["mac.tail4a2b.ts.net"] });
    const after = await handshake("mac.tail4a2b.ts.net");
    expect(after.cert).toBe(fingerprint(renewed));
    expect(byName.socket.getPeerCertificate().fingerprint256).toBe(fingerprint(issued));
    for (const c of [byName, ip, after]) c.socket.destroy();
  });

  // docs/specs/2026-12-19-run-a-backend-on-linux.md: a Linux backend names its own machine by its label.
  it("names the backend's machine in a taken port's reason", async () => {
    const taken = createNet();
    await new Promise<void>((r) => taken.listen(port + 1000, "127.0.0.1", r));
    extra.push({ close: () => new Promise((r) => taken.close(r)) });
    build({ machine: () => "pc" });
    await until(() => proxied.status("c1")[0]?.deviceReason != null);
    expect(proxied.status("c1")[0]).toMatchObject({
      devicePort: null,
      deviceReason: `Can't open from other devices: port ${port + 1000} is taken on pc.`,
    });
  });

  it("reports devicePort while the process runs", async () => {
    build();
    await up();
    expect(proxied.status("c1")[0]).toMatchObject({ devicePort: port + 1000, deviceReason: null });
  });

  it("reports a taken port, and tells the card", async () => {
    const taken = createNet();
    await new Promise<void>((r) => taken.listen(port + 1000, "127.0.0.1", r));
    extra.push({ close: () => new Promise((r) => taken.close(r)) });
    let changed = 0;
    build({ onChange: () => changed++ });
    const before = changed;
    await until(() => changed > before);
    expect(changed).toBeGreaterThan(before);
    expect(proxied.status("c1")[0]).toMatchObject({
      devicePort: null,
      deviceReason: `Can't open from other devices: port ${port + 1000} is taken on the Mac.`,
    });
  });

  it("closes the listener when the process stops, and when the card is stopped or cleared", async () => {
    const { inner } = build();
    await up();
    await up();
    expect(await refused()).toBe(false);
    inner.exit("c1");
    await new Promise((r) => setTimeout(r, 100));
    expect(await refused()).toBe(true);
    expect(proxied.status("c1")[0]?.devicePort).toBeNull();

    build();
    await up();
    expect(await refused()).toBe(false);
    await proxied.stop("c1");
    await new Promise((r) => setTimeout(r, 100));
    expect(await refused()).toBe(true);

    build();
    await up();
    expect(await refused()).toBe(false);
    await proxied.clear("c1");
    await new Promise((r) => setTimeout(r, 100));
    expect(await refused()).toBe(true);
  });

  it("closes every listener on killAll", async () => {
    build();
    await up();
    await new Promise((r) => setTimeout(r, 100));
    proxied.killAll();
    await new Promise((r) => setTimeout(r, 100));
    expect(await refused()).toBe(true);
  });
});

