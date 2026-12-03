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
//
// The JSON-body rule holds for everyone. The mockup route alone sends a CORS header.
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
}

export type Verdict =
  | { client: Client }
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
  const hosts = new Set([...options.names()].map((n) => hostFor(n.toLowerCase(), options.hivePort)));
  if (host === undefined || !hosts.has(host)) return { status: 403, body: OWN_PAGE_ONLY };
  if (origin !== undefined && !(origin.startsWith("https://") && hosts.has(origin.slice("https://".length))) &&
    !(origin === "null" && mockupRead)) {
    return { status: 403, body: OTHER_SITES };
  }
  return { client: { kind: "device" } };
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
