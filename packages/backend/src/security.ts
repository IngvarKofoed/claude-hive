// Who's asking: the guard in front of every request (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md,
// Who's asking). The API starts full-access sessions on paths and prompts the caller picks, so a hole here is remote
// command execution on the Mac.
//
// 1. The Mac's own page is a loopback socket with a localhost Host on one of the page's ports, and never a request the
//    Try it proxy forwarded. Its Origin rules are as they were: a foreign Origin is refused, and `Origin: null` only
//    reaches a mockup file. Binding to loopback doesn't stop DNS rebinding, which is why the Host must name the hive.
// 2. Anything else is another device, which reaches the hive over Tailscale: the hive listens nowhere else. Over plain
//    HTTP it gets nothing but a bodyless 308 to https://. Over TLS the Host must be one of the certificate's names on the
//    hive's port, and the Origin, when sent, `https://` plus such a Host, or `null` on a read of a mockup file, as on the
//    Mac. Nothing else is asked of it: there's no pairing, and the tailnet decides who gets in.
// 3. Another hive's page (docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md): a device's Origin may also
//    be `https://<one label>.<tailnet>:<hive port>`, where the tailnet is this hive's own Tailscale name minus its first
//    label, and only while it has one. It's compared as strings, never as a built pattern. No port, another port (a Try
//    it app at port + 1000), an IP, two labels or another tailnet is still refused. Such an Origin, and only such an
//    Origin, gets CORS headers: `Access-Control-Allow-Origin` echoing it, and a preflight answered by the guard itself.
//    `Access-Control-Allow-Credentials` is never sent, since the hive has no cookies. This lets in a page served on the
//    hive's port by any machine on the tailnet, with your browser's full access, even where Tailscale's access controls
//    keep that machine out (ARCHITECTURE.md, Risk 7).
//
// The JSON-body rule holds for everyone. Besides another hive's page, the mockup route alone sends a CORS header (`*`,
// set after the guard's, so it wins on its files).
import type { NextFunction, Request, Response } from "express";
import { isIP } from "node:net";
import type { TLSSocket } from "node:tls";
import { isLoopback } from "./net/ranges";

/** Who a request is from, as `res.locals.client`. */
export type Client = { kind: "mac" } | { kind: "device" };

/** The request as the guard reads it. */
export interface Facts {
  remote: string | undefined;
  tls: boolean;
  host: string | undefined;
  origin: string | undefined;
  method: string;
  /** The path, without the query. */
  path: string;
  /** The path and query, as the 308 sends them on. */
  url: string;
  /** The request came through the hive's own Try it proxy for a device: never the Mac's page, whatever relayed it. */
  viaDeviceProxy?: boolean;
}

export interface GuardOptions {
  /** The ports the Mac's page is served from: the hive's own, and Vite's in dev. */
  ports: number[];
  /** The hive's own port, where devices reach it over TLS. */
  hivePort: number;
  /** The certificate's names: the Tailscale name and addresses. */
  names: () => Iterable<string>;
  /** The hive's tailnet, its Tailscale name minus the first label; null without a name, and no other hive's page passes. */
  tailnet?: () => string | null;
  /** The hive's own Tailscale addresses: a TLS request from one of them, not forwarded by the proxy, is this Mac's own tab. */
  ownAddresses?: () => Iterable<string>;
}

export type Verdict =
  /** `corsOrigin`: the request's Origin, set only for another hive's page, which alone gets CORS headers back. */
  | { client: Client; corsOrigin?: string; fromThisMachine?: true }
  | { status: 308; location: string }
  | { status: 400 | 403; body: { error: string } | null };

/**
 * The header the Try it proxy puts on everything it forwards to a card's app. An app that relays to the hive on loopback
 * with the Host rewritten (the hive's own Vite dev server does) would otherwise pass a device's request off as the Mac's.
 */
export const DEVICE_PROXY_HEADER = "x-hive-device-proxy";
const OWN_PAGE_ONLY = { error: "This hive only answers its own page." };
const OTHER_SITES = { error: "Requests from other sites are refused." };

/** A read of a card's mockup file, the only request an opaque origin (`Origin: null`) may make. */
const MOCKUP_FILE = /^\/api\/cards\/[^/]+\/mockup\/./i;
const isRead = (method: string) => method === "GET" || method === "HEAD";

/** `//API//cards` → `/api/cards`: Express matches routes case-insensitively, so the guard decides on this form. */
const plainPath = (path: string) => path.replace(/\/{2,}/g, "/").toLowerCase();

/** A `host:port` as a Host header carries it, for a name that may be an IPv6 address. */
const hostFor = (name: string, port: number) => (isIP(name) === 6 ? `[${name}]:${port}` : `${name}:${port}`);

/** A Tailscale name's tailnet: the name minus its first label, lowercase; null for no name or one with no dot. */
export function tailnetOf(name: string | null): string | null {
  if (!name) return null;
  const clean = name.toLowerCase().replace(/\.$/, "");
  const dot = clean.indexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return null;
  return clean.slice(dot + 1);
}

/** `https://<one label>.<tailnet>:<hivePort>`, a page served by another hive on this tailnet. `origin` is lowercase. */
function otherHivePage(origin: string, tailnet: string | null, hivePort: number): boolean {
  if (!tailnet || !origin.startsWith("https://")) return false;
  const rest = origin.slice("https://".length);
  const colon = rest.lastIndexOf(":");
  if (colon < 0 || rest.slice(colon + 1) !== String(hivePort)) return false;
  const host = rest.slice(0, colon);
  const suffix = `.${tailnet}`;
  if (!host.endsWith(suffix)) return false;
  return /^[a-z0-9-]+$/.test(host.slice(0, -suffix.length));
}

/** A remote address without the IPv4-mapped IPv6 prefix, lowercase. */
const plainAddress = (address: string) => address.toLowerCase().replace(/^::ffff:/, "");

/** Decide who a request is from, or how it's refused. Pure. */
export function classify(facts: Facts, options: GuardOptions): Verdict {
  const host = facts.host?.toLowerCase();
  const origin = facts.origin?.toLowerCase();
  const mockupRead = isRead(facts.method) && MOCKUP_FILE.test(plainPath(facts.path));

  // 1. The Mac's own page.
  const macHosts = new Set(options.ports.flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`]));
  if (isLoopback(facts.remote) && host !== undefined && macHosts.has(host) && !facts.viaDeviceProxy) {
    const macOrigins = new Set(options.ports.flatMap((p) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`]));
    if (origin !== undefined && !macOrigins.has(origin) && !(origin === "null" && mockupRead)) {
      return { status: 403, body: OTHER_SITES };
    }
    return { client: { kind: "mac" } };
  }

  // 2. Another device, over Tailscale: HTTPS only, at one of the certificate's names on the hive's port.
  if (!facts.tls) {
    if (!host || !/^[a-z0-9.\-[\]:]+$/.test(host)) return { status: 400, body: null };
    return { status: 308, location: `https://${host}${facts.url.startsWith("/") ? facts.url : "/"}` };
  }
  const own = !facts.viaDeviceProxy && facts.remote !== undefined &&
    [...(options.ownAddresses?.() ?? [])].some((a) => plainAddress(a) === plainAddress(facts.remote!));
  const mark = own ? { fromThisMachine: true as const } : {};
  const hosts = new Set([...options.names()].map((n) => hostFor(n.toLowerCase(), options.hivePort)));
  if (host === undefined || !hosts.has(host)) return { status: 403, body: OWN_PAGE_ONLY };
  if (origin === undefined || (origin.startsWith("https://") && hosts.has(origin.slice("https://".length))) ||
    (origin === "null" && mockupRead)) {
    return { client: { kind: "device" }, ...mark };
  }
  // 3. Another hive's page on this tailnet, at the hive's own port.
  if (otherHivePage(origin, options.tailnet?.() ?? null, options.hivePort)) {
    return { client: { kind: "device" }, corsOrigin: facts.origin!, ...mark };
  }
  return { status: 403, body: OTHER_SITES };
}

export function facts(req: Request): Facts {
  return {
    remote: req.socket.remoteAddress,
    tls: !!(req.socket as TLSSocket).encrypted,
    host: req.headers.host,
    origin: req.headers.origin,
    method: req.method,
    path: req.path,
    url: req.originalUrl,
    viaDeviceProxy: req.headers[DEVICE_PROXY_HEADER] !== undefined,
  };
}

/** The guard: sets `res.locals.client`, or answers the refusal. */
export function guard(options: GuardOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const verdict = classify(facts(req), options);
    if ("status" in verdict) {
      if (verdict.status === 308) {
        res.status(308).setHeader("Location", verdict.location);
        res.end();
      } else if (verdict.body) {
        res.status(verdict.status).json(verdict.body);
      } else {
        res.status(verdict.status).end();
      }
      return;
    }
    res.locals.client = verdict.client;
    res.locals.fromThisMachine = verdict.fromThisMachine === true;
    if (verdict.client.kind === "device") res.vary("Origin");
    if (verdict.corsOrigin) {
      res.setHeader("Access-Control-Allow-Origin", verdict.corsOrigin);
      // A preflight is answered here, before the JSON-body rule and the routes.
      if (req.method === "OPTIONS" && req.headers["access-control-request-method"] !== undefined) {
        res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        res.setHeader("Access-Control-Max-Age", "600");
        if (req.headers["access-control-request-private-network"] === "true") {
          res.setHeader("Access-Control-Allow-Private-Network", "true");
        }
        res.status(204).end();
        return;
      }
    }
    const hasBody =
      req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"] ?? 0) > 0;
    if (hasBody && !req.is("application/json")) {
      res.status(415).json({ error: "Request bodies must be JSON." });
      return;
    }
    next();
  };
}

/** The client a request came from; a device when the guard didn't run, so what only the Mac may do fails closed. */
export const clientOf = (res: Response): Client => (res.locals.client as Client | undefined) ?? { kind: "device" };

/** The request is a TLS one from this Mac's own Tailscale address: the Mac's page at its Tailscale name. Still a device. */
export const fromThisMachine = (res: Response): boolean => res.locals.fromThisMachine === true;
