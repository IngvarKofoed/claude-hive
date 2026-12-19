import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import { request as httpsRequest } from "node:https";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import type { Lane, ProjectIconCatalog, ProjectSummary } from "@hive/shared";
import type { AddressSnapshot } from "./net/addresses";
import { listenOn, type Listening } from "./net/listener";
import { Notifier, PhonePush, Presence } from "./notifications";
import { endpointHash } from "./notifications/phone";
import { Rulebooks } from "./rulebook";
import {
  FakeCommandLists, FakeMacActivity, FakeProbe, type FakePushService, fakePushService, FakeRunner, FakeSender, FakeSounds,
  FakeUsageSource, makeRepo, tempImageStore, TINY_PNG, type TempRepo,
} from "./testing";
import { Certificates } from "./tls";
import { UsageService } from "./usage";
import { SubscriptionStore } from "./usage/subscriptions";

interface Reply {
  status: number;
  body: any;
  headers: Record<string, unknown>;
}

describe("the API's local-only guard", () => {
  let server: Server;
  let port: number;
  let db: HiveDb;
  let runner: FakeRunner;
  let usageSource: FakeUsageSource;
  let usage: UsageService;
  let hub: EventHub;
  let subscriptions: SubscriptionStore;
  let sender: FakeSender;
  let sounds: FakeSounds;
  let presence: Presence;
  let notifier: Notifier;
  let hive: Hive;
  let commandLists: FakeCommandLists;

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    commandLists = new FakeCommandLists();
    hub = new EventHub();
    runner = new FakeRunner();
    usageSource = new FakeUsageSource();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role });
    subscriptions = new SubscriptionStore(db);
    usage = new UsageService({ source: usageSource, hub, subscriptions });
    hive = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats,
      commands: commandLists,
    });
    sender = new FakeSender();
    sounds = new FakeSounds();
    presence = new Presence(new FakeMacActivity());
    notifier = new Notifier({ hive, chats, db, hub, sender, sounds, presence, ports: [5173], hivePort: 4317, log: () => {} });
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [0], chats, usage, notifier, presence }).listen(0, "127.0.0.1", () => resolve(s));
    });
    port = (server.address() as AddressInfo).port;
    // The guard needs the real port, which is only known once listening.
    server.close();
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [port, 5173], chats, usage, notifier, presence }).listen(port, "127.0.0.1", () => resolve(s));
    });
  });
  afterEach(() => {
    notifier.close();
    server.close();
    db.close();
  });

  const send = (method: string, path: string, headers: Record<string, string>, body?: string) =>
    new Promise<Reply>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, method, path, headers }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null, headers: res.headers }));
      });
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });

  it("answers its own page", async () => {
    const r = await send("GET", "/api/health", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "ok" });
    expect(r.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers the held plan usage at once, and starts no read (docs/specs/2026-11-29-usage-status.md)", async () => {
    const r = await send("GET", "/api/usage", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      status: "reading", account: null, windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, others: [],
    });
    expect(usageSource.calls).toBe(0);
    // After a read, it answers what that read left.
    await usage.read();
    expect(usageSource.calls).toBe(1);
    const after = await send("GET", "/api/usage", { host: `127.0.0.1:${port}` });
    expect(after.body).toEqual(usage.info());
    expect(after.body.status).toBe("ok");
    expect(after.body.windows.map((w: { label: string; percent: number }) => [w.label, w.percent])).toEqual([
      ["Current session", 16],
      ["Current week (all models)", 2],
    ]);
    expect(usageSource.calls).toBe(1);
  });

  // docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md: Retry all.
  it("answers Retry all with the usage as it now stands, and refuses it from another origin", async () => {
    const r = await send("POST", "/api/usage/retry-all", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body).toEqual(usage.info());
    expect(r.body.limit).toBeNull();
    const foreign = await send("POST", "/api/usage/retry-all", { host: `127.0.0.1:${port}`, origin: "https://example.com" });
    expect(foreign.status).toBe(403);
  });

  // docs/specs/2026-12-06-refresh-usage-now.md: Refresh.
  it("answers Refresh with the usage once the read is applied, after usage.updated, and refuses it from another origin", async () => {
    const sent: unknown[] = [];
    hub.subscribe((e) => {
      if (e.type === "usage.updated") sent.push(e.usage);
    });
    const r = await send("POST", "/api/usage/refresh", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(usageSource.calls).toBe(1);
    expect(sent).toHaveLength(1);
    expect(r.body.status).toBe("ok");
    expect(r.body).toEqual(usage.info());
    const foreign = await send("POST", "/api/usage/refresh", { host: `127.0.0.1:${port}`, origin: "https://example.com" });
    expect(foreign.status).toBe(403);
    expect(usageSource.calls).toBe(1);
  });

  it("answers Refresh with 200 and a failed read when the source throws", async () => {
    usageSource.read = async () => {
      throw new Error("getaddrinfo ENOTFOUND claude.ai");
    };
    const r = await send("POST", "/api/usage/refresh", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("failed");
    expect(r.body.error).toContain("ENOTFOUND");
  });

  // docs/specs/2026-12-06-last-known-usage-per-subscription.md: Forget.
  it("forgets a stored subscription, tells every page, and answers the usage without it", async () => {
    const at = "2026-12-06T13:05:00.000Z";
    subscriptions.put({ organization: "Acme", subscriptionType: "max", email: null }, [], at);
    subscriptions.put({ organization: "FOSS (Corvus)", subscriptionType: "Claude Team", email: "you@example.com" }, [], at);
    const sent: unknown[] = [];
    hub.subscribe((e) => {
      if (e.type === "usage.updated") sent.push(e.usage);
    });
    const r = await send("DELETE", "/api/usage/subscriptions/Acme", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body).toEqual(usage.info());
    expect(r.body.others.map((s: { organization: string }) => s.organization)).toEqual(["FOSS (Corvus)"]);
    expect(sent).toEqual([r.body]);
    const again = await send("DELETE", "/api/usage/subscriptions/Acme", { host: `127.0.0.1:${port}` });
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ error: "No such subscription." });
    expect(sent).toHaveLength(1);
  });

  it("forgets a subscription whose name has spaces, parentheses and a slash, sent URL-encoded", async () => {
    const name = "FOSS (Corvus) / Team";
    subscriptions.put({ organization: name, subscriptionType: null, email: null }, [], "2026-12-06T13:05:00.000Z");
    const r = await send("DELETE", `/api/usage/subscriptions/${encodeURIComponent(name)}`, { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body.others).toEqual([]);
    expect(subscriptions.get(name)).toBeUndefined();
  });

  it("refuses Forget from another origin", async () => {
    subscriptions.put({ organization: "Acme", subscriptionType: "max", email: null }, [], "2026-12-06T13:05:00.000Z");
    const foreign = await send("DELETE", "/api/usage/subscriptions/Acme", { host: `127.0.0.1:${port}`, origin: "https://example.com" });
    expect(foreign.status).toBe(403);
    expect(subscriptions.get("Acme")).toBeDefined();
  });

  it("serves For you", async () => {
    const r = await send("GET", "/api/for-you", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
  });

  // docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md
  it("refuses the tokens of a card that doesn't exist with a 404", async () => {
    const r = await send("GET", "/api/cards/nope/tokens", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: expect.any(String) });
  });

  // docs/specs/2026-12-01-a-card-s-lane-history-with-times.md
  it("refuses the lane history of a card that doesn't exist with a 404", async () => {
    const r = await send("GET", "/api/cards/nope/visits", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: expect.any(String) });
  });

  // docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md
  it("serves the Stats view: this week, no cells and no starts on an empty hive", async () => {
    const r = await send("GET", "/api/stats", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      weeks: [expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)],
      cells: [],
      starts: { tokens: null, tester: null, smallBugs: null, seeder: null },
    });
  });

  it("serves the roles, with the ones still to be written even when roles/ gives none", async () => {
    const r = await send("GET", "/api/roles", { host: `127.0.0.1:${port}` });
    expect(r.status).toBe(200);
    expect(r.body.roles.map((role: { name: string }) => role.name)).toEqual(["manager"]);
  });

  // docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md: plain HTTP that isn't the Mac's own page gets only a
  // redirect to https://, where a Host outside the certificate's names is refused.
  it("answers a foreign Host, as DNS rebinding would send, with only a bodyless redirect to https://", async () => {
    const r = await send("GET", "/api/board?x=1", { host: `evil.example:${port}` });
    expect(r.status).toBe(308);
    expect(r.headers.location).toBe(`https://evil.example:${port}/api/board?x=1`);
    expect(r.body).toBeNull();
  });

  it("refuses a foreign Origin but accepts the dev page's", async () => {
    const json = { host: `127.0.0.1:${port}`, "content-type": "application/json" };
    const foreign = await send("POST", "/api/projects", { ...json, origin: "https://evil.example" }, '{"path":"/"}');
    expect(foreign.status).toBe(403);
    const dev = await send("POST", "/api/projects", { ...json, origin: "http://localhost:5173" }, '{"path":"nope"}');
    expect(dev.status).toBe(400); // past the guard, refused by the hive itself
  });

  // docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md: another hive's page reaches a hive over its
  // Tailscale name only; the Mac's localhost page never answers it, and never sends a CORS header.
  it("refuses another hive's page on localhost, preflight included, with no CORS header", async () => {
    const other = "https://studio.tail4a2b.ts.net:4317";
    const get = await send("GET", "/api/board", { host: `127.0.0.1:${port}`, origin: other });
    expect(get.status).toBe(403);
    expect(get.headers["access-control-allow-origin"]).toBeUndefined();
    const pre = await send("OPTIONS", "/api/images", {
      host: `127.0.0.1:${port}`, origin: other, "access-control-request-method": "POST",
    });
    expect(pre.status).toBe(403);
    expect(pre.headers["access-control-allow-origin"]).toBeUndefined();
    expect(pre.headers["access-control-allow-methods"]).toBeUndefined();
    const own = await send("GET", "/api/board", { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}` });
    expect(own.status).toBe(200);
    expect(own.headers["access-control-allow-origin"]).toBeUndefined();
  });

  // docs/specs/2026-11-29-notifications-when-a-card-needs-you.md
  describe("settings and presence", () => {
    const own = () => ({ host: `127.0.0.1:${port}`, "content-type": "application/json", origin: `http://127.0.0.1:${port}` });

    /** An open /api/events stream, once its first line has arrived. Destroy it to close it. */
    const openStream = (path: string) =>
      new Promise<ReturnType<typeof httpRequest>>((resolve, reject) => {
        const req = httpRequest({ host: "127.0.0.1", port, method: "GET", path, headers: { host: `127.0.0.1:${port}` } }, (res) => {
          res.once("data", () => resolve(req));
        });
        req.on("error", (error) => {
          if ((error as NodeJS.ErrnoException).code !== "ECONNRESET") reject(error);
        });
        req.end();
      });

    it("answers the switches, all on, with macOS default, today's texts, the helper's status and the sounds", async () => {
      const r = await send("GET", "/api/settings", { host: `127.0.0.1:${port}` });
      expect(r.status).toBe(200);
      expect(r.body).toEqual({
        notifications: {
          enabled: true,
          kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
          sound: "default",
          texts: { title: "{project}", subtitle: "{card}", message: "{what}" },
        },
        status: sender.state,
        sounds: ["Basso", "Glass", "Hero", "Tink"],
        phone: {
          notifications: {
            enabled: true,
            kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
          },
          status: { since: null, endpointHash: null, lastSentAt: null, lastFailure: null, ended: null },
          publicKey: expect.stringMatching(/^[A-Za-z0-9_-]{87}$/),
        },
        quiet: { on: true, idleMinutes: 3 },
      });
    });

    // docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, The setting.
    it("saves Stay quiet apart from both devices, refuses a bad one, and a mixed patch with a bad quiet saves nothing", async () => {
      const r = await send("PATCH", "/api/settings", own(), JSON.stringify({ quiet: { idleMinutes: 5 } }));
      expect(r.status).toBe(200);
      expect(r.body.quiet).toEqual({ on: true, idleMinutes: 5 });
      for (const bad of [{ quiet: { idleMinutes: 0 } }, { quiet: { on: "no" } }, { notifications: { quietInFront: false } }, { phone: { quietInFront: false } }]) {
        const refused = await send("PATCH", "/api/settings", own(), JSON.stringify(bad));
        expect(refused.status, JSON.stringify(bad)).toBe(400);
      }
      const mixed = await send("PATCH", "/api/settings", own(),
        JSON.stringify({ notifications: { enabled: false }, phone: { enabled: false }, quiet: { idleMinutes: 0 } }));
      expect(mixed.status).toBe(400);
      const after = (await send("GET", "/api/settings", { host: `127.0.0.1:${port}` })).body;
      expect(after.quiet).toEqual({ on: true, idleMinutes: 5 });
      expect(after.notifications.enabled).toBe(true);
      expect(after.phone.notifications.enabled).toBe(true);
    });

    it("saves the iPhone's switches apart from the Mac's, checked the same way, and either may be left out", async () => {
      const r = await send("PATCH", "/api/settings", own(), JSON.stringify({ phone: { kinds: { questions: false } } }));
      expect(r.status).toBe(200);
      expect(r.body.phone.notifications).toMatchObject({ enabled: true, kinds: { questions: false, stuck: true } });
      expect(r.body.phone.notifications).not.toHaveProperty("quietInFront");
      expect(r.body.notifications.kinds.questions).toBe(true);
      const both = await send("PATCH", "/api/settings", own(), JSON.stringify({ notifications: { enabled: false }, phone: { enabled: false } }));
      expect(both.body.notifications.enabled).toBe(false);
      expect(both.body.phone.notifications.enabled).toBe(false);
      for (const bad of [{ phone: { sound: "Glass" } }, { phone: { kinds: { nope: true } } }, { phone: { enabled: "yes" } }, {}]) {
        const refused = await send("PATCH", "/api/settings", own(), JSON.stringify(bad));
        expect(refused.status, JSON.stringify(bad)).toBe(400);
      }
      // A refused patch saves neither half.
      const mixed = await send("PATCH", "/api/settings", own(), JSON.stringify({ notifications: { enabled: true }, phone: { enabled: 1 } }));
      expect(mixed.status).toBe(400);
      expect((await send("GET", "/api/settings", { host: `127.0.0.1:${port}` })).body.notifications.enabled).toBe(false);
    });

    it("refuses an iPhone subscription from the Mac's page with 403", async () => {
      const push = fakePushService();
      const r = await send("PUT", "/api/phone/subscription", own(), JSON.stringify(push.subscription()));
      expect(r).toMatchObject({ status: 403, body: { error: "Only the hive's app on your iPhone turns its notifications on." } });
      expect((await send("GET", "/api/settings", { host: `127.0.0.1:${port}` })).body.phone.status.since).toBeNull();
    });

    it("answers the iPhone's test without a subscription: no iPhone has turned notifications on yet", async () => {
      const r = await send("POST", "/api/settings/phone/test", own());
      expect(r).toMatchObject({ status: 200, body: { ok: false, message: "No iPhone has turned notifications on yet." } });
    });

    it("serves the sound that will actually play: a stored name missing from the folder as macOS default", async () => {
      db.setSetting("notifications", { sound: "Submarine" });
      const r = await send("GET", "/api/settings", { host: `127.0.0.1:${port}` });
      expect(r.body.notifications.sound).toBe("default");
    });

    it("saves a patch and sends settings.updated, and refuses a value that isn't a boolean", async () => {
      const seen: unknown[] = [];
      hub.subscribe((e) => seen.push(e));
      const r = await send("PATCH", "/api/settings", own(), JSON.stringify({ notifications: { kinds: { stuck: false } } }));
      expect(r.status).toBe(200);
      expect(r.body.notifications.kinds.stuck).toBe(false);
      expect(seen).toEqual([{ type: "settings.updated", settings: r.body }]);
      const bad = await send("PATCH", "/api/settings", own(), JSON.stringify({ notifications: { sound: "loud" } }));
      expect(bad).toMatchObject({ status: 400, body: { error: "sound must be none, default or the name of a macOS sound." } });
      expect((await send("GET", "/api/settings", { host: `127.0.0.1:${port}` })).body.notifications.sound).toBe("default");
      const glass = await send("PATCH", "/api/settings", own(), JSON.stringify({
        notifications: { sound: "Glass", texts: { title: "{project} · {lane}" } },
      }));
      expect(glass.body.notifications).toMatchObject({
        sound: "Glass", texts: { title: "{project} · {lane}", subtitle: "{card}", message: "{what}" },
      });
    });

    it("sends a test notification and answers with its outcome", async () => {
      const ok = await send("POST", "/api/settings/test", own());
      expect(ok).toMatchObject({ status: 200, body: { ok: true } });
      expect(sender.sent[0]).toMatchObject({ subtitle: "Adjustable printer font size", open: "http://127.0.0.1:4317/settings" });
      sender.next = { ok: false, message: "Notifications are turned off for this application." };
      const failed = await send("POST", "/api/settings/test", own());
      expect(failed.body).toEqual({ ok: false, message: "Notifications are turned off for this application." });
    });

    it("plays a listed sound, refuses macOS default with 400, and refuses a foreign Origin", async () => {
      const played = await send("POST", "/api/settings/sound", own(), JSON.stringify({ sound: "Glass" }));
      expect(played).toMatchObject({ status: 200, body: { ok: true } });
      expect(sounds.played).toEqual(["Glass"]);
      const byDefault = await send("POST", "/api/settings/sound", own(), JSON.stringify({ sound: "default" }));
      expect(byDefault.status).toBe(400);
      const foreign = await send("POST", "/api/settings/sound", { ...own(), origin: "https://evil.example" },
        JSON.stringify({ sound: "Glass" }));
      expect(foreign.status).toBe(403);
      expect(sounds.played).toEqual(["Glass"]);
    });

    it("refuses a presence report from a foreign Origin, and one that isn't a tab and a boolean", async () => {
      const body = JSON.stringify({ tab: "t1", inFront: true });
      const foreign = await send("POST", "/api/presence", { ...own(), origin: "https://evil.example" }, body);
      expect(foreign.status).toBe(403);
      for (const bad of [{ tab: "t1" }, { tab: "", inFront: true }, { tab: 3, inFront: true }, { tab: "t1", inFront: "yes" }]) {
        expect((await send("POST", "/api/presence", own(), JSON.stringify(bad))).status).toBe(400);
      }
      expect(db.getSetting("pageOrigin")).toBeUndefined();
    });

    it("saves the page's origin, and counts a tab in front only while its event stream is open", async () => {
      const body = JSON.stringify({ tab: "t1", inFront: true });
      // No stream yet: accepted, and changes nothing but the origin.
      expect((await send("POST", "/api/presence", own(), body)).status).toBe(200);
      expect(presence.anyInFront()).toBe(false);
      expect(db.getSetting("pageOrigin")).toBe(`http://127.0.0.1:${port}`);

      const stream = await openStream("/api/events?tab=t1");
      expect((await send("POST", "/api/presence", own(), body)).status).toBe(200);
      expect(presence.anyInFront()).toBe(true);

      stream.destroy();
      const start = Date.now();
      while (presence.anyInFront() && Date.now() - start < 2000) await new Promise((r) => setTimeout(r, 10));
      expect(presence.anyInFront()).toBe(false);
    });

    it("keeps a stream with no tab working as before", async () => {
      const stream = await openStream("/api/events");
      expect(presence.anyInFront()).toBe(false);
      stream.destroy();
    });

    it("refuses an app that isn't a boolean in a presence report", async () => {
      const r = await send("POST", "/api/presence", own(), JSON.stringify({ tab: "t1", inFront: true, app: "yes" }));
      expect(r.status).toBe(400);
    });
  });

  // docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md
  describe("folders for a project", () => {
    let dir: string;
    beforeEach(() => {
      dir = realpathSync(mkdtempSync(join(tmpdir(), "hive-api-folders-")));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("completes a typed path with folder names only, behind the guard", async () => {
      mkdirSync(join(dir, "src"));
      writeFileSync(join(dir, "secret.txt"), "x");
      const path = `/api/folders?path=${encodeURIComponent(`${dir}/`)}`;
      const r = await send("GET", path, { host: `127.0.0.1:${port}` });
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ folders: [{ name: "src", value: `${dir}/src/` }], more: 0 });
      expect((await send("GET", path, { host: `evil.example:${port}` })).status).toBe(308);
    });

    it("answers 200 { missing } for a project path that doesn't exist", async () => {
      const missing = join(dir, "new");
      const json = { host: `127.0.0.1:${port}`, "content-type": "application/json" };
      const r = await send("POST", "/api/projects", json, JSON.stringify({ path: missing }));
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ missing });
    });
  });

  // docs/specs/2026-12-14-reference-files-with-and-autocomplete.md
  describe("files for a box", () => {
    let repo: TempRepo;
    const own = () => ({ host: `127.0.0.1:${port}` });
    const card = (id: string, lane: "ideas" | "refine", worktreePath: string | null) =>
      db.insertCard({
        id, projectId: "p1", title: id, ideaTitle: id, ideaText: "x", lane, state: "needs-you",
        branch: worktreePath ? `hive/${id}` : null, worktreePath, brief: null, moveError: null, specPath: null,
        reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
        feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false,
      });
    beforeEach(() => {
      repo = makeRepo();
      db.insertProject({ id: "p1", name: "repo", path: repo.root, trustWarning: false, color: "blue", notify: true });
    });
    afterEach(() => repo.cleanup());

    it("answers a card in Refine from its worktree, new untracked files included", async () => {
      const wt = await git.createCardWorktree(repo.root, "font");
      mkdirSync(join(wt.worktreePath, "docs/specs"), { recursive: true });
      writeFileSync(join(wt.worktreePath, "docs/specs/new-spec.md"), "# spec\n");
      card("c1", "refine", wt.worktreePath);
      const r = await send("GET", "/api/cards/c1/files?q=new-spec", own());
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ from: "worktree", projectName: "repo", more: 0 });
      expect(r.body.entries[0]).toEqual({ path: "docs/specs/new-spec.md", folder: false, hit: [0, 8] });
    });

    it("answers a card in Ideas from the project's main, leaving out a file only in the checkout", async () => {
      writeFileSync(join(repo.root, "draft.txt"), "x");
      card("c2", "ideas", null);
      const r = await send("GET", "/api/cards/c2/files?q=", own());
      expect(r.body.from).toBe("base");
      expect(r.body.entries.map((e: any) => e.path)).toEqual(["app.txt"]);
      expect((await send("GET", "/api/cards/c2/files?q=draft", own())).body.entries).toEqual([]);
    });

    it("lists a project's checkout, folders first, and leaves out what git ignores", async () => {
      mkdirSync(join(repo.root, "node_modules"));
      writeFileSync(join(repo.root, "node_modules/x"), "x");
      writeFileSync(join(repo.root, ".env"), "SECRET=1");
      writeFileSync(join(repo.root, ".gitignore"), "node_modules/\n.env\n");
      mkdirSync(join(repo.root, "src"));
      writeFileSync(join(repo.root, "src/a.ts"), "x");
      const top = await send("GET", "/api/projects/p1/files?from=checkout&q=", own());
      expect(top.status).toBe(200);
      expect(top.body.from).toBe("checkout");
      expect(top.body.entries.map((e: any) => e.path)).toEqual(["src/", ".gitignore", "app.txt"]);
      expect(top.body.entries[0]).toEqual({ path: "src/", folder: true, hit: null });
      for (const q of ["node_mod", ".env"]) {
        expect((await send("GET", `/api/projects/p1/files?from=checkout&q=${q}`, own())).body.entries).toEqual([]);
      }
    });

    it("refuses a bad from and a q that isn't one string", async () => {
      card("c2", "ideas", null);
      expect((await send("GET", "/api/projects/p1/files?from=worktree&q=", own())).status).toBe(400);
      expect((await send("GET", "/api/projects/p1/files?q=", own())).status).toBe(400);
      expect((await send("GET", "/api/projects/p1/files?from=base&q=a&q=b", own())).status).toBe(400);
      expect((await send("GET", "/api/cards/c2/files?q=a&q=b", own())).status).toBe(400);
    });

    it("answers 404 for an unknown card or project, and for a card being deleted or a project being removed", async () => {
      card("c2", "ideas", null);
      expect((await send("GET", "/api/cards/nope/files?q=", own())).status).toBe(404);
      expect((await send("GET", "/api/projects/nope/files?from=base&q=", own())).status).toBe(404);
      (hive as unknown as { deleting: Set<string> }).deleting.add("c2");
      expect(await send("GET", "/api/cards/c2/files?q=", own())).toMatchObject({ status: 404, body: { error: "No such card." } });
      (hive as unknown as { removingProjects: Set<string> }).removingProjects.add("p1");
      expect(await send("GET", "/api/projects/p1/files?from=base&q=", own())).toMatchObject({
        status: 404, body: { error: "No such project." },
      });
    });
  });

  // docs/specs/2026-12-14-commands-in-all-chats.md, The list read
  describe("commands for a box", () => {
    const own = () => ({ host: `127.0.0.1:${port}` });
    const command = { name: "compact", description: "Compact", argumentHint: "", aliases: [], builtin: true };
    const card = (id: string, worktreePath: string | null) =>
      db.insertCard({
        id, projectId: "p1", title: id, ideaTitle: id, ideaText: "x", lane: "refine", state: "needs-you",
        branch: worktreePath ? `hive/${id}` : null, worktreePath, brief: null, moveError: null, specPath: null,
        reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
        feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false,
      });
    beforeEach(() => {
      db.insertProject({ id: "p1", name: "repo", path: "/nowhere/repo", trustWarning: false, color: "blue", notify: true });
      commandLists.set("/nowhere/repo/.claude/worktrees/c1", [command]);
      commandLists.set("/nowhere/repo", [command]);
    });

    it("lists a card's worktree, and answers [] without reading when it has none", async () => {
      card("c1", "/nowhere/repo/.claude/worktrees/c1");
      card("c2", null);
      expect(await send("GET", "/api/cards/c1/commands", own())).toMatchObject({ status: 200, body: { commands: [command] } });
      expect(commandLists.reads).toEqual(["/nowhere/repo/.claude/worktrees/c1"]);
      expect(await send("GET", "/api/cards/c2/commands", own())).toMatchObject({ status: 200, body: { commands: [] } });
      expect(commandLists.reads).toHaveLength(1);
    });

    it("answers 404 for an unknown or binned card", async () => {
      card("c1", "/nowhere/repo/.claude/worktrees/c1");
      expect((await send("GET", "/api/cards/nope/commands", own())).status).toBe(404);
      await send("DELETE", "/api/cards/c1", own());
      expect(await send("GET", "/api/cards/c1/commands", own())).toMatchObject({ status: 404, body: { error: "This card is in the bin." } });
      expect(commandLists.reads).toEqual([]);
    });

    it("answers 404 for a card whose project is being removed, reading nothing", async () => {
      card("c1", "/nowhere/repo/.claude/worktrees/c1");
      (hive as unknown as { removingProjects: Set<string> }).removingProjects.add("p1");
      expect(await send("GET", "/api/cards/c1/commands", own())).toMatchObject({ status: 404, body: { error: "No such project." } });
      expect(commandLists.reads).toEqual([]);
    });

    it("lists a project's checkout, and answers 404 for an unknown project or one being removed", async () => {
      expect(await send("GET", "/api/projects/p1/commands", own())).toMatchObject({ status: 200, body: { commands: [command] } });
      expect(commandLists.reads).toEqual(["/nowhere/repo"]);
      expect((await send("GET", "/api/projects/nope/commands", own())).status).toBe(404);
      (hive as unknown as { removingProjects: Set<string> }).removingProjects.add("p1");
      expect(await send("GET", "/api/projects/p1/commands", own())).toMatchObject({ status: 404, body: { error: "No such project." } });
      expect(commandLists.reads).toHaveLength(1);
    });
  });

  // docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The route.
  describe("readable cards for a box", () => {
    const own = () => ({ host: `127.0.0.1:${port}` });
    const card = (id: string, lane: Lane, projectId = "p1") =>
      db.insertCard({
        id, projectId, title: `Title ${id}`, ideaTitle: id, ideaText: "x", lane, state: "needs-you",
        branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
        reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
        feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false,
      });
    const at = (iso: string) => vi.setSystemTime(new Date(iso));
    const ids = (r: { body: unknown }) => (r.body as { cards: { id: string }[] }).cards.map((c) => c.id);
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      db.insertProject({ id: "p1", name: "repo", path: "/nowhere/repo", trustWarning: false, color: "blue", notify: true });
      db.insertProject({ id: "p2", name: "other", path: "/nowhere/other", trustWarning: false, color: "green", notify: true });
      // done1 is the oldest card but landed after idea1, so dates disagree with board order.
      at("2026-12-01T10:00:00.000Z"); card("done1", "done");
      at("2026-12-02T10:00:00.000Z"); card("build1", "build");
      at("2026-12-03T10:00:00.000Z"); card("asking", "refine");
      at("2026-12-04T10:00:00.000Z"); card("idea1", "ideas");
      at("2026-12-05T10:00:00.000Z"); card("binned", "plan");
      at("2026-12-06T10:00:00.000Z"); card("idea2", "ideas");
      at("2026-12-06T11:00:00.000Z"); card("elsewhere", "build", "p2");
      db.addEvent("done1", "landed", { commit: "a" }, "ev-d1", "2026-12-05T12:00:00.000Z");
    });
    afterEach(() => vi.useRealTimers());

    it("leaves the asking card out, keeps Done, drops the bin, newest first by date across lanes", async () => {
      await send("DELETE", "/api/cards/binned", own());
      expect(await send("GET", "/api/cards/asking/readable-cards", own())).toMatchObject({
        status: 200,
        body: {
          cards: [
            { id: "idea2", title: "Title idea2", lane: "ideas", at: "2026-12-06T10:00:00.000Z" },
            { id: "done1", title: "Title done1", lane: "done", at: "2026-12-05T12:00:00.000Z" },
            { id: "idea1", title: "Title idea1", lane: "ideas", at: "2026-12-04T10:00:00.000Z" },
            { id: "build1", title: "Title build1", lane: "build", at: "2026-12-02T10:00:00.000Z" },
          ],
        },
      });
    });

    it("lists every card of a project, newest first", async () => {
      const r = await send("GET", "/api/projects/p1/readable-cards", own());
      expect(r.status).toBe(200);
      expect(ids(r)).toEqual(["idea2", "done1", "binned", "idea1", "asking", "build1"]);
    });

    it("dates a Done card by its last landing, and falls back to its creation time without one", async () => {
      db.addEvent("done1", "landed", { commit: "b" }, "ev-d1b", "2026-12-07T08:00:00.000Z");
      at("2026-12-03T12:00:00.000Z"); card("done2", "done");
      const r = await send("GET", "/api/projects/p1/readable-cards", own());
      const cards = (r.body as { cards: { id: string; at: string }[] }).cards;
      expect(cards.find((c) => c.id === "done1")!.at).toBe("2026-12-07T08:00:00.000Z");
      expect(cards.find((c) => c.id === "done2")!.at).toBe("2026-12-03T12:00:00.000Z");
      expect(cards.find((c) => c.id === "idea1")!.at).toBe(db.getCard("idea1")!.createdAt);
      expect(ids(r)[0]).toBe("done1");
    });

    it("keeps board order for cards with equal times", async () => {
      at("2026-12-20T00:00:00.000Z");
      card("tie-build", "build");
      card("tie-idea", "ideas");
      card("tie-spec", "spec");
      const r = await send("GET", "/api/projects/p1/readable-cards", own());
      expect(ids(r).slice(0, 3)).toEqual(["tie-idea", "tie-spec", "tie-build"]);
    });

    it("leaves list_cards' text in board order, whatever the route's date order", () => {
      const text = (hive as unknown as { cardList(p: string, f: { cardId: string }): string }).cardList("p1", { cardId: "asking" });
      const order = ["idea1", "idea2", "build1", "done1"].map((id) => text.indexOf(id));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it("answers 404 for an unknown card, a card in the bin, an unknown project and a project being removed", async () => {
      expect(await send("GET", "/api/cards/nope/readable-cards", own())).toMatchObject({ status: 404 });
      await send("DELETE", "/api/cards/binned", own());
      expect(await send("GET", "/api/cards/binned/readable-cards", own()))
        .toMatchObject({ status: 404, body: { error: "This card is in the bin." } });
      expect(await send("GET", "/api/projects/nope/readable-cards", own()))
        .toMatchObject({ status: 404, body: { error: "No such project." } });
      (hive as unknown as { removingProjects: Set<string> }).removingProjects.add("p1");
      expect(await send("GET", "/api/projects/p1/readable-cards", own()))
        .toMatchObject({ status: 404, body: { error: "No such project." } });
      expect(await send("GET", "/api/cards/asking/readable-cards", own()))
        .toMatchObject({ status: 404, body: { error: "No such project." } });
    });

    it("answers No such card for a hidden card, from Hive itself", () => {
      expect(() => hive.readableCards({ cardId: "nope" })).toThrow(expect.objectContaining({ status: 404, message: "No such card." }));
    });
  });

  it("keeps a card's createdAt through updates, a lane change and Park", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      db.insertProject({ id: "pc", name: "repo", path: "/nowhere/repo", trustWarning: false, color: "blue", notify: true });
      vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
      db.insertCard({
        id: "c1", projectId: "pc", title: "T", ideaTitle: "T", ideaText: "x", lane: "ideas", state: "needs-you",
        branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
        reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
        feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false,
      });
      expect(db.getCard("c1")!.createdAt).toBe("2026-12-01T10:00:00.000Z");
      vi.setSystemTime(new Date("2026-12-09T10:00:00.000Z"));
      db.updateCard("c1", { title: "New" });
      db.updateCard("c1", { lane: "refine", state: "working" });
      db.updateCard("c1", { lane: "ideas", parkedAt: "2026-12-09T10:00:00.000Z" });
      expect(db.getCard("c1")).toMatchObject({ createdAt: "2026-12-01T10:00:00.000Z", title: "New", lane: "ideas" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a body that isn't JSON", async () => {
    const r = await send("POST", "/api/cards", { host: `127.0.0.1:${port}`, "content-type": "text/plain" }, "hi");
    expect(r.status).toBe(415);
  });

  it("accepts a POST without a body", async () => {
    const r = await send("POST", "/api/cards/nope/stop", { host: `localhost:${port}` });
    expect(r.status).toBe(404);
  });

  it("takes a card out of the Land on main queue, refusing one that isn't queued (docs/specs/2026-11-29-queue-land-on-main.md)", async () => {
    db.insertProject({ id: "p1", name: "repo", path: tmpdir(), trustWarning: false, color: "blue", notify: true });
    db.insertCard({
      id: "c1", projectId: "p1", title: "Font", ideaTitle: "Font", ideaText: "x", lane: "ship", state: "needs-you",
      branch: "hive/font-1", worktreePath: tmpdir(), brief: null, moveError: null, specPath: null, reviewedSpecHash: null,
      reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null, feedback: null,
      appStopped: false, landing: null, landed: null, shipAfterCheck: false,
    });
    const r = await send("POST", "/api/cards/c1/leave-queue", { host: `127.0.0.1:${port}` });
    expect(r).toMatchObject({ status: 409, body: { error: "The card isn't queued." } });
    db.updateCard("c1", { queueTicket: 1, state: "working" });
    const left = await send("POST", "/api/cards/c1/leave-queue", { host: `127.0.0.1:${port}` });
    expect(left).toMatchObject({ status: 200, body: { id: "c1", state: "needs-you", queuePlace: null } });
  });

  it("bins a card on Delete, answers 404 in the bin's words, and serves the bin's routes (docs/specs/2026-12-14-bin-for-deleted-cards.md)", async () => {
    db.insertProject({ id: "p1", name: "repo", path: tmpdir(), trustWarning: false, color: "blue", notify: true });
    for (const [id, title] of [["c1", "Font"], ["c2", "Colors"]] as const) {
      db.insertCard({
        id, projectId: "p1", title, ideaTitle: title, ideaText: "x", lane: "ideas", state: "needs-you",
        branch: null, worktreePath: null, brief: null, moveError: null, specPath: null, reviewedSpecHash: null,
        reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null, feedback: null,
        appStopped: false, landing: null, landed: null, shipAfterCheck: false,
      });
    }
    const host = { host: `127.0.0.1:${port}` };
    const deleted = await send("DELETE", "/api/cards/c1", host);
    expect(deleted).toMatchObject({
      status: 200,
      body: { entry: { card: { id: "c1", projectId: "p1", title: "Font", lane: "ideas", branch: null }, stopped: [], ideas: [] } },
    });
    expect(Date.parse(deleted.body.entry.goesAt) - Date.parse(deleted.body.entry.binnedAt)).toBe(3_600_000);
    expect(await send("GET", "/api/cards/c1", host)).toMatchObject({ status: 404, body: { error: "This card is in the bin." } });
    expect(await send("GET", "/api/bin", host)).toMatchObject({ status: 200, body: [deleted.body.entry] });

    const restored = await send("POST", "/api/bin/c1/restore", host);
    expect(restored).toMatchObject({ status: 200, body: { restored: [{ id: "c1", lane: "ideas" }] } });
    expect((await send("GET", "/api/cards/c1", host)).status).toBe(200);
    expect(await send("POST", "/api/bin/c1/restore", host)).toMatchObject({ status: 404, body: { error: "It's gone for good." } });

    await send("DELETE", "/api/cards/c1", host);
    expect(await send("DELETE", "/api/bin/c1", host)).toMatchObject({ status: 200, body: { left: [] } });
    expect(db.getCard("c1", { binned: true })).toBeUndefined();
    await send("DELETE", "/api/cards/c2", host);
    expect(await send("DELETE", "/api/bin", host)).toMatchObject({ status: 200, body: { left: [] } });
    expect(await send("GET", "/api/bin", host)).toMatchObject({ status: 200, body: [] });
    expect(await send("GET", "/api/cards/c2", host)).toMatchObject({ status: 404, body: { error: "No such card." } });
  });

  it("refuses a chat message while the idea is drafting, and an unknown chat (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md)", async () => {
    db.insertProject({ id: "p1", name: "repo", path: tmpdir(), trustWarning: false, color: "blue", notify: true });
    const json = { host: `127.0.0.1:${port}`, "content-type": "application/json" };
    const made = await send("POST", "/api/projects/p1/chats", json, '{"text":"How do cards move?"}');
    expect(made.status).toBe(200);
    const chatId = made.body.id as string;
    runner.last.handlers.onTextBlock("Through moves.ts.");
    await runner.last.end();

    expect((await send("POST", `/api/chats/${chatId}/draft`, { host: `127.0.0.1:${port}` })).status).toBe(200);
    const refused = await send("POST", `/api/chats/${chatId}/messages`, json, '{"text":"And then?"}');
    expect(refused).toMatchObject({ status: 409, body: { error: "Claude is drafting the idea" } });

    const unknown = await send("GET", "/api/chats/nope", { host: `127.0.0.1:${port}` });
    expect(unknown).toMatchObject({ status: 404, body: { error: "No such chat." } });
  });
});

describe("a card's mockup, served (docs/specs/2026-11-28-mockup-lane-and-designer-role.md, Serving the pages)", () => {
  let server: Server;
  let port: number;
  let db: HiveDb;
  let base: string;
  let dir: string;
  let notifier: Notifier;
  const cardId = "card-1";

  beforeEach(async () => {
    // Every worktree sits under <repo>/.claude/worktrees/: a dot-folder that sendFile refuses unless it's the root.
    base = mkdtempSync(join(tmpdir(), "hive-mockup-"));
    const worktree = join(base, "repo", ".claude", "worktrees", "font-1");
    dir = join(worktree, "docs", "mockups", "font-1");
    mkdirSync(join(dir, "js"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "<!doctype html><script type=module src=js/app.js></script><h1>v1</h1>");
    writeFileSync(join(dir, "js", "app.js"), "document.body.append('ran');");
    writeFileSync(join(dir, ".secret"), "hidden");
    writeFileSync(join(worktree, "app.txt"), "outside the folder");
    symlinkSync(join(worktree, "app.txt"), join(dir, "escape.html"));

    db = new HiveDb(":memory:");
    db.insertProject({ id: "p1", name: "repo", path: join(base, "repo"), trustWarning: false, color: "blue", notify: true });
    db.insertCard({
      id: cardId, projectId: "p1", title: "Font", ideaTitle: "Font", ideaText: "x", lane: "mockup", state: "needs-you",
      branch: "hive/font-1", worktreePath: worktree, brief: null, moveError: null, specPath: null, reviewedSpecHash: null,
      reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null, feedback: null,
      appStopped: false, landing: null, landed: null, shipAfterCheck: false,
    });
    db.updateCard(cardId, {
      mockup: { folder: "docs/mockups/font-1", current: { kind: "pages", page: "docs/mockups/font-1/index.html" }, kept: null },
    });
    const hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    const hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    const presence = new Presence(new FakeMacActivity());
    notifier = new Notifier({ hive, chats, db, hub, sender: new FakeSender(), sounds: new FakeSounds(), presence, ports: [], hivePort: 4317, log: () => {} });
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [0], chats, usage, notifier, presence }).listen(0, "127.0.0.1", () => resolve(s));
    });
    port = (server.address() as AddressInfo).port;
    server.close();
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [port], chats, usage, notifier, presence }).listen(port, "127.0.0.1", () => resolve(s));
    });
  });
  afterEach(() => {
    notifier.close();
    server.close();
    db.close();
    rmSync(base, { recursive: true, force: true });
  });

  /** A GET with the raw text back, since a mockup file isn't JSON. */
  const get = (path: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; text: string; headers: Record<string, unknown> }>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, method: "GET", path, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, text, headers: res.headers }));
      });
      req.on("error", reject);
      req.end();
    });
  const url = (file: string) => `/api/cards/${cardId}/mockup/${file}`;

  it("sends a page sandboxed, with CORS for its own files, and never cached", async () => {
    const r = await get(url("index.html"));
    expect(r.status).toBe(200);
    expect(r.text).toContain("<h1>v1</h1>");
    expect(r.headers["content-type"]).toMatch(/^text\/html/);
    expect(r.headers["content-security-policy"]).toBe("sandbox allow-scripts allow-forms allow-popups allow-modals");
    expect(r.headers["access-control-allow-origin"]).toBe("*");
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  it("shows the designer's latest edit on the next request", async () => {
    await get(url("index.html"));
    writeFileSync(join(dir, "index.html"), "<h1>v2</h1>");
    expect((await get(url("index.html"))).text).toBe("<h1>v2</h1>");
  });

  it("lets the sandboxed page's own requests through with Origin: null, and refuses other sites", async () => {
    const script = await get(url("js/app.js"), { origin: "null" });
    expect(script.status).toBe(200);
    expect(script.headers["content-type"]).toMatch(/javascript/);
    expect((await get(url("js/app.js"), { origin: "https://example.com" })).status).toBe(403);
    // Origin: null reaches nothing but the mockup's files.
    expect((await get("/api/board", { origin: "null" })).status).toBe(403);
    expect((await get(`/api/cards/${cardId}`, { origin: "null" })).status).toBe(403);
  });

  it("answers 404 for a dotfile, a way out of the folder, a missing file, a folder and an unknown card", async () => {
    for (const path of [
      url(".secret"), url("%2E%2E/%2E%2E/%2E%2E/app.txt"), url("js/%2E%2E/%2E%2E/%2E%2E/%2E%2E/app.txt"), url("escape.html"),
      url("missing.html"), url("js"), "/api/cards/nope/mockup/index.html",
    ]) {
      const r = await get(path);
      expect([path, r.status]).toEqual([path, 404]);
      expect(r.text).not.toContain("outside the folder");
      expect(r.text).not.toContain("hidden");
    }
  });
});

describe("the projects endpoints (docs/specs/2026-11-28-project-colors-on-a-new-projects-page.md)", () => {
  let server: Server;
  let port: number;
  let db: HiveDb;
  let hive: Hive;
  let notifier: Notifier;

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p1", name: "flux", path: "/nowhere/flux", trustWarning: false, color: "blue", notify: true });
    db.insertProject({ id: "p2", name: "hive", path: "/nowhere/hive", trustWarning: false, color: "orange", notify: true });
    const hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    const presence = new Presence(new FakeMacActivity());
    notifier = new Notifier({ hive, chats, db, hub, sender: new FakeSender(), sounds: new FakeSounds(), presence, ports: [], hivePort: 4317, log: () => {} });
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [0], chats, usage, notifier, presence }).listen(0, "127.0.0.1", () => resolve(s));
    });
    port = (server.address() as AddressInfo).port;
    server.close();
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [port], chats, usage, notifier, presence }).listen(port, "127.0.0.1", () => resolve(s));
    });
  });
  afterEach(() => {
    notifier.close();
    server.close();
    db.close();
  });

  const send = (method: string, path: string, body?: unknown) =>
    new Promise<Reply>((resolve, reject) => {
      const headers: Record<string, string> = { host: `127.0.0.1:${port}` };
      if (body !== undefined) headers["content-type"] = "application/json";
      const req = httpRequest({ host: "127.0.0.1", port, method, path, headers }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null, headers: res.headers }));
      });
      req.on("error", reject);
      if (body !== undefined) req.write(JSON.stringify(body));
      req.end();
    });

  it("lists the projects in board order, with their colors", async () => {
    const r = await send("GET", "/api/projects");
    expect(r.status).toBe(200);
    expect(r.body.projects.map((p: { name: string; color: string }) => [p.name, p.color])).toEqual([["flux", "blue"], ["hive", "orange"]]);
  });

  it("reorders the projects with PUT /api/projects/order, and the list and the board follow", async () => {
    db.insertProject({ id: "p3", name: "third", path: "/nowhere/third", trustWarning: false, color: "green", notify: true });
    const names = (b: { projects: { id: string }[] }) => b.projects.map((p) => p.id);
    const put = await send("PUT", "/api/projects/order", { projectIds: ["p3", "p1", "p2"] });
    expect(put.status).toBe(200);
    expect(names(put.body)).toEqual(["p3", "p1", "p2"]);
    expect(names((await send("GET", "/api/projects")).body)).toEqual(["p3", "p1", "p2"]);
    expect(names((await send("GET", "/api/board")).body)).toEqual(["p3", "p1", "p2"]);
  });

  it("keeps a hidden project in its place, and skips unknown ids", async () => {
    db.insertProject({ id: "p3", name: "third", path: "/nowhere/third", trustWarning: false, color: "green", notify: true });
    const put = await send("PUT", "/api/projects/order", { projectIds: ["p3", "p1"] });
    expect(put.body.projects.map((p: { id: string }) => p.id)).toEqual(["p3", "p2", "p1"]);
    const unknown = await send("PUT", "/api/projects/order", { projectIds: ["nope", "p1", "p3"] });
    expect(unknown.status).toBe(200);
    expect(unknown.body.projects.map((p: { id: string }) => p.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("answers 400 for a missing body, a non-array, non-strings and duplicates", async () => {
    expect((await send("PUT", "/api/projects/order")).status).toBe(400);
    expect((await send("PUT", "/api/projects/order", {})).status).toBe(400);
    expect((await send("PUT", "/api/projects/order", { projectIds: "p1" })).status).toBe(400);
    expect((await send("PUT", "/api/projects/order", { projectIds: [1, 2] })).status).toBe(400);
    const dup = await send("PUT", "/api/projects/order", { projectIds: ["p1", "p1"] });
    expect(dup).toMatchObject({ status: 400, body: { error: "projectIds must be a list of distinct project ids." } });
  });

  it("switches a project's notifications, and answers 400 for a notify that isn't a boolean", async () => {
    const ok = await send("PATCH", "/api/projects/p1", { notify: false });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      id: "p1", name: "flux", path: "/nowhere/flux", trustWarning: false, color: "blue", notify: false, notifyPhone: true,
      icon: null,
    });
    expect((await send("GET", "/api/projects")).body.projects[0].notify).toBe(false);
    const bad = await send("PATCH", "/api/projects/p1", { notify: "no" });
    expect(bad).toMatchObject({ status: 400, body: { error: "notify must be true or false." } });
    expect((await send("PATCH", "/api/projects/p1", {})).status).toBe(400);
  });

  it("switches a project's iPhone notifications apart from the Mac's", async () => {
    const ok = await send("PATCH", "/api/projects/p1", { notifyPhone: false });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ id: "p1", notify: true, notifyPhone: false });
    expect((await send("GET", "/api/projects")).body.projects[0]).toMatchObject({ notify: true, notifyPhone: false });
    const bad = await send("PATCH", "/api/projects/p1", { notifyPhone: "no" });
    expect(bad).toMatchObject({ status: 400, body: { error: "notifyPhone must be true or false." } });
  });

  it("changes a color, and answers 400 and 404 with the spec's messages", async () => {
    const ok = await send("PATCH", "/api/projects/p1", { color: "orange" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ id: "p1", color: "orange" });
    const bad = await send("PATCH", "/api/projects/p1", { color: "crimson" });
    expect(bad).toMatchObject({ status: 400, body: { error: "Pick one of the palette's colors." } });
    const missing = await send("PATCH", "/api/projects/nope", { color: "green" });
    expect(missing).toMatchObject({ status: 404, body: { error: "No such project." } });
  });

  // docs/specs/2026-12-15-icons-for-projects.md, Storage and API.
  it("answers Lucide's catalog with an ETag, and a 304 for a fetch that names it", async () => {
    const get = (headers: Record<string, string> = {}) =>
      new Promise<{ status: number; text: string; headers: Record<string, unknown> }>((resolve, reject) => {
        const req = httpRequest(
          { host: "127.0.0.1", port, method: "GET", path: "/api/project-icons", headers: { host: `127.0.0.1:${port}`, ...headers } },
          (res) => {
            let text = "";
            res.on("data", (c) => (text += c));
            res.on("end", () => resolve({ status: res.statusCode!, text, headers: res.headers }));
          },
        );
        req.on("error", reject);
        req.end();
      });
    const first = await get();
    expect(first.status).toBe(200);
    expect(String(first.headers["content-type"])).toMatch(/^application\/json/);
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^W\/"/);
    const catalog = JSON.parse(first.text) as ProjectIconCatalog;
    expect(catalog.version).toBe("1.92.0");
    expect(catalog.icons.find((i) => i.name === "printer")).toMatchObject({ name: "printer", tags: expect.any(Array) });
    const again = await get({ "if-none-match": etag });
    expect(again.status).toBe(304);
    expect(again.text).toBe("");
  });

  it("picks and clears an icon with PATCH, and lists it", async () => {
    const ok = await send("PATCH", "/api/projects/p1", { icon: "printer" });
    expect(ok.status).toBe(200);
    expect(ok.body.icon).toMatchObject({ name: "printer", node: expect.any(Array) });
    expect((await send("GET", "/api/projects")).body.projects.map((p: ProjectSummary) => p.icon?.name ?? null))
      .toEqual(["printer", null]);
    expect(await send("PATCH", "/api/projects/p1", { icon: "nope" }))
      .toMatchObject({ status: 400, body: { error: "Lucide has no icon called “nope”." } });
    expect(await send("PATCH", "/api/projects/p1", { icon: 3 }))
      .toMatchObject({ status: 400, body: { error: "icon must be an icon's name or null." } });
    expect(await send("PATCH", "/api/projects/p1", {}))
      .toMatchObject({ status: 400, body: { error: "Send a color, an icon or a notify switch." } });
    const cleared = await send("PATCH", "/api/projects/p1", { icon: null });
    expect(cleared).toMatchObject({ status: 200, body: { id: "p1", icon: null } });
  });

  it("previews and removes a project, answering { left }", async () => {
    const preview = await send("GET", "/api/projects/p2/removal");
    expect(preview).toMatchObject({ status: 200, body: { cards: 0, unlanded: 0, chats: 0 } });
    const removed = await send("DELETE", "/api/projects/p2");
    expect(removed).toMatchObject({ status: 200, body: { left: [] } });
    expect(db.getProject("p2")).toBeUndefined();
    expect((await send("DELETE", "/api/projects/p2")).status).toBe(404);
  });

  it("lists a project's ideas, and answers 404 for an unknown project (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md)", async () => {
    const card = hive.createCard("p1", "Bigger font", "Make it adjustable.");
    hive.createCard("p2", "Elsewhere", "Another project's idea.");
    const r = await send("GET", "/api/projects/p1/ideas");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      project: {
        id: "p1", name: "flux", path: "/nowhere/flux", trustWarning: false, color: "blue", notify: true, notifyPhone: true,
        icon: null,
      },
      ideas: [{ card, text: "Make it adjustable.", fromChat: null }],
    });
    expect(await send("GET", "/api/projects/nope/ideas")).toMatchObject({ status: 404, body: { error: "No such project." } });
  });

  // Add & start (docs/specs/2026-11-30-add-start-in-new-idea.md, The server).
  it("answers 400 for a start that isn't a boolean, adding nothing", async () => {
    const bad = await send("POST", "/api/cards", { projectId: "p1", title: "Bigger font", text: "Make it bigger.", start: "yes" });
    expect(bad).toMatchObject({ status: 400, body: { error: "start must be true or false." } });
    expect(db.listCards()).toEqual([]);
  });

  it("adds a card under the page's id, and answers 409 for it again and 400 for an id that isn't a UUID", async () => {
    const id = "5e1d9c7b-3a2f-4e6d-8c0b-1a2b3c4d5e6f";
    const body = { projectId: "p1", title: "Bigger font", text: "Make it bigger.", start: true, id };
    const first = await send("POST", "/api/cards", body);
    expect(first).toMatchObject({ status: 200, body: { id, lane: "ideas" } });
    expect(await send("POST", "/api/cards", body)).toMatchObject(
      { status: 409, body: { error: "That idea was already added." } });
    expect(await send("POST", "/api/cards", { ...body, start: undefined })).toMatchObject({ status: 409 });
    expect(await send("POST", "/api/cards", { ...body, id: "nope" })).toMatchObject(
      { status: 400, body: { error: "id must be a UUID." } });
    expect(db.listCards().map((c) => c.id)).toEqual([id]);
  });

  it("answers a failed start with 200 and the card in Ideas with its reason", async () => {
    // /nowhere/flux isn't a repo, so the worktree can't be made.
    const r = await send("POST", "/api/cards", { projectId: "p1", title: "Bigger font", text: "Make it bigger.", start: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ projectId: "p1", title: "Bigger font", lane: "ideas" });
    expect(r.body.moveError).toEqual(expect.any(String));
    expect(r.body.moveError).not.toBe("");
    expect(db.listCards().map((c) => [c.id, c.lane, c.moveError])).toEqual([[r.body.id, "ideas", r.body.moveError]]);
  });

  it("answers 404 to everything about a project while it's being removed", async () => {
    (hive as unknown as { removingProjects: Set<string> }).removingProjects.add("p1");
    for (const [method, path, body] of [
      ["PATCH", "/api/projects/p1", { color: "green" }], ["GET", "/api/projects/p1/removal", undefined],
      ["GET", "/api/projects/p1/ideas", undefined],
      ["DELETE", "/api/projects/p1", undefined], ["POST", "/api/projects/p1/check", undefined],
    ] as const) {
      const r = await send(method, path, body);
      expect([method, path, r.status, r.body]).toEqual([method, path, 404, { error: "No such project." }]);
    }
    expect((await send("GET", "/api/projects")).status).toBe(200);
  });
});

describe("a project's rulebook (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md)", { timeout: 30_000 }, () => {
  let server: Server;
  let port: number;
  let db: HiveDb;
  let hive: Hive;
  let notifier: Notifier;
  let repo: TempRepo;
  let originDir: string;
  let bare: string;
  /** Holds Save at its fetch while set, so a second Save meets the first one running. */
  let gate: Promise<void> | null;

  const sh = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();

  beforeEach(async () => {
    repo = makeRepo();
    originDir = mkdtempSync(join(tmpdir(), "hive-rulebook-route-"));
    bare = join(originDir, "origin.git");
    sh(originDir, "init", "-q", "--bare", "-b", "main", bare);
    repo.git("remote", "add", "origin", bare);
    repo.git("push", "-q", "origin", "main");
    repo.git("fetch", "-q", "origin");
    gate = null;
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p1", name: "flux", path: repo.root, trustWarning: false, color: "blue", notify: true });
    const hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const rulebooks = new Rulebooks({
      db, hub, roleOrder: () => ["designer"], log: () => {},
      git: { ...git, mainBase: async (root: string) => { await gate; return git.mainBase(root); } },
    });
    const chats = new ProjectChats({ db, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats, rulebooks });
    const presence = new Presence(new FakeMacActivity());
    notifier = new Notifier({ hive, chats, db, hub, sender: new FakeSender(), sounds: new FakeSounds(), presence, ports: [], hivePort: 4317, log: () => {} });
    const options = { chats, usage, notifier, presence, rulebooks };
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [0], ...options }).listen(0, "127.0.0.1", () => resolve(s));
    });
    port = (server.address() as AddressInfo).port;
    server.close();
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [port], ...options }).listen(port, "127.0.0.1", () => resolve(s));
    });
  });
  afterEach(() => {
    notifier.close();
    server.close();
    db.close();
    repo.cleanup();
    rmSync(originDir, { recursive: true, force: true });
  });

  const send = (method: string, path: string, body?: unknown) =>
    new Promise<Reply>((resolve, reject) => {
      const headers: Record<string, string> = { host: `127.0.0.1:${port}` };
      if (body !== undefined) headers["content-type"] = "application/json";
      const req = httpRequest({ host: "127.0.0.1", port, method, path, headers }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null, headers: res.headers }));
      });
      req.on("error", reject);
      if (body !== undefined) req.write(JSON.stringify(body));
      req.end();
    });

  const designer = (seen: string | null) => ({ groups: [{ role: "designer", rules: ["Put test data in every mockup."] }], seen });

  it("reads an empty rulebook, and answers 404 for an unknown project", async () => {
    expect(await send("GET", "/api/projects/p1/rulebook")).toMatchObject({
      status: 200, body: { path: "docs/hive/rulebook.md", blob: null, groups: [], unread: 0, changed: null },
    });
    expect(await send("GET", "/api/projects/nope/rulebook")).toMatchObject({ status: 404, body: { error: "No such project." } });
  });

  it("saves, reads back, answers same for the same rulebook, and moved for a stale one", async () => {
    const saved = await send("PUT", "/api/projects/p1/rulebook", designer(null));
    expect(saved).toMatchObject({ status: 200, body: { kind: "saved", pushed: true, checkout: "updated" } });
    const read = await send("GET", "/api/projects/p1/rulebook");
    expect(read.body).toMatchObject({
      blob: saved.body.rulebook.blob, groups: [{ role: "designer", rules: ["Put test data in every mockup."] }],
      changed: { commit: saved.body.commit },
    });
    expect((await send("PUT", "/api/projects/p1/rulebook", designer(read.body.blob))).body).toMatchObject({ kind: "same" });
    const stale = await send("PUT", "/api/projects/p1/rulebook", { groups: [], seen: null });
    expect(stale).toMatchObject({ status: 200, body: { kind: "moved", commit: saved.body.commit } });
    expect((await send("PUT", "/api/projects/p1/rulebook", { groups: "no" })).status).toBe(400);
  });

  it("answers 409 to a second Save while one runs", async () => {
    let release!: () => void;
    gate = new Promise((resolve) => (release = resolve));
    const first = send("PUT", "/api/projects/p1/rulebook", designer(null));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const second = await send("PUT", "/api/projects/p1/rulebook", designer(null));
    expect(second).toMatchObject({ status: 409, body: { error: "A Save of this rulebook is already under way." } });
    release();
    expect((await first).body).toMatchObject({ kind: "saved" });
  });

  it("answers 404 while the project is being removed", async () => {
    (hive as unknown as { removingProjects: Set<string> }).removingProjects.add("p1");
    expect((await send("GET", "/api/projects/p1/rulebook")).status).toBe(404);
    expect((await send("PUT", "/api/projects/p1/rulebook", designer(null))).status).toBe(404);
  });
});

describe("the built page", () => {
  let server: Server;
  let base: string;
  let db: HiveDb;
  let notifier: Notifier;

  afterEach(() => {
    notifier.close();
    server.close();
    db.close();
    rmSync(base, { recursive: true, force: true });
  });

  it("answers a link into the page from a folder under .claude, as a worktree's is", async () => {
    base = mkdtempSync(join(tmpdir(), "hive-page-"));
    const pageDir = join(base, ".claude", "worktrees", "card", "dist");
    mkdirSync(pageDir, { recursive: true });
    writeFileSync(join(pageDir, "index.html"), "<!doctype html><title>Claude Hive</title>");
    db = new HiveDb(":memory:");
    const hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    const hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    const presence = new Presence(new FakeMacActivity());
    notifier = new Notifier({ hive, chats, db, hub, sender: new FakeSender(), sounds: new FakeSounds(), presence, ports: [], hivePort: 4317, log: () => {} });
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [0], chats, usage, notifier, presence, pageDir }).listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    server.close();
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [port], chats, usage, notifier, presence, pageDir }).listen(port, "127.0.0.1", () => resolve(s));
    });
    for (const path of ["/", "/cards/c1", "/settings"]) {
      const text = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = httpRequest({ host: "127.0.0.1", port, path, headers: { host: `127.0.0.1:${port}` } }, (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode!, body }));
        });
        req.on("error", reject);
        req.end();
      });
      expect(text.status).toBe(200);
      expect(text.body).toContain("<title>Claude Hive</title>");
    }
  });
});

// ---------- The iPhone, from a device over Tailscale (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md) ----------

const PHONE_NAME = "mac.tail1234.ts.net";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

describe("the iPhone's routes, from a device over TLS", { timeout: 30_000 }, () => {
  let tlsDir: string;
  let certs: Certificates;
  let rootPem: Buffer;
  let db: HiveDb;
  let hub: EventHub;
  let presence: Presence;
  let notifier: Notifier;
  let phone: PhonePush;
  let push: FakePushService;
  let listening: Listening;
  let port: number;

  beforeAll(async () => {
    tlsDir = mkdtempSync(join(tmpdir(), "hive-app-phone-tls-"));
    certs = new Certificates({ dir: tlsDir });
    await certs.ensure([PHONE_NAME]);
    rootPem = readFileSync(join(tlsDir, "ca.crt"));
  });
  afterAll(() => rmSync(tlsDir, { recursive: true, force: true }));

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    const chats = new ProjectChats({ db, hub, runner, role });
    const usage = new UsageService({ source: new FakeUsageSource(), hub });
    const hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats });
    presence = new Presence(new FakeMacActivity());
    push = fakePushService();
    phone = new PhonePush({ db, fetch: push.fetch, log: () => {} });
    port = await freePort();
    notifier = new Notifier({
      hive, chats, db, hub, sender: new FakeSender(), sounds: new FakeSounds(), presence, phone, ports: [port], hivePort: port,
      log: () => {},
    });
    const snapshot: AddressSnapshot = { addresses: [], names: [PHONE_NAME], tailscaleName: PHONE_NAME, certDomains: [] };
    const app = createApp(hive, hub, {
      ports: [port], hivePort: port, chats, usage, notifier, presence, addresses: { snapshot: () => snapshot },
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
  });

  const origin = () => `https://${PHONE_NAME}:${port}`;
  const device = (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
    new Promise<Reply>((resolve, reject) => {
      const req = httpsRequest({
        host: "127.0.0.1", port, method, path, servername: PHONE_NAME, ca: rootPem, agent: false,
        headers: { host: `${PHONE_NAME}:${port}`, "content-type": "application/json", ...headers },
      }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null, headers: res.headers }));
      });
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
  /** A device's open event stream, once its first line has arrived. */
  const deviceStream = (path: string) =>
    new Promise<ReturnType<typeof httpsRequest>>((resolve, reject) => {
      const req = httpsRequest({
        host: "127.0.0.1", port, path, servername: PHONE_NAME, ca: rootPem, agent: false, headers: { host: `${PHONE_NAME}:${port}` },
      }, (res) => res.once("data", () => resolve(req)));
      req.on("error", (error) => {
        if ((error as NodeJS.ErrnoException).code !== "ECONNRESET") reject(error);
      });
      req.end();
    });

  it("stores a device's subscription with its Origin as the VAPID subject, and clears ended", async () => {
    db.setSetting("phonePush", { vapid: null, subscription: null, ended: { at: "2026-12-01T10:00:00.000Z", message: "410" } });
    const r = await device("PUT", "/api/phone/subscription", { origin: origin() }, JSON.stringify(push.subscription()));
    expect(r.status).toBe(200);
    expect(r.body.phone.status).toMatchObject({ endpointHash: endpointHash(push.endpoint), ended: null });
    expect(r.body.phone.status.since).not.toBeNull();
    const test = await device("POST", "/api/settings/phone/test", { origin: origin() });
    expect(test.body).toEqual({ ok: true });
    expect(push.calls[0]!.claims).toMatchObject({ sub: origin(), aud: "https://web.push.apple.com" });
  });

  it("takes the Host as the subject when the request sends no Origin", async () => {
    const r = await device("PUT", "/api/phone/subscription", {}, JSON.stringify(push.subscription()));
    expect(r.status).toBe(200);
    await device("POST", "/api/settings/phone/test");
    expect(push.calls[0]!.claims).toMatchObject({ sub: origin() });
  });

  it("refuses an endpoint off Apple's push host, and keys of the wrong length, with 400", async () => {
    const good = push.subscription();
    for (const bad of [
      { ...good, endpoint: "https://fcm.googleapis.com/fcm/send/abc" },
      { ...good, keys: { ...good.keys, p256dh: Buffer.alloc(33, 4).toString("base64url") } },
      { ...good, keys: { ...good.keys, auth: Buffer.alloc(8).toString("base64url") } },
    ]) {
      const r = await device("PUT", "/api/phone/subscription", { origin: origin() }, JSON.stringify(bad));
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
    expect(phone.status().since).toBeNull();
  });

  it("sends the test as the card example, opening Settings, whatever the switches say", async () => {
    await device("PUT", "/api/phone/subscription", { origin: origin() }, JSON.stringify(push.subscription()));
    await device("PATCH", "/api/settings", { origin: origin() }, JSON.stringify({ phone: { enabled: false } }));
    const r = await device("POST", "/api/settings/phone/test", { origin: origin() });
    expect(r.body).toEqual({ ok: true });
    expect(push.calls[0]!.payload).toEqual({
      title: "flux", body: "Adjustable printer font size\nRound the font size up or down?", path: "/settings", tag: "hive-test",
    });
    push.answer(400, JSON.stringify({ reason: "BadDeviceToken" }));
    expect((await device("POST", "/api/settings/phone/test", { origin: origin() })).body).toEqual({
      ok: false, message: "Apple's push service answered 400: BadDeviceToken",
    });
  });

  it("accepts a device's presence and ?tab=, counts its app for the iPhone only, and never saves pageOrigin", async () => {
    const stream = await deviceStream("/api/events?tab=phone");
    const r = await device("POST", "/api/presence", { origin: origin() }, JSON.stringify({ tab: "phone", inFront: true, app: true }));
    expect(r.status).toBe(200);
    expect(presence.appInFront()).toBe(true);
    expect(presence.anyInFront()).toBe(false);
    expect(db.getSetting("pageOrigin")).toBeUndefined();
    const safari = await device("POST", "/api/presence", { origin: origin() }, JSON.stringify({ tab: "phone", inFront: true }));
    expect(safari.status).toBe(200);
    expect(presence.appInFront()).toBe(false);
    stream.destroy();
  });
});

describe("pasted images (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Upload and serving)", () => {
  let server: Server;
  let port: number;
  let db: HiveDb;
  let hive: Hive;
  let notifier: Notifier;
  let images: ReturnType<typeof tempImageStore>;

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    const hub = new EventHub();
    const runner = new FakeRunner();
    const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: "" });
    images = tempImageStore(db);
    const chats = new ProjectChats({ db, hub, runner, role, images });
    const usage = new UsageService({ source: new FakeUsageSource(), hub, subscriptions: new SubscriptionStore(db) });
    hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, specFormatDir: "/nonexistent", chats, images });
    const presence = new Presence(new FakeMacActivity());
    notifier = new Notifier({
      hive, chats, db, hub, sender: new FakeSender(), sounds: new FakeSounds(), presence, ports: [5173], hivePort: 4317, log: () => {},
    });
    port = await freePort();
    server = await new Promise<Server>((resolve) => {
      const s = createApp(hive, hub, { ports: [port], chats, usage, notifier, presence, images }).listen(port, "127.0.0.1", () => resolve(s));
    });
  });
  afterEach(() => {
    notifier.close();
    server.close();
    hive.close();
    db.close();
  });

  const send = (method: string, path: string, body?: string, type = "application/json") =>
    new Promise<{ status: number; raw: Buffer; headers: Record<string, unknown> }>((resolve, reject) => {
      const headers: Record<string, string> = { host: `127.0.0.1:${port}` };
      if (body !== undefined) headers["content-type"] = type;
      const req = httpRequest({ host: "127.0.0.1", port, method, path, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode!, raw: Buffer.concat(chunks), headers: res.headers }));
      });
      req.on("error", reject);
      if (body !== undefined) req.write(body);
      req.end();
    });
  const json = (raw: Buffer) => JSON.parse(raw.toString("utf8"));

  it("takes a 4 MiB base64 PNG under the 6 MB limit, while another route still refuses a body over 1 MB", async () => {
    const png = Buffer.concat([TINY_PNG, Buffer.alloc(3_900_000)]);
    const up = await send("POST", "/api/images", JSON.stringify({ data: png.toString("base64") }));
    expect(up.status).toBe(200);
    const { id } = json(up.raw);
    expect(images.read(id)?.bytes.length).toBe(png.length);

    const big = await send("POST", "/api/cards", JSON.stringify({ projectId: "p", title: "t", text: "x".repeat(1_100_000) }));
    expect(big.status).toBe(413);
  });

  it("answers 415 for a PDF's bytes and 400 for data that isn't base64", async () => {
    const pdf = await send("POST", "/api/images", JSON.stringify({ data: Buffer.from("%PDF-1.7\n").toString("base64") }));
    expect(pdf.status).toBe(415);
    expect(json(pdf.raw).error).toBe("Only PNG, JPEG, GIF and WebP images go in.");
    expect((await send("POST", "/api/images", JSON.stringify({ data: "not base64!" }))).status).toBe(400);
    expect((await send("POST", "/api/images", JSON.stringify({}))).status).toBe(400);
  });

  it("still answers the guard's 415 to a body that isn't JSON", async () => {
    const r = await send("POST", "/api/images", TINY_PNG.toString("latin1"), "image/png");
    expect(r.status).toBe(415);
    expect(json(r.raw).error).toBe("Request bodies must be JSON.");
  });

  it("serves an image with its type, nosniff and a cache for good, and 404 for an unknown id", async () => {
    const { id } = json((await send("POST", "/api/images", JSON.stringify({ data: TINY_PNG.toString("base64") }))).raw);
    const r = await send("GET", `/api/images/${id}`);
    expect(r.status).toBe(200);
    expect(r.raw).toEqual(TINY_PNG);
    expect(r.headers["content-type"]).toBe("image/png");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect((await send("GET", "/api/images/0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f")).status).toBe(404);
    expect((await send("GET", "/api/images/..%2F..%2Fhive.db")).status).toBe(404);
  });
  it("answers 404 for a card's images once the card is deleted for good, its file gone", async () => {
    const repo = makeRepo();
    try {
      await hive.addProject(repo.root);
      const projectId = hive.board().projects[0]!.id;
      const { id } = json((await send("POST", "/api/images", JSON.stringify({ data: TINY_PNG.toString("base64") }))).raw);
      const made = await send("POST", "/api/cards", JSON.stringify({ projectId, title: "Sketch", text: `[[image:${id}]]` }));
      expect(made.status).toBe(200);
      expect((await send("GET", `/api/images/${id}`)).status).toBe(200);
      expect((await send("DELETE", `/api/cards/${json(made.raw).id}`)).status).toBe(200);
      // In the bin, the card keeps its images; Delete for good takes them.
      expect((await send("GET", `/api/images/${id}`)).status).toBe(200);
      expect((await send("DELETE", `/api/bin/${json(made.raw).id}`)).status).toBe(200);
      expect((await send("GET", `/api/images/${id}`)).status).toBe(404);
      expect(images.read(id)).toBeNull();
    } finally {
      repo.cleanup();
    }
  });
});

