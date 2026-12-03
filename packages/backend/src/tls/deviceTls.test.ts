// docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, The certificate for the Tailscale name: one
// certificate choice for every device listener, by SNI, over real sockets.
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { listenOn, type Listening } from "../net/listener";
import { DeviceTls } from "./deviceTls";
import { Certificates, type TlsPair } from ".";
import { TailscaleCert, type CertSnapshot } from "./tailscaleCert";

const NAME = "mac.tail4a2b.ts.net";
const IP = "100.96.100.101";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

const noAddresses = { snapshot: () => ({ addresses: [] }), subscribe: () => () => {} };
const handler = (_req: IncomingMessage, res: ServerResponse) => res.end("ok");
const fingerprint = (pair: TlsPair) => new X509Certificate(pair.cert).fingerprint256;

describe("DeviceTls", { timeout: 30_000 }, () => {
  let dir: string;
  let own: Certificates;
  /** Two pairs for the name, standing in for Let's Encrypt's, from a root of their own. */
  let issued: TlsPair;
  let renewed: TlsPair;
  let issuedRoot: Buffer;
  let listening: Listening | null = null;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "hive-device-tls-"));
    own = new Certificates({ dir: join(dir, "own") });
    await own.ensure([NAME, IP]);
    const a = new Certificates({ dir: join(dir, "a") });
    await a.ensure([NAME]);
    issued = a.tlsOptions()!;
    issuedRoot = readFileSync(join(dir, "a", "ca.crt"));
    const b = new Certificates({ dir: join(dir, "b") });
    await b.ensure([NAME]);
    renewed = b.tlsOptions()!;
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  afterEach(async () => {
    await listening?.close();
    listening = null;
  });

  /** A TailscaleCert whose CLI hands back `next`'s pair, as tailscale cert prints it. */
  function tailscaleCert() {
    const state = { next: issued as TlsPair };
    const cert = new TailscaleCert({
      run: async () => ({ stdout: state.next.cert.toString() + state.next.key.toString(), stderr: "" }),
    });
    return { cert, state };
  }
  const on: CertSnapshot = { tailscaleName: NAME, certDomains: [NAME] };
  const off: CertSnapshot = { tailscaleName: NAME, certDomains: [] };

  const handshake = (port: number, servername?: string, ca?: Buffer) =>
    new Promise<{ cert: string; socket: TLSSocket }>((resolve, reject) => {
      const socket = tlsConnect({
        host: "127.0.0.1", port, ...(ca ? { ca } : { rejectUnauthorized: false }), ...(servername ? { servername } : {}),
      }, () => resolve({ cert: socket.getPeerCertificate().fingerprint256, socket }));
      socket.on("error", reject);
    });

  async function serve(tls: DeviceTls) {
    const port = await freePort();
    listening = listenOn({ port, loopback: true, addresses: noAddresses, tls, handlers: { https: handler } });
    await listening.ready;
    return port;
  }

  it("gives the Tailscale name Tailscale's certificate, which verifies against its own chain, and an IP the hive's own", async () => {
    const { cert } = tailscaleCert();
    await cert.ensure(on);
    const port = await serve(new DeviceTls({ own, tailscale: cert }));

    const byName = await handshake(port, NAME, issuedRoot);
    expect(byName.cert).toBe(fingerprint(issued));
    expect(byName.socket.authorized).toBe(true);
    // Any case, and a trailing dot, are the same name.
    const upper = await handshake(port, NAME.toUpperCase());
    expect(upper.cert).toBe(fingerprint(issued));
    const ip = await handshake(port);
    expect(ip.cert).toBe(fingerprint(own.tlsOptions()!));
    const other = await handshake(port, "other.tail4a2b.ts.net");
    expect(other.cert).toBe(fingerprint(own.tlsOptions()!));
    for (const c of [byName, upper, ip, other]) c.socket.destroy();
  });

  it("gives the name the hive's own certificate while there's no Tailscale pair", async () => {
    const { cert } = tailscaleCert();
    await cert.ensure(off);
    const port = await serve(new DeviceTls({ own, tailscale: cert }));
    const byName = await handshake(port, NAME);
    expect(byName.cert).toBe(fingerprint(own.tlsOptions()!));
    byName.socket.destroy();

    // Turned on: the next handshake has it, with no restart.
    await cert.ensure(on);
    const after = await handshake(port, NAME);
    expect(after.cert).toBe(fingerprint(issued));
    // Turned off again: back to the hive's own.
    await cert.ensure(off);
    const again = await handshake(port, NAME);
    expect(again.cert).toBe(fingerprint(own.tlsOptions()!));
    for (const c of [after, again]) c.socket.destroy();
  });

  it("serves a renewed Tailscale pair on the next handshake, while an open connection keeps the old one", async () => {
    const { cert, state } = tailscaleCert();
    await cert.ensure(on);
    const port = await serve(new DeviceTls({ own, tailscale: cert }));
    const before = await handshake(port, NAME);
    expect(before.cert).toBe(fingerprint(issued));
    state.next = renewed;
    await cert.ensure(on);
    const after = await handshake(port, NAME);
    expect(after.cert).toBe(fingerprint(renewed));
    expect(before.socket.getPeerCertificate().fingerprint256).toBe(fingerprint(issued));
    // The open connection still works.
    const echoed = await new Promise<string>((resolve) => {
      before.socket.once("data", (d) => resolve(String(d).split("\r\n")[0]!));
      before.socket.write(`GET / HTTP/1.1\r\nHost: ${NAME}\r\nConnection: close\r\n\r\n`);
    });
    expect(echoed).toBe("HTTP/1.1 200 OK");
    for (const c of [before, after]) c.socket.destroy();
  });

  it("passes on the hive's own swaps and never Tailscale's, and builds the name's context once per swap", async () => {
    const { cert, state } = tailscaleCert();
    const ownSwaps = new Set<(pair: TlsPair) => void>();
    let ownPair = own.tlsOptions()!;
    const fakeOwn = {
      tlsOptions: () => ownPair,
      subscribe: (l: (pair: TlsPair) => void) => {
        ownSwaps.add(l);
        return () => ownSwaps.delete(l);
      },
    };
    const device = new DeviceTls({ own: fakeOwn, tailscale: cert });
    const told: TlsPair[] = [];
    const unsubscribe = device.subscribe((pair) => told.push(pair));

    expect(device.contextFor(NAME)).toBeUndefined();
    await cert.ensure(on);
    const context = device.contextFor(NAME);
    expect(context).toBeDefined();
    expect(device.contextFor(`${NAME}.`)).toBe(context);
    expect(device.contextFor(NAME.toUpperCase())).toBe(context);
    expect(device.contextFor(IP)).toBeUndefined();
    state.next = renewed;
    await cert.ensure(on);
    const next = device.contextFor(NAME);
    expect(next).toBeDefined();
    expect(next).not.toBe(context);
    expect(told).toEqual([]);

    ownPair = issued;
    for (const l of ownSwaps) l(ownPair);
    expect(told).toEqual([issued]);
    expect(device.tlsOptions()).toBe(issued);
    unsubscribe();
    expect(ownSwaps.size).toBe(0);
  });
});
