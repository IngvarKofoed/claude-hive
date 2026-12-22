// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md: the guard over real sockets, on one port with plain
// HTTP for the Mac and HTTPS for devices over Tailscale, with no pairing, and the device routes.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request as httpRequest, type ClientRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { defaultSharedSettings } from "@hive/shared";
import type { Router } from "express";
import { createApp } from "../app";
import { deviceRoutes } from "./devices";
import { ProjectChats } from "../chats";
import { HiveDb } from "../db";
import { EventHub } from "../events";
import * as git from "../git";
import { Hive } from "../hive";
import type { AddressSnapshot } from "../net/addresses";
import { listenOn, type Listening } from "../net/listener";
import { Notifier, Presence } from "../notifications";
import { fakePushService, FakeProbe, FakeRunner, FakeUsageSource } from "../testing";
import { Certificates } from "../tls";
import { CERTIFICATES_OFF } from "../tls/tailscaleCert";
import { UsageService } from "../usage";

interface Reply {
  status: number;
  text: string;
  body: any;
  headers: Record<string, string | string[] | undefined>;
}

const NAME = "mac.tail4a2b.ts.net";
const TAILSCALE_IP = "100.96.100.101";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

describe("other devices, over real sockets", { timeout: 30_000 }, () => {
  let tlsDir: string;
  let certs: Certificates;
  let rootPem: Buffer;

  let base: string;
  let db: HiveDb;
  let hub: EventHub;
  let presence: Presence;
  let notifier: Notifier;
  let listening: Listening;
  let port: number;
  const cardId = "card-1";
  const chatId = "chat-1";
  /** What Tailscale's certificate says, steered by the test. */
  let snapshot: AddressSnapshot;
  let tailscale: { info: { validUntil: string } | null; problem: string | null };

  beforeAll(async () => {
    tlsDir = mkdtempSync(join(tmpdir(), "hive-devices-tls-"));
    certs = new Certificates({ dir: tlsDir });
    await certs.ensure([NAME, TAILSCALE_IP]);
    rootPem = readFileSync(join(tlsDir, "ca.crt"));
  });
  afterAll(() => rmSync(tlsDir, { recursive: true, force: true }));

  beforeEach(async () => {
    base = mkdtempSync(join(tmpdir(), "hive-devices-"));
    const pageDir = join(base, "dist");
    mkdirSync(join(pageDir, "assets"), { recursive: true });
    writeFileSync(join(pageDir, "index.html"), "<!doctype html><title>Claude Hive</title>");
    writeFileSync(join(pageDir, "assets", "index.js"), "console.log('page')");
    const worktree = join(base, "repo", ".claude", "worktrees", "font-1");
    const folder = join(worktree, "docs", "mockups", "font-1");
    mkdirSync(join(folder, "js"), { recursive: true });
    writeFileSync(join(folder, "index.html"), "<!doctype html><script type=module src=js/app.js></script><h1>v1</h1>");
    writeFileSync(join(folder, "js", "app.js"), "document.body.append('ran');");

    db = new HiveDb(":memory:");
    db.insertProject({ id: "p1", name: "repo", path: join(base, "repo"), trustWarning: false, color: "blue" });
    db.insertCard({
      id: cardId, projectId: "p1", title: "Font", ideaTitle: "Font", ideaText: "x", lane: "mockup", state: "needs-you",
      branch: "hive/font-1", worktreePath: worktree, brief: null, moveError: null, specPath: null, reviewedSpecHash: null,
      reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null, feedback: null,
      appStopped: false, landing: null, landed: null, shipAfterCheck: false,
    });
    db.updateCard(cardId, {
      mockup: { folder: "docs/mockups/font-1", current: { kind: "pages", page: "docs/mockups/font-1/index.html" }, kept: null },
    });

    hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role, dataDir: join(base, "data") });
    // A chat with a scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Serving).
    db.insertChat({ id: chatId, projectId: "p1", title: "Draw", sessionId: "s-chat" });
    const scratch = join(base, "data", "chats", chatId);
    mkdirSync(scratch, { recursive: true });
    writeFileSync(join(scratch, "cell.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
    writeFileSync(join(scratch, "page.html"), "<script>fetch('/api/projects')</script>");
    writeFileSync(join(scratch, ".env"), "SECRET=1");
    writeFileSync(join(base, "secret.txt"), "outside");
    symlinkSync(join(base, "secret.txt"), join(scratch, "link.txt"));
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    const hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    presence = new Presence();
    port = await freePort();
    notifier = new Notifier({ hive, chats, db, hub, presence, log: () => {} });
    snapshot = {
      addresses: [TAILSCALE_IP], names: [NAME, TAILSCALE_IP], tailscaleName: NAME, certDomains: [],
    };
    tailscale = { info: null, problem: CERTIFICATES_OFF };
    const app = createApp(hive, hub, {
      ports: [port], hivePort: port, chats, usage, notifier, presence, pageDir,
      addresses: { snapshot: () => snapshot }, certificates: certs, listenProblems: () => ["Couldn't listen on [fd00::1]:4317: EADDRNOTAVAIL"],
      tailscaleCert: { info: () => tailscale.info, problem: () => tailscale.problem },
    });
    listening = listenOn({
      port, loopback: true, tls: certs,
      addresses: { snapshot: () => ({ addresses: [] }), subscribe: () => () => {} },
      handlers: { http: app, https: app },
    });
    await listening.ready;
  });
  afterEach(async () => {
    notifier.close();
    await listening.close();
    db.close();
    rmSync(base, { recursive: true, force: true });
  });

  /** The Mac's own page: plain HTTP on localhost. */
  const mac = (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
    new Promise<Reply>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, method, path, headers: { host: `localhost:${port}`, ...headers } }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, text, body: parse(text), headers: res.headers }));
      });
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
  /** Another device: HTTPS at the certificate's name, checked against the hive's root. */
  const device = (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
    new Promise<Reply>((resolve, reject) => {
      const req = httpsRequest({
        host: "127.0.0.1", port, method, path, servername: NAME, ca: rootPem, agent: false,
        headers: { host: `${NAME}:${port}`, ...headers },
      }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, text, body: parse(text), headers: res.headers }));
      });
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
  const json = { "content-type": "application/json" };
  const parse = (text: string) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  /** An open event stream, once its first line has arrived. */
  const openStream = (secure: boolean, path: string, headers: Record<string, string>) =>
    new Promise<{ req: ClientRequest; closed: Promise<void> }>((resolve, reject) => {
      let done: () => void;
      const closed = new Promise<void>((r) => (done = r));
      const options = secure
        ? { host: "127.0.0.1", port, path, servername: NAME, ca: rootPem, agent: false, headers: { host: `${NAME}:${port}`, ...headers } }
        : { host: "127.0.0.1", port, path, headers: { host: `localhost:${port}`, ...headers } };
      const req = (secure ? httpsRequest : httpRequest)(options, (res) => {
        res.once("data", () => resolve({ req, closed }));
        res.on("end", () => done());
        res.on("close", () => done());
      });
      req.on("error", (error) => {
        done();
        if ((error as NodeJS.ErrnoException).code !== "ECONNRESET") reject(error);
      });
      req.end();
    });

  describe("the Mac's own page", () => {
    it("works on http://localhost, as before", async () => {
      expect((await mac("GET", "/api/board")).status).toBe(200);
      expect(await mac("GET", "/api/device")).toMatchObject({ status: 200, body: { kind: "mac" } });
      expect((await mac("GET", "/")).text).toContain("<title>Claude Hive</title>");
    });
  });

  // The adversarial pass: no page may frame the hive's, on the Mac or on a phone, so nothing can clickjack it. Mockup
  // files are the exception: they keep their sandbox CSP and may be framed as before (keeper's fix).
  describe("framing", () => {
    it("forbids framing on the page and the API, for the Mac and for a device", async () => {
      const replies = [await mac("GET", "/"), await mac("GET", "/cards/x"), await mac("GET", "/api/board"),
        await device("GET", "/"), await device("GET", "/api/board"), await device("GET", "/cards/x")];
      for (const r of replies) {
        expect(r.headers["x-frame-options"]).toBe("DENY");
        expect(r.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
      }
    });

    it("lets mockup files be framed as before, with their sandbox CSP and no X-Frame-Options", async () => {
      for (const r of [await mac("GET", `/api/cards/${cardId}/mockup/index.html`), await device("GET", `/api/cards/${cardId}/mockup/index.html`)]) {
        expect(r.status).toBe(200);
        expect(r.headers["x-frame-options"]).toBeUndefined();
        expect(r.headers["content-security-policy"]).toBe("sandbox allow-scripts allow-forms allow-popups allow-modals");
      }
    });
  });

  describe("a device over Tailscale", () => {
    it("gets in with no pairing: the API, the event stream, the page's files, and who it is", async () => {
      for (const path of ["/api/board", "/api/for-you", `/api/cards/${cardId}`, "/api/devices", "/API/board"]) {
        const r = await device("GET", path);
        expect([path, r.status]).toEqual([path, 200]);
        expect(r.headers["set-cookie"]).toBeUndefined();
      }
      const stream = await openStream(true, "/api/events", {});
      stream.req.destroy();
      for (const path of ["/", "/cards/x", "/settings"]) {
        const r = await device("GET", path);
        expect([path, r.status]).toEqual([path, 200]);
        expect(r.text).toContain("<title>Claude Hive</title>");
      }
      expect((await device("GET", "/assets/index.js")).text).toBe("console.log('page')");
      expect(await device("GET", "/api/device")).toMatchObject({ status: 200, body: { kind: "device" } });
    });

    it("can act as the Mac's page can, from its own origin", async () => {
      const set = { ...defaultSharedSettings(), savedAt: "2026-12-19T10:00:00.000Z" };
      const r = await device("PUT", "/api/settings", { ...json, origin: `https://${NAME}:${port}` }, JSON.stringify(set));
      expect(r.status).toBe(200);
    });

    it("finds no pairing routes", async () => {
      for (const [method, path] of [
        ["POST", "/api/pair"], ["POST", "/api/devices/pairing"], ["DELETE", "/api/devices/pairing"], ["DELETE", "/api/devices/d1"],
      ] as const) {
        const r = await device(method, path, json, "{}");
        expect([method, path, r.status]).toEqual([method, path, 404]);
        expect(r.headers["set-cookie"]).toBeUndefined();
      }
    });

    it("gets only a bodyless redirect to https:// over plain HTTP", async () => {
      const r = await new Promise<Reply>((resolve, reject) => {
        const req = httpRequest({ host: "127.0.0.1", port, path: "/api/board", headers: { host: `${NAME}:${port}` } }, (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode!, text, body: null, headers: res.headers }));
        });
        req.on("error", reject);
        req.end();
      });
      expect(r.status).toBe(308);
      expect(r.headers.location).toBe(`https://${NAME}:${port}/api/board`);
      expect(r.text).toBe("");
    });

    it("downloads the root certificate as DER", async () => {
      const r = await new Promise<{ status: number; type: string | undefined; body: Buffer }>((resolve, reject) => {
        const req = httpsRequest({
          host: "127.0.0.1", port, path: "/api/certificate", servername: NAME, ca: rootPem, agent: false, headers: { host: `${NAME}:${port}` },
        }, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => resolve({ status: res.statusCode!, type: res.headers["content-type"], body: Buffer.concat(chunks) }));
        });
        req.on("error", reject);
        req.end();
      });
      expect(r.status).toBe(200);
      expect(r.type).toBe("application/x-x509-ca-cert");
      expect(r.body.equals(certs.rootDer()!)).toBe(true);
    });

    it("refuses a foreign Host and a foreign Origin over TLS", async () => {
      expect((await device("GET", "/", { host: `evil.example:${port}` })).status).toBe(403);
      expect((await device("GET", "/api/device", { origin: "https://evil.example" })).status).toBe(403);
      expect((await device("POST", "/api/projects", { ...json, origin: "https://evil.example" }, "{}")).status).toBe(403);
    });
  });

  describe("Settings' Other devices", () => {
    it("serves the Mac and a device the same: the Tailscale address, the root's fingerprint and dates, and problems", async () => {
      const expected = {
        // The backend's own OS: this Mac's, since the test passes none.
        os: process.platform === "darwin" ? "macos" : "linux",
        addresses: [{ url: `https://${NAME}:${port}` }],
        certificate: certs.info(),
        certificateProblem: null,
        listenProblems: ["Couldn't listen on [fd00::1]:4317: EADDRNOTAVAIL"],
        tailscaleCertificate: null,
        tailscaleCertificateProblem: CERTIFICATES_OFF,
      };
      expect(await mac("GET", "/api/devices")).toMatchObject({ status: 200, body: expected });
      expect(await device("GET", "/api/devices")).toMatchObject({ status: 200, body: expected });
    });

    // docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Other devices: which certificate the name has.
    it("says whether the name has Tailscale's certificate, and until when, or why not", async () => {
      expect((await mac("GET", "/api/devices")).body).toMatchObject({
        tailscaleCertificate: null, tailscaleCertificateProblem: CERTIFICATES_OFF,
      });
      tailscale = { info: { validUntil: "2027-03-01T10:00:00.000Z" }, problem: null };
      for (const reply of [await mac("GET", "/api/devices"), await device("GET", "/api/devices")]) {
        expect(reply.body).toMatchObject({
          tailscaleCertificate: { validUntil: "2027-03-01T10:00:00.000Z" }, tailscaleCertificateProblem: null,
        });
      }
      // A failed run keeps the last good pair: both at once.
      tailscale = { info: { validUntil: "2027-03-01T10:00:00.000Z" }, problem: "tailscale cert failed: boom" };
      expect((await mac("GET", "/api/devices")).body).toMatchObject({
        tailscaleCertificate: { validUntil: "2027-03-01T10:00:00.000Z" }, tailscaleCertificateProblem: "tailscale cert failed: boom",
      });
    });
  });

  describe("the mockup", () => {
    it("carries no key, on the Mac or on a device", async () => {
      expect((await mac("GET", `/api/cards/${cardId}`)).body.mockup.key).toBeUndefined();
      expect((await device("GET", `/api/cards/${cardId}`)).body.mockup).toMatchObject({ folder: "docs/mockups/font-1" });
      expect((await device("GET", `/api/cards/${cardId}`)).body.mockup.key).toBeUndefined();
    });

    it("serves a device's sandboxed read with Origin: null and CORS, through the same route as the Mac's", async () => {
      const script = await device("GET", `/api/cards/${cardId}/mockup/js/app.js`, { origin: "null" });
      expect(script.status).toBe(200);
      expect(script.text).toBe("document.body.append('ran');");
      expect(script.headers["access-control-allow-origin"]).toBe("*");
      expect(script.headers["content-security-policy"]).toBe("sandbox allow-scripts allow-forms allow-popups allow-modals");
      expect((await mac("GET", `/api/cards/${cardId}/mockup/js/app.js`, { origin: "null" })).status).toBe(200);
      // Origin: null reaches nothing else.
      expect((await device("GET", "/api/board", { origin: "null" })).status).toBe(403);
    });
  });

  describe("a chat's scratch files", () => {
    it("lists the folder, without dotfiles and symlinks", async () => {
      const r = await device("GET", `/api/chats/${chatId}/files`);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ more: 0, stopped: false });
      expect(r.body.files.map((f: { path: string }) => f.path)).toEqual(["cell.svg", "page.html"]);
    });

    it("serves a file sandboxed with CORS, on the Mac and to a device, and Origin: null may only read it", async () => {
      for (const r of [
        await mac("GET", `/api/chats/${chatId}/files/page.html`),
        await device("GET", `/api/chats/${chatId}/files/page.html`),
        await device("GET", `/api/chats/${chatId}/files/page.html`, { origin: "null" }),
        await mac("GET", `/api/chats/${chatId}/files/page.html`, { origin: "null" }),
      ]) {
        expect(r.status).toBe(200);
        expect(r.text).toBe("<script>fetch('/api/projects')</script>");
        expect(r.headers["content-security-policy"]).toBe("sandbox allow-scripts allow-forms allow-popups allow-modals");
        expect(r.headers["access-control-allow-origin"]).toBe("*");
        expect(r.headers["cache-control"]).toBe("no-store");
        expect(r.headers["x-frame-options"]).toBeUndefined();
      }
      // What the page's fetch('/api/projects') would be: refused for an opaque origin, as is any write.
      expect((await mac("GET", "/api/projects", { origin: "null" })).status).toBe(403);
      expect((await device("POST", `/api/chats/${chatId}/messages`, { origin: "null", "content-type": "application/json" }, "{}")).status).toBe(403);
      expect((await mac("POST", `/api/chats/${chatId}/files/page.html`, { origin: "null" })).status).toBe(403);
    });

    it("answers 404 for a dotfile, a symlink out of the folder, a path up and an unknown chat", async () => {
      for (const path of [".env", "link.txt", "..%2Fsecret.txt", "nope.svg"]) {
        expect([path, (await device("GET", `/api/chats/${chatId}/files/${path}`)).status]).toEqual([path, 404]);
      }
      expect((await device("GET", "/api/chats/no-such/files/cell.svg")).status).toBe(404);
    });
  });

  // docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md, The guard and CORS: a page served by another hive
  // on the same tailnet, at the hive's own port, talks to this one across origins.
  describe("another hive's page", () => {
    const other = () => `https://studio.tail4a2b.ts.net:${port}`;
    /** The first response of a request whose body may never end, as an event stream's doesn't. */
    const headersOf = (path: string, headers: Record<string, string>) =>
      new Promise<{ status: number; headers: Reply["headers"] }>((resolve, reject) => {
        const req = httpsRequest({
          host: "127.0.0.1", port, path, servername: NAME, ca: rootPem, agent: false,
          headers: { host: `${NAME}:${port}`, ...headers },
        }, (res) => {
          resolve({ status: res.statusCode!, headers: res.headers });
          req.destroy();
        });
        req.on("error", (error) => {
          if ((error as NodeJS.ErrnoException).code !== "ECONNRESET") reject(error);
        });
        req.end();
      });

    it("gets the API with its Origin echoed, Vary: Origin, and never credentials; the event stream too", async () => {
      const board = await device("GET", "/api/board", { origin: other() });
      expect(board.status).toBe(200);
      expect(board.headers["access-control-allow-origin"]).toBe(other());
      expect(String(board.headers.vary)).toMatch(/\bOrigin\b/);
      expect(board.headers["access-control-allow-credentials"]).toBeUndefined();
      expect(board.headers["set-cookie"]).toBeUndefined();
      const post = await device("PUT", "/api/settings", { ...json, origin: other() },
        JSON.stringify({ ...defaultSharedSettings(), savedAt: "2026-12-19T10:00:00.000Z" }));
      expect(post.status).toBe(200);
      expect(post.headers["access-control-allow-origin"]).toBe(other());
      const stream = await headersOf("/api/events?tab=other-tab", { origin: other() });
      expect(stream.status).toBe(200);
      expect(stream.headers["access-control-allow-origin"]).toBe(other());
      expect(stream.headers["access-control-allow-credentials"]).toBeUndefined();
    });

    it("has its preflight answered with a 204, and Private Network only when asked", async () => {
      const ask = { origin: other(), "access-control-request-method": "POST", "access-control-request-headers": "content-type" };
      const plain = await device("OPTIONS", "/api/images", ask);
      expect(plain.status).toBe(204);
      expect(plain.text).toBe("");
      expect(plain.headers).toMatchObject({
        "access-control-allow-origin": other(),
        "access-control-allow-methods": "GET, HEAD, POST, PUT, PATCH, DELETE",
        "access-control-allow-headers": "Content-Type",
        "access-control-max-age": "600",
      });
      expect(plain.headers["access-control-allow-private-network"]).toBeUndefined();
      expect(plain.headers["access-control-allow-credentials"]).toBeUndefined();
      const pna = await device("OPTIONS", "/api/images", { ...ask, "access-control-request-private-network": "true" });
      expect(pna.status).toBe(204);
      expect(pna.headers["access-control-allow-private-network"]).toBe("true");
    });

    it("gets the image upload through, as JSON, after its preflight", async () => {
      const r = await device("POST", "/api/images", { ...json, origin: other() }, JSON.stringify({ data: "" }));
      expect(r.status).not.toBe(403);
      expect(r.headers["access-control-allow-origin"]).toBe(other());
    });

    it("refuses a Try it app's origin (the hive's port + 1000), with no CORS header", async () => {
      for (const origin of [`https://${NAME}:${port + 1000}`, `https://studio.tail4a2b.ts.net:${port + 1000}`]) {
        const r = await device("GET", "/api/board", { origin });
        expect([origin, r.status]).toEqual([origin, 403]);
        expect(r.body).toEqual({ error: "Requests from other sites are refused." });
        expect(r.headers["access-control-allow-origin"]).toBeUndefined();
        const pre = await device("OPTIONS", "/api/board", { origin, "access-control-request-method": "GET" });
        expect(pre.status).toBe(403);
        expect(pre.headers["access-control-allow-origin"]).toBeUndefined();
      }
    });

    it("gives the hive's own page no CORS header, and keeps a mockup read's Access-Control-Allow-Origin: *", async () => {
      const own = await device("GET", "/api/board", { origin: `https://${NAME}:${port}` });
      expect(own.status).toBe(200);
      expect(own.headers["access-control-allow-origin"]).toBeUndefined();
      expect((await mac("GET", "/api/board")).headers["access-control-allow-origin"]).toBeUndefined();
      const sandboxed = await device("GET", `/api/cards/${cardId}/mockup/js/app.js`, { origin: "null" });
      expect(sandboxed.status).toBe(200);
      expect(sandboxed.headers["access-control-allow-origin"]).toBe("*");
      const framed = await device("GET", `/api/cards/${cardId}/mockup/index.html`, { origin: other() });
      expect(framed.status).toBe(200);
      expect(framed.headers["access-control-allow-origin"]).toBe("*");
      expect(framed.headers["x-frame-options"]).toBeUndefined();
    });
  });

  describe("the Mac app (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md)", () => {
    const origin = () => ({ ...json, origin: `https://${NAME}:${port}` });

    it("registers with { name, kind: app } over the device origin, and 410 for a removed id", async () => {
      const r = await device("PUT", "/api/push/devices", origin(), JSON.stringify({ name: "Mac app", kind: "app" }));
      expect(r.status).toBe(200);
      expect(r.body.settings.devices).toEqual([expect.objectContaining({
        id: r.body.id, name: "Mac app", kind: "app", service: null, opens: "card", ended: null,
      })]);
      notifier.putSettings({ ...defaultSharedSettings(), savedAt: "2026-12-20T10:00:00.000Z", removed: ["gone"] });
      const gone = await device("PUT", "/api/push/devices", origin(), JSON.stringify({ id: "gone", name: "Mac app", kind: "app" }));
      expect(gone.status).toBe(410);
    });

    it("takes /shown: 400 for a bad body, 404 for a device it doesn't hold, and 200 for an unknown note", async () => {
      const { body: { id } } = await device("PUT", "/api/push/devices", origin(), JSON.stringify({ name: "Mac app", kind: "app" }));
      const shown = (deviceId: string, body: unknown) =>
        device("POST", `/api/push/devices/${encodeURIComponent(deviceId)}/shown`, origin(), JSON.stringify(body));
      for (const bad of [
        {}, { note: "", ok: true }, { note: "n".repeat(201), ok: true }, { note: "n1", ok: "yes" },
        { note: "n1", ok: false, message: 5 }, { note: "n1", ok: false, message: "m".repeat(501) },
      ]) {
        expect((await shown(id, bad)).status, JSON.stringify(bad)).toBe(400);
      }
      expect((await shown("nobody", { note: "n1", ok: true })).status).toBe(404);
      expect((await shown(id, { note: "n1", ok: false, message: "Not allowed." })).status).toBe(200);
      // An unknown note changes nothing.
      expect(notifier.settings().devices[0]).toMatchObject({ lastSentAt: null, lastFailure: null });
    });
  });

  // docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md: the device's Projects filter, for its badge.
  describe("a device's hidden projects", () => {
    const origin = () => ({ ...json, origin: `https://${NAME}:${port}` });
    const hidden = (deviceId: string, body: unknown) =>
      device("PUT", `/api/push/devices/${encodeURIComponent(deviceId)}/hidden`, origin(), JSON.stringify(body));

    it("answers 200 for a held Web Push device, 404 for the Mac app and an unknown id, 400 for another shape", async () => {
      const sub = fakePushService().subscription();
      const phone = await device("PUT", "/api/push/devices", origin(),
        JSON.stringify({ name: "iPhone", opens: "home", key: notifier.key().publicKey, ...sub }));
      expect(phone.status).toBe(200);
      const app = await device("PUT", "/api/push/devices", origin(), JSON.stringify({ name: "Mac app", kind: "app" }));
      const ok = await hidden(phone.body.id, { hidden: ["p1", "p2"] });
      expect(ok.status).toBe(200);
      expect(ok.body).toEqual({ ok: true });
      expect((await hidden(app.body.id, { hidden: [] })).status).toBe(404);
      expect((await hidden("nobody", { hidden: [] })).status).toBe(404);
      for (const bad of [{ hidden: "p1" }, { hidden: [5] }, { hidden: Array.from({ length: 501 }, (_, i) => `p${i}`) }]) {
        expect((await hidden(phone.body.id, bad)).status).toBe(400);
      }
    });
  });

  describe("presence", () => {
    // docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Stay quiet and presence: the page says whether
    // it's in front and which device it is, wherever it's served from.
    it("counts a device's tab in front by its own report, with its device id", async () => {
      const stream = await openStream(true, "/api/events?tab=phone-tab", {});
      const r = await device("POST", "/api/presence", { ...json, origin: `https://${NAME}:${port}` },
        JSON.stringify({ tab: "phone-tab", inFront: true, device: "iphone-1" }));
      expect(r.status).toBe(200);
      expect(presence.whereInFront("iphone-1")).toEqual({ device: "iphone-1" });
      expect(db.getSetting("pageOrigin")).toBeUndefined();
      stream.req.destroy();
    });

    it("counts the Mac's own page in front only by its report, as any page", async () => {
      const macStream = await openStream(false, "/api/events?tab=mac-tab", {});
      await mac("POST", "/api/presence", { ...json, origin: `http://localhost:${port}` }, JSON.stringify({ tab: "mac-tab", inFront: false }));
      expect(presence.whereInFront("any")).toBeUndefined();
      await mac("POST", "/api/presence", { ...json, origin: `http://localhost:${port}` }, JSON.stringify({ tab: "mac-tab", inFront: true }));
      expect(presence.whereInFront("any")).toEqual({ device: null });
      expect(db.getSetting("pageOrigin")).toBeUndefined();
      macStream.req.destroy();
    });
  });
});

// docs/specs/2026-12-19-run-a-backend-on-linux.md: the page words the backend's machine from its OS.
describe("GET /api/devices's os", () => {
  /** What the route answers, called straight on a router that keeps its handlers. */
  const devices = async (os?: "macos" | "linux") => {
    const handlers = new Map<string, (req: unknown, res: unknown, next: unknown) => unknown>();
    const router = { get: (path: string, handler: never) => handlers.set(path, handler) } as unknown as Router;
    deviceRoutes(router, { hivePort: 4317, ...(os ? { os } : {}) });
    let sent: unknown;
    await handlers.get("/devices")!({}, { headersSent: false, json: (body: unknown) => (sent = body) }, () => {});
    return sent as { os: string };
  };

  it("is the one given, else this machine's own", async () => {
    expect((await devices("linux")).os).toBe("linux");
    expect((await devices("macos")).os).toBe("macos");
    expect((await devices()).os).toBe(process.platform === "darwin" ? "macos" : "linux");
  });
});
