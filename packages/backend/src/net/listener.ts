// One port, two protocols (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Listening). One net.Server
// per address: loopback when asked, and every address in the set, never `::` or `0.0.0.0`. Each connection's first
// byte decides: a TLS handshake (0x16) goes to an HTTPS server, anything else to plain HTTP, both serving the same
// handler. So the Mac keeps http://localhost:<port>, and devices use https://…:<port>. The set's changes are followed:
// a new address is listened on, and a gone one's listener is closed. When the TLS side can pick a certificate by the name
// a client asks for (SNI), the HTTPS server asks it on every handshake that names one: the Tailscale name gets
// Tailscale's certificate, and anything else the hive's own (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md).
import { createServer as createHttpServer, type IncomingMessage, type RequestListener, type Server as HttpServer } from "node:http";
import { createServer as createHttpsServer, type Server as HttpsServer } from "node:https";
import { createServer as createNetServer, type Server as NetServer, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import type { SecureContext } from "node:tls";

/** A TLS record's first byte: a handshake. */
const TLS_HANDSHAKE = 0x16;

export interface ListenTls {
  /** The default pair: what a client that names no server, or a name `contextFor` passes over, gets. */
  tlsOptions(): { key: Buffer; cert: Buffer } | null;
  /** Runs on every swap of the default pair, which the server takes with `setSecureContext`. */
  subscribe(listener: (pair: { key: Buffer; cert: Buffer }) => void): () => void;
  /**
   * The context for a handshake that names this server (SNI), or undefined for the default one. Asked on every such
   * handshake, so it should hand back a context it already built. A client that names none, as one opening an IP
   * address, is never asked about.
   */
  contextFor?(servername: string): SecureContext | undefined;
}

export interface ListenAddresses {
  snapshot(): { addresses: string[] };
  subscribe(listener: (snapshot: { addresses: string[] }) => void): () => void;
}

export interface ListenOptions {
  port: number;
  /** Also listen at 127.0.0.1 and ::1. */
  loopback: boolean;
  addresses: ListenAddresses;
  tls: ListenTls;
  handlers: {
    /** Plain HTTP; without it, a plain connection is closed. */
    http?: RequestListener;
    https: RequestListener;
    /** A WebSocket upgrade over TLS. */
    upgrade?: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
  };
  /** How long a connection may send nothing before it's closed. */
  idleMs?: number;
  /**
   * Before listening on the set's addresses, ask whether another program holds the port on all addresses: macOS lets a
   * specific address be bound over another program's wildcard and hands it that program's clients. When it's held,
   * every one of the set's addresses is reported as taken, and none is listened on. The loopback ones `loopback` adds
   * aren't checked. The check must bind nothing itself: the hive binds loopback and the set's addresses, nothing else.
   */
  heldOnAllAddresses?: (port: number) => Promise<boolean>;
  /**
   * How long a request's headers, and the whole request, may take to arrive, and how often that's checked: Node's own
   * defaults (60 s, 300 s, every 30 s) when left out. Tests make them short.
   */
  timeouts?: { headersMs?: number; requestMs?: number; checkEveryMs?: number };
  /** The most connections open at once from the set's addresses; loopback's aren't counted. */
  maxConnections?: number;
  log?: (message: string) => void;
}

export interface Listening {
  /** Resolves once every address of the first round has listened or failed. */
  ready: Promise<void>;
  /** Each address that couldn't be listened on, in words. */
  problems(): string[];
  /** The addresses listened on now. */
  listening(): string[];
  /** Whether this address failed to listen. */
  failed(address: string): string | null;
  /** Listen again: on new addresses, and on ones that failed. */
  reconcile(): Promise<void>;
  close(): Promise<void>;
  readonly http: HttpServer | null;
  readonly https: HttpsServer;
}

const LOOPBACK = ["127.0.0.1", "::1"];

/** Connections open at once from the set's addresses, by default: past it a new one is closed, so a flood of them can't
 * use up the hive's files. */
const MAX_CONNECTIONS = 256;

export function listenOn(options: ListenOptions): Listening {
  const { port, handlers } = options;
  const log = options.log ?? (() => {});
  const idleMs = options.idleMs ?? 10_000;
  const maxConnections = options.maxConnections ?? MAX_CONNECTIONS;
  const limits = {
    ...(options.timeouts?.headersMs !== undefined ? { headersTimeout: options.timeouts.headersMs } : {}),
    ...(options.timeouts?.requestMs !== undefined ? { requestTimeout: options.timeouts.requestMs } : {}),
    ...(options.timeouts?.checkEveryMs !== undefined ? { connectionsCheckingInterval: options.timeouts.checkEveryMs } : {}),
  };
  const http = handlers.http ? createHttpServer(limits, handlers.http) : null;
  const pair = options.tls.tlsOptions();
  const contextFor = options.tls.contextFor?.bind(options.tls);
  // Handing back no context keeps the server's own, which `setSecureContext` below swaps: so a name it passes over
  // follows the default pair's swaps too. A failure is never a reason to refuse the handshake.
  const sni = contextFor
    ? {
      SNICallback: (servername: string, done: (error: Error | null, context?: SecureContext) => void) => {
        let context: SecureContext | undefined;
        try {
          context = contextFor(servername);
        } catch (error) {
          log(`Couldn't pick a certificate for ${servername}: ${(error as Error).message}`);
        }
        done(null, context);
      },
    }
    : {};
  const https = createHttpsServer({ ...limits, ...(pair ? { key: pair.key, cert: pair.cert } : {}), ...sni }, handlers.https);
  // Node checks a request's header and request time limits only on a server that has listened, from its "listening"
  // event. These two never listen, since their sockets are handed to them, so the check is started here: without it a
  // client that sends half a request's headers holds its socket forever.
  http?.emit("listening");
  https.emit("listening");
  let hasCert = !!pair;
  https.on("tlsClientError", () => {});
  if (handlers.upgrade) https.on("upgrade", handlers.upgrade);
  const unsubscribeTls = options.tls.subscribe((next) => {
    https.setSecureContext({ key: next.key, cert: next.cert });
    hasCert = true;
  });

  const route = (socket: Socket) => {
    socket.on("error", () => {});
    socket.setTimeout(idleMs, () => socket.destroy());
    socket.once("data", (chunk: Buffer) => {
      socket.pause();
      socket.setTimeout(0);
      socket.unshift(chunk);
      if (chunk[0] === TLS_HANDSHAKE) {
        if (!hasCert) return void socket.destroy();
        https.emit("connection", socket);
      } else {
        if (!http) return void socket.destroy();
        http.emit("connection", socket);
      }
      process.nextTick(() => socket.resume());
    });
  };

  const servers = new Map<string, NetServer>();
  /** Each listener's open connections, closed with it. */
  const sockets = new Map<NetServer, Set<Socket>>();
  /** Connections open now from the set's addresses. */
  let outwardOpen = 0;
  const failures = new Map<string, string>();
  let closed = false;

  const listenAt = (address: string) =>
    new Promise<void>((resolve) => {
      const open = new Set<Socket>();
      const outward = !(options.loopback && LOOPBACK.includes(address));
      const server = createNetServer((socket) => {
        if (outward) {
          if (outwardOpen >= maxConnections) return void socket.destroy();
          outwardOpen += 1;
          socket.once("close", () => (outwardOpen -= 1));
        }
        open.add(socket);
        socket.once("close", () => open.delete(socket));
        route(socket);
      });
      sockets.set(server, open);
      servers.set(address, server);
      server.once("error", (error) => {
        servers.delete(address);
        sockets.delete(server);
        const where = address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
        const message = `Couldn't listen on ${where}: ${(error as NodeJS.ErrnoException).code ?? error.message}`;
        failures.set(address, message);
        log(message);
        resolve();
      });
      server.listen(port, address, () => {
        failures.delete(address);
        resolve();
      });
    });

  /** Stops listening at once, and ends the connections that came in at that address. */
  const closeAt = async (address: string) => {
    const server = servers.get(address);
    servers.delete(address);
    failures.delete(address);
    if (!server) return;
    server.close();
    for (const socket of sockets.get(server) ?? []) socket.destroy();
    sockets.delete(server);
  };

  let chain: Promise<void> = Promise.resolve();
  const reconcile = () => {
    chain = chain.then(async () => {
      if (closed) return;
      const wanted = new Set([...(options.loopback ? LOOPBACK : []), ...options.addresses.snapshot().addresses]);
      const gone = [...servers.keys(), ...failures.keys()].filter((a) => !wanted.has(a));
      await Promise.all(gone.map(closeAt));
      const fresh = [...wanted].filter((a) => !servers.has(a));
      const fromSet = new Set(options.addresses.snapshot().addresses);
      const outward = fresh.filter((a) => fromSet.has(a));
      if (options.heldOnAllAddresses && outward.length > 0 && (await options.heldOnAllAddresses(port).catch(() => false))) {
        for (const address of outward) {
          const where = address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
          failures.set(address, `Couldn't listen on ${where}: EADDRINUSE (another program listens on all addresses)`);
        }
        log(`Port ${port} is taken on all addresses by another program.`);
        await Promise.all(fresh.filter((a) => !fromSet.has(a)).map(listenAt));
        return;
      }
      await Promise.all(fresh.map(listenAt));
    });
    return chain;
  };
  const unsubscribeAddresses = options.addresses.subscribe(() => void reconcile());
  const ready = reconcile();

  return {
    ready,
    problems: () => [...failures.values()],
    listening: () => [...servers.keys()].filter((a) => servers.get(a)!.listening),
    failed: (address) => failures.get(address) ?? null,
    reconcile,
    async close() {
      closed = true;
      unsubscribeAddresses();
      unsubscribeTls();
      await chain;
      await Promise.all([...servers.keys()].map(closeAt));
      // Stops their time-limit checks; they never listened, so there's nothing else to close.
      http?.close(() => {});
      https.close(() => {});
    },
    http,
    https,
  };
}
