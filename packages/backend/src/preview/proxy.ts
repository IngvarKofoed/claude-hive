// A card's app for a phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Try it apps from a
// device). The app listens on localhost only, which a phone can't reach. For each process of the card in Try it with a
// port P, the hive opens an HTTPS listener at P + 1000 on Tailscale's addresses, as its own port does, and forwards
// every request and WebSocket upgrade to localhost:P. Any device that reaches it over Tailscale gets in. The app is
// shown the host, origin and referer it sees on the Mac.
import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import type { AppProcess } from "@hive/shared";
import { listenOn, type ListenAddresses, type ListenTls, type Listening } from "../net/listener";
import { DEVICE_PROXY_HEADER } from "../security";
import type { AppRunner } from "./apps";
import { heldOnAllAddresses } from "./ports";

/** The device's port for an app on `port`. */
export const DEVICE_PORT_OFFSET = 1000;

/** Loopback addresses in the order tried: Vite listens on `[::1]` alone here (docs/changelog/2026-11-28-loopback-app-links.md). */
const LOCAL_ADDRESSES = ["::1", "127.0.0.1"];

export interface DeviceProxyOptions {
  addresses: ListenAddresses;
  /**
   * The same certificate choice as the hive's own port: in the hive a `DeviceTls`, so the Tailscale name gets
   * Tailscale's certificate and an IP the hive's own (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md).
   */
  certificates: ListenTls;
  /** Whether another program holds a port on all addresses; lsof's answer when left out. It binds nothing. */
  heldOnAllAddresses?: (port: number) => Promise<boolean>;
  listen?: typeof listenOn;
  log?: (message: string) => void;
  /** The backend's own machine as a sentence's end names it ("the Mac", or its label on Linux): "the Mac" when left out. */
  machine?: () => string;
}

/** The host name the device used, without its port; "localhost" when the header is missing or unreadable. */
function deviceHostname(header: string | undefined): string {
  try {
    return new URL(`https://${header ?? ""}`).hostname || "localhost";
  } catch {
    return "localhost";
  }
}

/** Opens a connection to localhost:port, `::1` first, then `127.0.0.1`. */
function connectLocal(port: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const attempt = (index: number) => {
      const address = LOCAL_ADDRESSES[index];
      if (address === undefined) return reject(new Error("unreachable"));
      const socket = connect({ port, host: address });
      const failed = () => {
        socket.destroy();
        attempt(index + 1);
      };
      socket.once("error", failed);
      socket.once("connect", () => {
        socket.off("error", failed);
        resolve(socket);
      });
    };
    attempt(0);
  });
}

/**
 * The request's headers as the app should see them, as the Mac would send them, marked as come through this proxy. An
 * Origin or Referer is rewritten only when it's the device's own page at this very host and port: a page on another host
 * of the same site (another node of the tailnet) keeps its own, so the app's CSRF checks still refuse it.
 */
function appHeaders(headers: IncomingHttpHeaders, port: number): IncomingHttpHeaders {
  const devicePort = String(port + DEVICE_PORT_OFFSET);
  const ownHost = typeof headers.host === "string" ? headers.host.toLowerCase() : null;
  const out: IncomingHttpHeaders = { ...headers, host: `localhost:${port}`, [DEVICE_PROXY_HEADER]: "1" };
  const onDevicePort = (value: string) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.port === devicePort && ownHost !== null && url.host.toLowerCase() === ownHost
        ? url
        : null;
    } catch {
      return null;
    }
  };
  const origin = typeof headers.origin === "string" ? onDevicePort(headers.origin) : null;
  if (origin) out.origin = `http://localhost:${port}`;
  const referer = typeof headers.referer === "string" ? onDevicePort(headers.referer) : null;
  if (referer) out.referer = `http://localhost:${port}${referer.pathname}${referer.search}${referer.hash}`;
  return out;
}

/** A Location at localhost:P, back at the device's host and P + 1000; anything else as it is. */
function deviceLocation(location: string, port: number, hostname: string): string {
  try {
    const url = new URL(location);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.port === String(port);
    if (local && (url.protocol === "http:" || url.protocol === "https:")) {
      return `https://${hostname}:${port + DEVICE_PORT_OFFSET}${url.pathname}${url.search}${url.hash}`;
    }
  } catch {
    // a relative or unreadable Location passes as it is
  }
  return location;
}

/**
 * The app's response headers as the device should get them. No Clear-Site-Data: storage isn't kept apart by port, so it
 * would clear the hive's own page on the phone too.
 */
function deviceHeaders(headers: IncomingHttpHeaders, port: number, hostname: string): IncomingHttpHeaders {
  const out: IncomingHttpHeaders = { ...headers };
  delete out["clear-site-data"];
  if (typeof out.location === "string") out.location = deviceLocation(out.location, port, hostname);
  return out;
}

/** An upgrade answer's head (its status line and headers, without the blank line), filtered as `deviceHeaders` does. */
function deviceHead(head: string, port: number, hostname: string): string {
  const [statusLine = "", ...lines] = head.split("\r\n");
  const kept: string[] = [statusLine];
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (name === "clear-site-data") continue;
    kept.push(name === "location" ? `${line.slice(0, colon)}: ${deviceLocation(value, port, hostname)}` : line);
  }
  return kept.join("\r\n");
}

/** The most of an upgrade answer's head read before giving up on it. */
const MAX_HEAD = 64 * 1024;

interface Entry {
  port: number;
  listening: Listening;
}

/**
 * Wraps a runner so each process of a card that starts or runs on a port gets an HTTPS listener for phones at that
 * port + 1000. The listeners follow the runner's own state, and `status()` says where each one is.
 */
export function withDeviceProxies(runner: AppRunner, options: DeviceProxyOptions): AppRunner {
  const listen = options.listen ?? listenOn;
  const log = options.log ?? (() => {});
  const machine = options.machine ?? (() => "the Mac");
  const cards = new Map<string, Map<number, Entry>>();
  const changes = new Map<string, (kind: "state" | "output") => void>();

  const closeEntry = (entry: Entry) => void entry.listening.close().catch(() => {});

  function forward(req: IncomingMessage, res: ServerResponse, port: number) {
    const hostname = deviceHostname(req.headers.host);
    let upstream: ReturnType<typeof httpRequest> | null = null;
    let gone = false;
    res.once("close", () => {
      gone = true;
      if (!res.writableFinished) upstream?.destroy();
    });
    const bad = () => {
      if (res.headersSent) return void res.destroy();
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("The app didn't answer.");
    };
    connectLocal(port).then((probe) => {
      // The probe only finds which address answers; the request opens its own connection there.
      const host = probe.remoteAddress ?? "127.0.0.1";
      probe.destroy();
      if (gone) return;
      const out = httpRequest({
        method: req.method, host, port, path: req.url, headers: appHeaders(req.headers, port) as Record<string, string>,
        agent: false,
      }, (answer) => {
        // A status the device's browser can't be sent, or a header Node won't write, is the app not answering: never a
        // throw here, which nothing would catch. The app's reason phrase isn't passed on.
        const status = answer.statusCode ?? 502;
        try {
          if (status < 100 || status > 599) throw new Error(`status ${status}`);
          res.writeHead(status, deviceHeaders(answer.headers, port, hostname) as Record<string, string>);
        } catch {
          answer.destroy();
          return bad();
        }
        answer.pipe(res);
        answer.on("error", () => res.destroy());
      });
      upstream = out;
      out.on("error", bad);
      req.on("error", () => out.destroy());
      req.pipe(out);
    }, bad);
  }

  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer, port: number) {
    socket.on("error", () => socket.destroy());
    connectLocal(port).then((target) => {
      const close = () => {
        target.destroy();
        socket.destroy();
      };
      target.on("error", close);
      socket.on("close", close);
      target.on("close", close);
      if (socket.destroyed) return close();
      const headers = appHeaders(req.headers, port);
      let text = `${req.method} ${req.url} HTTP/1.1\r\n`;
      for (const [name, value] of Object.entries(headers)) {
        for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) text += `${name}: ${v}\r\n`;
      }
      target.write(`${text}\r\n`);
      if (head.length) target.write(head);
      socket.pipe(target);
      // The app's answer is filtered as a response is, before the two sides are joined.
      const hostname = deviceHostname(req.headers.host);
      let buffered = Buffer.alloc(0);
      const onData = (chunk: Buffer) => {
        buffered = Buffer.concat([buffered, chunk]);
        const end = buffered.indexOf("\r\n\r\n");
        if (end < 0) {
          if (buffered.length > MAX_HEAD) close();
          return;
        }
        target.off("data", onData);
        socket.write(`${deviceHead(buffered.subarray(0, end).toString("latin1"), port, hostname)}\r\n\r\n`);
        const rest = buffered.subarray(end + 4);
        if (rest.length) socket.write(rest);
        target.pipe(socket);
      };
      target.on("data", onData);
    }, () => socket.destroy());
  }

  function open(cardId: string, port: number): Entry {
    const listening = listen({
      port: port + DEVICE_PORT_OFFSET,
      loopback: false,
      addresses: options.addresses,
      tls: options.certificates,
      handlers: { https: (req, res) => forward(req, res, port), upgrade: (req, socket, head) => upgrade(req, socket, head, port) },
      heldOnAllAddresses: options.heldOnAllAddresses ?? heldOnAllAddresses,
      log,
    });
    const entry: Entry = { port, listening };
    void listening.ready.then(() => {
      if (cards.get(cardId)?.get(port) !== entry) return;
      if (options.addresses.snapshot().addresses.some((a) => listening.failed(a))) changes.get(cardId)?.("state");
    });
    return entry;
  }

  /** Makes the card's listeners match the processes that are starting or running. */
  function sync(cardId: string) {
    const wanted = new Set(
      runner.status(cardId).filter((p) => p.state !== "stopped" && p.port !== null).map((p) => p.port!),
    );
    const have = cards.get(cardId) ?? new Map<number, Entry>();
    for (const [port, entry] of have) {
      if (wanted.has(port)) continue;
      have.delete(port);
      closeEntry(entry);
    }
    for (const port of wanted) if (!have.has(port)) have.set(port, open(cardId, port));
    if (have.size) cards.set(cardId, have);
    else cards.delete(cardId);
  }

  function closeCard(cardId: string) {
    for (const entry of cards.get(cardId)?.values() ?? []) closeEntry(entry);
    cards.delete(cardId);
  }

  return {
    start(cardId, entries, worktree, onChange) {
      changes.set(cardId, onChange);
      runner.start(cardId, entries, worktree, (kind) => {
        if (kind === "state") sync(cardId);
        onChange(kind);
      });
    },
    livePorts: (cardId) => runner.livePorts(cardId),
    settled: (cardId) => runner.settled(cardId),
    async stop(cardId) {
      await runner.stop(cardId);
      sync(cardId);
    },
    async clear(cardId) {
      await runner.clear(cardId);
      closeCard(cardId);
      changes.delete(cardId);
    },
    status(cardId): AppProcess[] {
      return runner.status(cardId).map((p) => {
        const entry = p.port === null || p.state === "stopped" ? null : cards.get(cardId)?.get(p.port);
        if (!entry) return p;
        const failed = options.addresses.snapshot().addresses.some((a) => entry.listening.failed(a));
        const devicePort = entry.port + DEVICE_PORT_OFFSET;
        return failed
          ? { ...p, devicePort: null, deviceReason: `Can't open from other devices: port ${devicePort} is taken on ${machine()}.` }
          : { ...p, devicePort, deviceReason: null };
      });
    },
    killAll() {
      for (const cardId of [...cards.keys()]) closeCard(cardId);
      runner.killAll();
    },
  };
}
