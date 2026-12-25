// The notifier (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, How to verify): a real Hive and project
// chats on a fake runner, and fake push services that decrypt what each device would get, so nothing leaves the test.
// Every backend notifies every device that lists it over Web Push, each device behind its own gate
// (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Sending; Stay quiet and presence). The settle
// delay is short here. The texts: docs/specs/2026-11-30-notification-sounds-and-texts.md.
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSharedSettings, type ForYouChat, type ForYouItem, type HiveEvent, type SharedNotifySettings } from "@hive/shared";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { Notifier, Presence, PushDevices, type LandedNotice, type LimitNotice } from "./notifications";
import { readDevices } from "./notifications/settings";
import { makeVapidKeys } from "./notifications/webPush";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import { FakeProbe, type FakePushService, fakePushService, FakeRunner, makeRepo, makeSpecFormat, type TempRepo, waitFor } from "./testing";

const SETTLE = 40;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Long enough for any wait to have settled and been sent. */
const quiet = () => pause(SETTLE * 5);
const signal = () => new AbortController().signal;
const role = (name: string): Role => ({ name, model: "opus", kind: "conversation", instructions: `Be the ${name}.` });
const ask = (question: string) => ({
  questions: [{ question, header: "Q", multiSelect: false, options: [{ label: "Yes", description: "" }, { label: "No", description: "" }] }],
});

const ORIGIN = "https://mac.tail1234.ts.net:4317";
const GOOGLE = "https://fcm.googleapis.com";
/** What a device's service worker gets: the decrypted note. */
interface Got { title: string; body: string; path: string; tag: string; badge?: unknown }

describe("notifications", () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let chats: ProjectChats;
  let hive: Hive;
  let presence: Presence;
  let notifier: Notifier | null;
  let push: PushDevices;
  /** Every fake push service a test made: a send goes to the one that holds its endpoint. */
  let services: FakePushService[];
  /** The backend's own first label, when a test gives it a Tailscale name. */
  let label: string | null;
  let logs: string[];
  let format: ReturnType<typeof makeSpecFormat>;
  let events: HiveEvent[];
  const repos: TempRepo[] = [];
  const hives: Hive[] = [];

  const route = (async (input: string | URL | Request, init?: RequestInit) =>
    services.find((s) => String(input) === s.endpoint)!.fetch(input, init)) as typeof fetch;
  const newHive = () => {
    const made = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-29", ports: fakePorts(), apps: fakeApps(), chats,
    });
    hives.push(made);
    return made;
  };
  const start = (over: Hive = hive, settleMs = SETTLE, limit?: { notice(): LimitNotice | null }) => {
    notifier = new Notifier({
      hive: over, db, hub, presence, push, settleMs, label: () => label, log: (message) => logs.push(message), limit,
      os: "macos",
    });
    return notifier;
  };

  /** A device that turned notifications on with this backend, its pushes taken by its own fake push service. */
  const addDevice = (name: string, opens: "home" | "card", origin = name.startsWith("iPhone") ? undefined : GOOGLE) => {
    const svc = fakePushService(origin);
    services.push(svc);
    const { id } = push.register({ name, opens, key: push.key().publicKey, ...svc.subscription() }, ORIGIN, []);
    const got = () => svc.calls.map((c) => c.payload as Got);
    return { id, svc, got };
  };
  /** Two devices: the iPhone's app, which opens Home, and Chrome on the Mac, which opens the card. */
  const twoDevices = () => ({ iphone: addDevice("iPhone", "home"), mac: addDevice("Mac · Chrome", "card") });

  /** Saves a set newer than the held one, with the change applied. */
  const save = (change: (set: SharedNotifySettings) => void) => {
    const set = structuredClone(notifier!.settings().shared);
    change(set);
    set.savedAt = new Date(Date.now() + (logs.length + 1)).toISOString();
    if (set.savedAt <= (notifier!.settings().shared.savedAt ?? "")) set.savedAt = new Date(Date.parse(notifier!.settings().shared.savedAt!) + 1).toISOString();
    return notifier!.putSettings(set);
  };
  const switches = (id: string) => (set: SharedNotifySettings) =>
    (set.devices[id] ??= { enabled: true, kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true, landed: true }, badge: true });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    events = [];
    hub.subscribe((e) => events.push(e));
    runner = new FakeRunner();
    format = makeSpecFormat();
    chats = new ProjectChats({ db, hub, runner, role, log: () => {} });
    hive = newHive();
    presence = new Presence();
    services = [];
    push = new PushDevices({ db, fetch: route, log: () => {} });
    notifier = null;
    label = null;
    logs = [];
  });
  afterEach(() => {
    vi.useRealTimers();
    notifier?.close();
    for (const h of hives.splice(0)) h.close();
    for (const r of repos.splice(0)) r.cleanup();
    format.cleanup();
    db.close();
  });

  async function project() {
    const repo = makeRepo();
    repos.push(repo);
    await hive.addProject(repo.root);
    return hive.board().projects.find((p) => p.path === realpathSync(repo.root))!;
  }

  /** A card in Refine with its product owner's first turn running. */
  async function inRefine(projectId: string, title = "Printer font size") {
    const card = hive.createCard(projectId, title, "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    po.handlers.onSessionCreated();
    return { id: card.id, po };
  }

  /** A Refine card whose product owner's turn has ended: it waits for your reply. */
  async function waiting(projectId: string, title?: string) {
    const card = await inRefine(projectId, title);
    await card.po.end();
    return card;
  }

  /** You reply, and the product owner's next turn ends: a new wait on the same card. */
  async function replyAndWait(id: string) {
    await hive.sendMessage(id, "Per printer.");
    await runner.last.end();
  }

  /** A card whose product owner asks a question: a Questions wait. */
  async function asking(projectId: string, title = "Asking", question = "Per printer or all?") {
    const card = await inRefine(projectId, title);
    void card.po.handlers.canUseTool("AskUserQuestion", ask(question), signal());
    return card;
  }

  /** A card the restart cut off, which recovery stops: a Stuck wait. */
  async function cutOff(projectId: string, title = "Cut off") {
    const cut = await inRefine(projectId, title);
    const restarted = newHive();
    return { cut, restarted };
  }

  describe("a Refine card's first turn ends (How to verify 1)", () => {
    it("sends each device one notification in For you's words, the iPhone opening Home and Chrome the card, and nothing more", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      start();
      const { id } = await waiting(p.id);
      await waitFor(() => iphone.got().length === 1 && mac.got().length === 1);
      expect(mac.got()[0]).toEqual({
        title: "repo", body: "Printer font size\nReply to the product owner, or say Good.", path: `/cards/${id}`, tag: `hive-${id}`,
        badge: { backend: "own", count: 1 },
      });
      expect(iphone.got()[0]).toEqual({ ...mac.got()[0], path: "/" });
      expect(mac.svc.calls[0]!.claims).toMatchObject({ sub: ORIGIN, aud: GOOGLE });
      hub.emit({ type: "card.updated", card: hive.board().cards[0]! });
      await quiet();
      expect(iphone.got()).toHaveLength(1);
      expect(mac.got()).toHaveLength(1);
    });

    it("names the machine in Chrome's path while the backend has a Tailscale name, the chat's too", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      label = "studio";
      start();
      const { id } = await waiting(p.id);
      await waitFor(() => mac.got().length === 1);
      expect(mac.got()[0]!.path).toBe(`/on/studio/cards/${id}`);
      const chat = chats.create(p.id, "Explain the board to me. Then ask.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part should I explain?"), signal());
      await waitFor(() => mac.got().length === 2);
      expect(mac.got()[1]!.path).toBe(`/on/studio/projects/${p.id}/chat/${chat.id}`);
      await waitFor(() => iphone.got().length === 2);
      expect(iphone.got().map((g) => g.path)).toEqual(["/", "/"]);
    });

    it("sends nothing, and says so, while no device has turned notifications on", async () => {
      const p = await project();
      start();
      await waiting(p.id);
      await quiet();
      expect(services).toEqual([]);
    });
  });

  // docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, How to verify 1: the upgrade alone.
  describe("the iPhone after the upgrade", () => {
    it("notifies the migrated iPhone with the old key, opening Home, with no page activity", async () => {
      const p = await project();
      const old = makeVapidKeys();
      const svc = fakePushService();
      services.push(svc);
      db.setSetting("phonePush", {
        vapid: old, ended: null,
        subscription: { ...svc.subscription().keys, endpoint: svc.endpoint, origin: ORIGIN, at: "2026-12-05T10:00:00.000Z" },
      });
      start();
      expect(notifier!.settings().devices).toEqual([expect.objectContaining({ name: "iPhone", opens: "home", service: "apple" })]);
      expect(notifier!.settings().key).toEqual({ publicKey: old.publicKey, since: "2026-12-05T10:00:00.000Z" });
      const { id } = await waiting(p.id);
      await waitFor(() => svc.calls.length === 1);
      expect(svc.calls[0]!.payload).toMatchObject({ path: "/", tag: `hive-${id}` });
      expect(svc.calls[0]!.headers.authorization).toMatch(new RegExp(`, k=${old.publicKey}$`));
    });
  });

  describe("one notification per wait (How to verify 2)", () => {
    it("notifies a new wait on the same card again", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start();
      const { id } = await waiting(p.id);
      await waitFor(() => mac.got().length === 1);
      await replyAndWait(id);
      await waitFor(() => mac.got().length === 2);
      await quiet();
      expect(mac.got()).toHaveLength(2);
    });

    it("sends nothing for a wait that ends within the settle delay", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start(hive, 300);
      const { id, po } = await inRefine(p.id);
      await po.end();
      await hive.sendMessage(id, "Per printer.");
      await pause(700);
      expect(mac.got()).toEqual([]);
    });
  });

  // docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Ready, on Home.
  describe("an idea whose card lands", () => {
    it("sends one Ready for you notification once the card it waits for is on main", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      const a = hive.createCard(p.id, "Phase 1", "The first phase.").id;
      db.updateCard(a, { lane: "ship", state: "working" });
      const b = hive.createCard(p.id, "Phase 2", "The second phase.", null, undefined, a).id;
      start();
      await quiet();
      expect(mac.got()).toEqual([]);
      const landing = hive as unknown as { finishLanding(id: string, landed: object): Promise<void> };
      await landing.finishLanding(a, {
        commit: "abc1234def", subject: "Phase 1", base: "main", remote: false, checkout: "updated",
      });
      // The landing itself notifies too (Landed on main), under the landed card's own tag.
      await waitFor(() => mac.got().length === 2);
      expect(mac.got().find((g) => g.tag === `hive-${a}`)).toMatchObject({ body: "Phase 1\nLanded on main as abc1234." });
      expect(mac.got().filter((g) => g.tag === `hive-${b}`)).toEqual([
        expect.objectContaining({ body: "Phase 2\n“Phase 1” is on main. Start it when you're ready." }),
      ]);
      hub.emit({ type: "card.updated", card: hive.board().cards.find((c) => c.id === b)! });
      await quiet();
      expect(mac.got()).toHaveLength(2);
    });
  });

  describe("a restart, and project chats (How to verify 3)", () => {
    it("sends nothing for what was already waiting when the notifier starts", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      await waiting(p.id, "First");
      await waiting(p.id, "Second");
      expect(hive.forYou().items).toHaveLength(2);
      start();
      await quiet();
      expect(mac.got()).toEqual([]);
    });

    it("still notifies a turn the restart cut off, once recovery stops the card", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      await waiting(p.id, "Waiting");
      const { cut, restarted } = await cutOff(p.id);
      start(restarted);
      restarted.recoverAfterRestart();
      await waitFor(() => mac.got().length === 1);
      expect(mac.got()[0]).toMatchObject({ body: expect.stringMatching(/^Cut off\n.*cut off/), path: `/cards/${cut.id}` });
      await quiet();
      expect(mac.got()).toHaveLength(1);
    });

    it("sends a project chat's question, titled with the chat, opening the chat", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start();
      const { id } = chats.create(p.id, "Explain the board to me. Then ask.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part should I explain?"), signal());
      await waitFor(() => mac.got().length === 1);
      expect(mac.got()[0]).toEqual({
        title: "repo", body: `Chat: ${chats.detail(id).title}\nWhich part should I explain?`,
        path: `/projects/${p.id}/chat/${id}`, tag: `hive-${id}`,
        // A waiting chat is on Home, so it counts (docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md).
        badge: { backend: "own", count: 1 },
      });
      // On Home too, and that's no second notification.
      expect(hive.forYou().chats.map((c) => c.chat.id)).toEqual([id]);
      await quiet();
      expect(mac.got()).toHaveLength(1);
    });

    it("seeds a chat's question that was waiting at startup", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      chats.create(p.id, "Explain the board to me.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part?"), signal());
      await waitFor(() => db.listChats()[0]!.pending !== null);
      start();
      await quiet();
      expect(mac.got()).toEqual([]);
    });
  });

  // docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, How to verify 3.
  describe("each device's switches", () => {
    it("Stuck off in the Mac's column: a stuck card notifies only the iPhone", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      await waiting(p.id, "Waiting");
      const { cut, restarted } = await cutOff(p.id);
      start(restarted);
      save((set) => {
        switches(mac.id)(set).kinds.stuck = false;
      });
      restarted.recoverAfterRestart();
      await waitFor(() => iphone.got().length === 1);
      await quiet();
      expect(iphone.got()[0]!.tag).toBe(`hive-${cut.id}`);
      expect(mac.got()).toEqual([]);
      expect(logs).toContain(`Notification for "Cut off" to Mac · Chrome not sent: stuck is off for it.`);
    });

    it("a device's Send notifications off silences only that device, and never sends the silenced wait later", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      start();
      save((set) => {
        switches(iphone.id)(set).enabled = false;
      });
      const { id } = await waiting(p.id);
      await waitFor(() => mac.got().length === 1);
      save((set) => {
        switches(iphone.id)(set).enabled = true;
      });
      await quiet();
      expect(iphone.got()).toEqual([]);
      await replyAndWait(id);
      await waitFor(() => iphone.got().length === 1);
    });

    it("notify_off silences one device's project, and leaves the wait silenced when switched back on", async () => {
      const a = await project();
      const b = await project();
      const { iphone, mac } = twoDevices();
      start();
      hive.updateProject(a.id, { notifyDevice: { device: iphone.id, on: false } });
      await waiting(a.id, "Quiet");
      await waitFor(() => mac.got().length === 1);
      await waiting(b.id, "Loud");
      await waitFor(() => iphone.got().length === 1 && mac.got().length === 2);
      expect(iphone.got()[0]!.body).toMatch(/^Loud\n/);
      hive.updateProject(a.id, { notifyDevice: { device: iphone.id, on: true } });
      await quiet();
      expect(iphone.got()).toHaveLength(1);
    });

    it("cuts a message over 200 characters, with an ellipsis", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start();
      const { po } = await inRefine(p.id);
      await po.end({ kind: "error", message: `The turn failed: ${"x".repeat(300)}` });
      await waitFor(() => mac.got().length === 1);
      const message = mac.got()[0]!.body.split("\n")[1]!;
      expect([...message]).toHaveLength(200);
      expect(message.endsWith("…")).toBe(true);
    });

    // docs/specs/2026-12-03-pause-before-build.md, While it's paused: a null kind is no wait at all.
    it("sends a paused card to no device, with every switch on, while a stuck card beside it sends", async () => {
      const p = await project();
      const { id, po } = await inRefine(p.id, "Paused");
      await po.request.hiveTools!.writeBrief!({
        title: "Paused", problem: "Labels are too small.", whoItsFor: "Everyone", whatDoneLooksLike: ["A size"], outOfScope: [],
        openPoints: [],
      });
      await po.end();
      await hive.good(id, { skipMockup: true });
      const writer = runner.last;
      const detail = hive.card(id);
      writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Paused\n\nThe spec.\n");
      writer.handlers.onSessionCreated();
      await writer.end();
      hive.setPauseBeforePlanner(id, true);
      const { iphone, mac } = twoDevices();
      start();
      await quiet();

      hive.review(id, undefined, { signoff: true });
      await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
      await waitFor(() => hive.forYou().items.some((i) => i.card.id === id && i.kind === "paused"));
      const stuck = await inRefine(p.id, "Stuck");
      await stuck.po.end({ kind: "error", message: "The product owner failed." });
      await waitFor(() => iphone.got().length === 1 && mac.got().length === 1);
      await quiet();
      expect(mac.got().map((g) => g.tag)).toEqual([`hive-${stuck.id}`]);
      expect(iphone.got().map((g) => g.tag)).toEqual([`hive-${stuck.id}`]);
    });

    it("sends nothing to a device whose subscription ended", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      mac.svc.answer(410, "");
      start();
      await asking(p.id, "First");
      await waitFor(() => notifier!.settings().devices.some((d) => d.ended !== null));
      await waitFor(() => iphone.got().length === 1);
      await asking(p.id, "Second");
      await waitFor(() => iphone.got().length === 2);
      await quiet();
      expect(mac.svc.calls).toHaveLength(1);
    });
  });

  // docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, How to verify 4.
  describe("Stay quiet", () => {
    it("an in-front tab of one device silences every device, and the log names where", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      start();
      presence.open("tab");
      notifier!.reportPresence("tab", true, iphone.id);
      await asking(p.id);
      await waitFor(() => logs.filter((l) => l.includes("not sent")).length === 2);
      await quiet();
      expect(iphone.got()).toEqual([]);
      expect(mac.got()).toEqual([]);
      expect(logs).toContain(`Notification for "Asking" to Mac · Chrome not sent: the hive is in front on iPhone.`);
    });

    it("names a page with no notifications turned on, which also counts", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start();
      presence.open("tab");
      notifier!.reportPresence("tab", true, null);
      await asking(p.id);
      await waitFor(() => logs.some((l) => l.includes("not sent")));
      expect(mac.got()).toEqual([]);
      expect(logs).toContain(`Notification for "Asking" to Mac · Chrome not sent: the hive is in front on a page with no notifications turned on.`);
    });

    it("a report 40 s old holds back only its own device, and one 70 s old holds back none", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      start();
      presence.open("tab");
      presence.report("tab", true, iphone.id, Date.now() - 40_000);
      const first = await asking(p.id, "First");
      await waitFor(() => mac.got().length === 1);
      await quiet();
      expect(iphone.got()).toEqual([]);
      presence.report("tab", true, iphone.id, Date.now() - 70_000);
      void first;
      await asking(p.id, "Second");
      await waitFor(() => iphone.got().length === 1 && mac.got().length >= 2);
    });

    it("a tab whose stream closed never holds back, and Stay quiet off ignores presence", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start();
      presence.open("gone");
      notifier!.reportPresence("gone", true, mac.id);
      presence.close("gone");
      const { id } = await waiting(p.id);
      await waitFor(() => mac.got().length === 1);
      presence.open("tab");
      notifier!.reportPresence("tab", true, mac.id);
      save((set) => {
        set.quiet.on = false;
      });
      await replyAndWait(id);
      await waitFor(() => mac.got().length === 2);
    });
  });

  describe("retries, per device", () => {
    it("tries a 503 again after 5 s, 30 s and 2 min for that device only, and the last failure is its own", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      const p = await project();
      const { iphone, mac } = twoDevices();
      for (let i = 0; i < 4; i++) iphone.svc.answer(503, JSON.stringify({ reason: "ServiceUnavailable" }));
      start();
      await asking(p.id);
      await waitFor(() => iphone.svc.calls.length === 1 && mac.got().length === 1);
      // Each try is timed from the end of the one before; the clock also runs on in real time, hence the margins.
      await vi.advanceTimersByTimeAsync(4_000);
      expect(iphone.svc.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      await waitFor(() => iphone.svc.calls.length === 2);
      await vi.advanceTimersByTimeAsync(27_000);
      expect(iphone.svc.calls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(4_000);
      await waitFor(() => iphone.svc.calls.length === 3);
      await vi.advanceTimersByTimeAsync(115_000);
      expect(iphone.svc.calls).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(6_000);
      await waitFor(() => iphone.svc.calls.length === 4);
      const status = () => notifier!.settings().devices.find((d) => d.id === iphone.id)!;
      await waitFor(() => status().lastFailure !== null);
      expect(status().lastFailure!.message).toBe("Apple's push service answered 503: ServiceUnavailable");
      await vi.advanceTimersByTimeAsync(300_000);
      expect(iphone.svc.calls).toHaveLength(4);
      expect(mac.svc.calls).toHaveLength(1);
      expect(events.some((e) => e.type === "settings.updated" && e.settings.devices.some((d) => d.lastFailure !== null))).toBe(true);
    });

    it("clears a removed device's pending retry, by DELETE and by a kept set's removed", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      const p = await project();
      const { iphone, mac } = twoDevices();
      iphone.svc.answer(503);
      mac.svc.answer(503);
      start();
      await asking(p.id);
      await waitFor(() => iphone.svc.calls.length === 1 && mac.svc.calls.length === 1);
      notifier!.removeDevice(iphone.id);
      save((set) => {
        set.removed.push(mac.id);
      });
      expect(readDevices(db)).toEqual([]);
      await vi.advanceTimersByTimeAsync(200_000);
      expect(iphone.svc.calls).toHaveLength(1);
      expect(mac.svc.calls).toHaveLength(1);
    });

    it("drops a retry once the device's switch goes off, and clears them all on close()", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      const p = await project();
      const { iphone, mac } = twoDevices();
      iphone.svc.answer(503);
      mac.svc.answer(503);
      start();
      await asking(p.id);
      await waitFor(() => iphone.svc.calls.length === 1 && mac.svc.calls.length === 1);
      save((set) => {
        switches(iphone.id)(set).enabled = false;
      });
      await vi.advanceTimersByTimeAsync(6_000);
      await waitFor(() => mac.svc.calls.length === 2);
      expect(iphone.svc.calls).toHaveLength(1);
      expect(logs).toContain(`Notification for "Asking" to iPhone not tried again: its notifications are off.`);
      mac.svc.answer(503);
      await waitFor(() => notifier !== null);
      notifier!.close();
      await vi.advanceTimersByTimeAsync(200_000);
      expect(mac.svc.calls).toHaveLength(2);
    });

    it("doesn't hold one device's notification while another's send hangs", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      iphone.svc.hang();
      start();
      await asking(p.id);
      await waitFor(() => iphone.svc.calls.length === 1 && mac.got().length === 1);
    });
  });

  describe("settings and the test notification", () => {
    it("answers the shared set, the devices, the key and the label, and settings.updated only for a kept set", () => {
      const { iphone } = twoDevices();
      label = "mac";
      start();
      const settings = notifier!.settings();
      expect(settings.shared).toEqual(defaultSharedSettings());
      expect(settings.devices.map((d) => d.name)).toEqual(["iPhone", "Mac · Chrome"]);
      expect(settings.label).toBe("mac");
      events.length = 0;
      const kept = save((set) => {
        switches(iphone.id)(set).kinds.questions = false;
      });
      expect(events).toEqual([{ type: "settings.updated", settings: kept }]);
      events.length = 0;
      notifier!.putSettings({ ...kept.shared, savedAt: "2000-01-01T00:00:00.000Z" });
      expect(events).toEqual([]);
    });

    it("sends project.updated for a project whose notify_off lost a removed device", async () => {
      const p = await project();
      const { iphone } = twoDevices();
      start();
      hive.updateProject(p.id, { notifyDevice: { device: iphone.id, on: false } });
      events.length = 0;
      save((set) => {
        set.removed.push(iphone.id);
      });
      expect(events.find((e) => e.type === "project.updated")).toMatchObject({ project: { id: p.id, notifyOff: [] } });
    });

    it("sends a test that reads as the card example in the shared texts, opening Settings, tagged with the label", async () => {
      const { iphone } = twoDevices();
      label = "studio";
      start();
      save((set) => {
        set.texts.title = "{project} · {lane}";
        switches(iphone.id)(set).enabled = false;
      });
      expect(await notifier!.testDevice(iphone.id)).toEqual({ ok: true });
      expect(iphone.got()[0]).toEqual({
        title: "flux · Build", body: "Adjustable printer font size\nRound the font size up or down?", path: "/settings",
        tag: "hive-test-studio", badge: { backend: "studio", count: 0 },
      });
      label = null;
      await notifier!.testDevice(iphone.id);
      expect(iphone.got()[1]!.tag).toBe("hive-test-hive");
      await expect(notifier!.testDevice("nobody")).rejects.toMatchObject({ status: 404 });
    });
  });

  describe("the texts (docs/specs/2026-11-30-notification-sounds-and-texts.md)", () => {
    /** A For you that lists what the test puts in it, for a card in a lane the real board would take long to reach. */
    const listing = (items: ForYouItem[], chats: ForYouChat[] = []) =>
      ({ forYou: () => ({ items, chats }), landedNotices: () => [] }) as unknown as Hive;
    const buildQuestion = (overrides: Partial<ForYouItem> = {}): ForYouItem => ({
      card: { id: "c1", projectId: "p1", title: "Printer font size", lane: "build", state: "needs-you", moveError: null, queuePlace: null },
      projectName: "flux",
      projectColor: "blue",
      since: "2026-11-30T08:00:00.000Z",
      kind: "question",
      text: "Round the font size up or down?",
      pending: null,
      actions: [],
      ...overrides,
    } as ForYouItem);

    it("sends a Build card's question with its own project and lane (How to verify 2)", async () => {
      const mac = addDevice("Mac · Chrome", "card");
      const items: ForYouItem[] = [];
      start(listing(items));
      save((set) => {
        set.texts = { title: "{project} · {lane}", subtitle: "{card} ({kind})", message: "{what}" };
      });
      items.push(buildQuestion());
      hub.emit({ type: "card.updated", card: buildQuestion().card });
      await waitFor(() => mac.got().length === 1);
      expect(mac.got()[0]).toEqual({
        title: "flux · Build", body: "Printer font size (Questions)\nRound the font size up or down?", path: "/cards/c1", tag: "hive-c1",
        badge: expect.anything(),
      });
    });

    it("applies texts saved during the settle delay to the wait that's sent", async () => {
      const mac = addDevice("Mac · Chrome", "card");
      const items: ForYouItem[] = [];
      start(listing(items), SETTLE * 3);
      items.push(buildQuestion({ card: { ...buildQuestion().card, lane: "tryit" }, kind: "try-it", text: "Try the app." }));
      hub.emit({ type: "card.updated", card: buildQuestion().card });
      await pause(SETTLE);
      expect(mac.got()).toEqual([]);
      save((set) => {
        set.texts.title = "{lane}: {project}";
      });
      await waitFor(() => mac.got().length === 1);
      expect(mac.got()[0]).toMatchObject({ title: "Try it: flux", body: "Printer font size\nTry the app." });
    });

    it("fills a project chat's lane as empty and its kind as Project chat questions, and leaves an empty subtitle out (How to verify 3)", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start();
      save((set) => {
        set.texts = { title: "[{lane}] {project}", subtitle: "", message: "{kind} · {what}" };
      });
      chats.create(p.id, "Explain the board to me. Then ask.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part should I explain?"), signal());
      await waitFor(() => mac.got().length === 1);
      expect(mac.got()[0]).toMatchObject({ title: "[] repo", body: "Project chat questions · Which part should I explain?" });
    });
  });

  describe("the usage-limit notice (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md)", () => {
    const usageEvent = (): HiveEvent => ({
      type: "usage.updated",
      usage: { status: "ok", account: null, windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, others: [] },
    });
    let current: LimitNotice | null;
    const notice = (over: Partial<LimitNotice> = {}): LimitNotice => ({
      key: "limit:five_hour@2026-11-30T15:50:00Z", cardId: "card-1", projectId: "p", project: "repo", card: "Printer font size",
      lane: "Build", what: "5-hour limit hit · resets 15:50", ...over,
    });
    const limit = { notice: () => current };
    const tick = () => hub.emit({ type: "turn.ended", cardId: "c1" });

    beforeEach(() => {
      current = null;
    });

    it("sends one notification per device, named after the project and card, and nothing more while the key stands", async () => {
      const p = await project();
      const { iphone, mac } = twoDevices();
      current = notice({ projectId: p.id });
      start(hive, SETTLE, limit);
      // The standing notice at startup is seeded: a new key is what sends.
      current = notice({ projectId: p.id, key: "limit:five_hour@new" });
      tick();
      await waitFor(() => mac.got().length === 1 && iphone.got().length === 1);
      expect(mac.got()[0]).toEqual({
        title: "repo", body: "Printer font size\n5-hour limit hit · resets 15:50", path: "/cards/card-1", tag: "hive-usage-limit",
        badge: expect.anything(),
      });
      expect(iphone.got()[0]).toMatchObject({ path: "/", tag: "hive-usage-limit" });
      tick();
      hub.emit(usageEvent());
      await quiet();
      expect(mac.got()).toHaveLength(1);
    });

    it("fills {kind} as Usage limit", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start(hive, SETTLE, limit);
      save((set) => {
        set.texts.title = "{kind}";
      });
      current = notice({ projectId: p.id });
      hub.emit(usageEvent());
      await waitFor(() => mac.got().length === 1);
      expect(mac.got()[0]!.title).toBe("Usage limit");
    });

    it("sends again for a new key, and for the same key once the notice has gone and come back", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start(hive, SETTLE, limit);
      current = notice({ projectId: p.id });
      hub.emit(usageEvent());
      await waitFor(() => mac.got().length === 1);
      current = notice({ projectId: p.id, key: "limit:five_hour@later" });
      hub.emit(usageEvent());
      await waitFor(() => mac.got().length === 2);
      current = null;
      hub.emit(usageEvent());
      await quiet();
      current = notice({ projectId: p.id, key: "limit:five_hour@later" });
      hub.emit(usageEvent());
      await waitFor(() => mac.got().length === 3);
    });

    it("is silenced by a device's Usage limit switch, and by its project's switch for that device", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      start(hive, SETTLE, limit);
      save((set) => {
        switches(mac.id)(set).kinds["usage-limit"] = false;
      });
      current = notice({ projectId: p.id });
      hub.emit(usageEvent());
      await quiet();
      expect(mac.got()).toEqual([]);
      save((set) => {
        switches(mac.id)(set).kinds["usage-limit"] = true;
      });
      hive.updateProject(p.id, { notifyDevice: { device: mac.id, on: false } });
      current = notice({ projectId: p.id, key: "limit:five_hour@other" });
      hub.emit(usageEvent());
      await quiet();
      expect(mac.got()).toEqual([]);
    });

    it("sends nothing for a notice that already stands when the notifier starts, and looks again on usage.updated alone", async () => {
      const p = await project();
      const mac = addDevice("Mac · Chrome", "card");
      current = notice({ projectId: p.id });
      start(hive, SETTLE, limit);
      hub.emit(usageEvent());
      await quiet();
      expect(mac.got()).toEqual([]);
      current = notice({ projectId: p.id, key: "limit:five_hour@again" });
      hub.emit(usageEvent());
      await waitFor(() => mac.got().length === 1);
    });
  });

  it("doesn't look at For you again for a session's feed events, which never change it", async () => {
    start();
    await quiet();
    const forYou = vi.spyOn(hive, "forYou");
    hub.emit({ type: "session.updated", cardId: "c1", sessionId: "s1" });
    hub.emit({ type: "session.delta", cardId: "c1", sessionId: "s1", text: "Reading" });
    hub.emit({ type: "session.activity", cardId: "c1", sessionId: "s1", text: "reading a.ts…" });
    await quiet();
    expect(forYou).not.toHaveBeenCalled();
    hub.emit({ type: "turn.ended", cardId: "c1" });
    await quiet();
    expect(forYou).toHaveBeenCalled();
  });

  describe("a card lands on main (docs/specs/2026-12-25-notification-when-a-card-lands-on-main.md)", () => {
    let landed: LandedNotice[];
    let items: ForYouItem[];
    const notice = (over: Partial<LandedNotice> = {}): LandedNotice => ({
      cardId: "c1", projectId: "p1", project: "flux", card: "Adjustable printer font size", at: "2026-12-25T10:00:00.000Z",
      commit: "abc1234", ...over,
    });
    const fake = () => ({ forYou: () => ({ items, chats: [] }), landedNotices: () => landed }) as unknown as Hive;
    const tick = () => hub.emit({ type: "turn.ended", cardId: "c1" });
    const waiting = (): ForYouItem => ({
      card: { id: "w1", projectId: "p1", title: "Waiting", lane: "build", state: "needs-you", moveError: null, queuePlace: null },
      projectName: "flux", projectColor: "blue", since: "2026-12-20T08:00:00.000Z", kind: "question", text: "Which?", pending: null,
      actions: [],
    } as unknown as ForYouItem);

    beforeEach(() => {
      landed = [];
      items = [];
    });

    it("sends each device one note, the iPhone opening Home and Chrome the card, and nothing more for the same wait", async () => {
      const { iphone, mac } = twoDevices();
      start(fake());
      landed = [notice()];
      tick();
      await waitFor(() => iphone.got().length === 1 && mac.got().length === 1);
      expect(mac.got()[0]).toMatchObject({
        title: "flux", body: "Adjustable printer font size\nLanded on main as abc1234.", path: "/cards/c1", tag: "hive-c1",
      });
      expect(iphone.got()[0]).toMatchObject({ path: "/", tag: "hive-c1" });
      tick();
      await quiet();
      expect(iphone.got()).toHaveLength(1);
      expect(mac.got()).toHaveLength(1);
    });

    it("sends again for the same card with a new landing time", async () => {
      const mac = addDevice("Mac · Chrome", "card");
      start(fake());
      landed = [notice()];
      tick();
      await waitFor(() => mac.got().length === 1);
      landed = [notice({ at: "2026-12-25T11:00:00.000Z", commit: "def5678" })];
      tick();
      await waitFor(() => mac.got().length === 2);
      expect(mac.got()[1]!.body).toContain("def5678");
    });

    it("skips a device whose Landed on main switch is off, and sends the others", async () => {
      const { iphone, mac } = twoDevices();
      start(fake());
      save((set) => {
        switches(mac.id)(set).kinds.landed = false;
      });
      landed = [notice()];
      tick();
      await waitFor(() => iphone.got().length === 1);
      await quiet();
      expect(mac.got()).toEqual([]);
    });

    it("is silenced for every device by a device in front under Stay quiet, for good", async () => {
      const { iphone, mac } = twoDevices();
      start(fake());
      presence.open("tab");
      notifier!.reportPresence("tab", true, iphone.id);
      landed = [notice()];
      tick();
      await waitFor(() => logs.filter((l) => l.includes("not sent")).length === 2);
      presence.close("tab");
      tick();
      await quiet();
      expect(iphone.got()).toEqual([]);
      expect(mac.got()).toEqual([]);
    });

    it("seeds a landing that's already current when the notifier starts, and never sends it", async () => {
      const mac = addDevice("Mac · Chrome", "card");
      landed = [notice()];
      start(fake());
      tick();
      await quiet();
      expect(mac.got()).toEqual([]);
    });

    it("carries the For you count in its badge and adds nothing to it", async () => {
      const iphone = addDevice("iPhone", "home");
      items = [waiting()];
      start(fake());
      landed = [notice()];
      tick();
      await waitFor(() => iphone.got().length === 1);
      expect(iphone.got()[0]!.badge).toEqual({ backend: "own", count: 1 });
    });

    it("reaches the Mac app over notification.show, and drops the held note once the card leaves Done", async () => {
      const app = push.register({ name: "Mac app", kind: "app" }, ORIGIN, []).id;
      start(fake());
      presence.open("app-tab");
      notifier!.reportPresence("app-tab", false, app);
      landed = [notice()];
      tick();
      const shows = () => events.filter((e) => e.type === "notification.show");
      await waitFor(() => shows().length === 1);
      expect(shows()[0]).toMatchObject({ device: app, note: { title: "flux", body: "Landed on main as abc1234.", tag: "hive-c1" } });
      expect(notifier!.heldFor(app)).toBe(1);
      landed = [];
      tick();
      await quiet();
      notifier!.reportPresence("app-tab", false, app);
      await quiet();
      expect(shows()).toHaveLength(1);
      expect(notifier!.heldFor(app)).toBe(0);
    });
  });

  describe("the badge (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md)", () => {
    const listing = (items: ForYouItem[], chats: ForYouChat[] = []) =>
      ({ forYou: () => ({ items, chats }), landedNotices: () => [] }) as unknown as Hive;
    const item = (id: string, projectId: string, kind = "question"): ForYouItem => ({
      card: { id, projectId, title: `Card ${id}`, lane: "build", state: "needs-you", moveError: null, queuePlace: null },
      projectName: "flux",
      projectColor: "blue",
      since: "2026-12-22T08:00:00.000Z",
      kind,
      text: "Round the font size up or down?",
      pending: null,
      actions: [],
    } as unknown as ForYouItem);
    const arrive = (items: ForYouItem[], next: ForYouItem) => {
      items.push(next);
      hub.emit({ type: "card.updated", card: next.card });
    };

    it("carries this backend's count of For you, paused cards included, less the device's hidden projects", async () => {
      const iphone = addDevice("iPhone", "home");
      label = "studio";
      const items: ForYouItem[] = [item("paused", "p1", "paused"), item("hidden", "p2")];
      push.setHidden(iphone.id, ["p2"]);
      start(listing(items));
      arrive(items, item("c1", "p1"));
      await waitFor(() => iphone.got().length === 1);
      expect(iphone.got()[0]).toMatchObject({ tag: "hive-c1", badge: { backend: "studio", count: 2 } });
    });

    it("counts a waiting chat, unless the device hides its project", async () => {
      const iphone = addDevice("iPhone", "home");
      const chat = (id: string, projectId: string) => ({
        chat: { id, projectId, title: `Chat ${id}` }, projectName: "flux", projectColor: "blue", projectIcon: null,
        since: "2026-12-23T08:00:00.000Z", text: "Which part?",
        pending: { id: `q-${id}`, kind: "question", questions: [] },
      }) as ForYouChat;
      push.setHidden(iphone.id, ["p2"]);
      const items: ForYouItem[] = [];
      start(listing(items, [chat("shown", "p1"), chat("hidden", "p2")]));
      arrive(items, item("c1", "p1"));
      await waitFor(() => iphone.got().length === 1);
      expect(iphone.got()[0]!.badge).toEqual({ backend: "own", count: 2 });
    });

    it("names the backend own without a label", async () => {
      const iphone = addDevice("iPhone", "home");
      const items: ForYouItem[] = [];
      start(listing(items));
      arrive(items, item("c1", "p1"));
      await waitFor(() => iphone.got().length === 1);
      expect(iphone.got()[0]!.badge).toEqual({ backend: "own", count: 1 });
    });

    it("counts again at each retry", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      const iphone = addDevice("iPhone", "home");
      iphone.svc.answer(503);
      const items: ForYouItem[] = [];
      start(listing(items));
      arrive(items, item("c1", "p1"));
      await waitFor(() => iphone.svc.calls.length === 1);
      expect(iphone.got()[0]!.badge).toEqual({ backend: "own", count: 1 });
      items.push(item("c2", "p1"), item("c3", "p1"));
      await vi.advanceTimersByTimeAsync(6_000);
      await waitFor(() => iphone.svc.calls.length >= 2);
      expect(iphone.got()[1]).toMatchObject({ tag: "hive-c1", badge: { backend: "own", count: 3 } });
    });

    it("sends null to a device whose Badge is off, and on the test notification", async () => {
      const iphone = addDevice("iPhone", "home");
      const items: ForYouItem[] = [item("c0", "p1")];
      start(listing(items));
      save((set) => {
        switches(iphone.id)(set).badge = false;
      });
      arrive(items, item("c1", "p1"));
      await waitFor(() => iphone.got().length === 1);
      expect(iphone.got()[0]!.badge).toBeNull();
      expect(await notifier!.testDevice(iphone.id)).toEqual({ ok: true });
      expect(iphone.got()[1]!.badge).toBeNull();
      save((set) => {
        switches(iphone.id)(set).badge = true;
      });
      expect(await notifier!.testDevice(iphone.id)).toEqual({ ok: true });
      expect(iphone.got()[2]!.badge).toEqual({ backend: "own", count: 2 });
    });

    it("takes a device's hidden projects: 400 for another shape, 404 for the Mac app or an unknown device", () => {
      const iphone = addDevice("iPhone", "home");
      const app = push.register({ name: "Mac app", kind: "app" }, ORIGIN, []).id;
      start();
      const updates = () => events.filter((e) => e.type === "settings.updated").length;
      const before = updates();
      expect(notifier!.setHidden(iphone.id, { hidden: ["p1"] })).toEqual({ ok: true });
      expect(updates()).toBe(before);
      expect(push.device(iphone.id)).toMatchObject({ hidden: ["p1"] });
      for (const bad of [null, {}, { hidden: "p1" }, { hidden: [1] }, { hidden: Array.from({ length: 501 }, (_, i) => `p${i}`) }]) {
        expect(() => notifier!.setHidden(iphone.id, bad), JSON.stringify(bad).slice(0, 40)).toThrow(expect.objectContaining({ status: 400 }));
      }
      expect(() => notifier!.setHidden(app, { hidden: [] })).toThrow(expect.objectContaining({ status: 404 }));
      expect(() => notifier!.setHidden("nobody", { hidden: [] })).toThrow(expect.objectContaining({ status: 404 }));
    });
  });

  describe("the Mac app (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md)", () => {
    type Show = Extract<HiveEvent, { type: "notification.show" }>;
    const listing = (items: ForYouItem[], chats: ForYouChat[] = []) =>
      ({ forYou: () => ({ items, chats }), landedNotices: () => [] }) as unknown as Hive;
    const question = (id = "c1", title = "Printer font size"): ForYouItem => ({
      card: { id, projectId: "p1", title, lane: "build", state: "needs-you", moveError: null, queuePlace: null },
      projectName: "flux",
      projectColor: "blue",
      since: "2026-12-20T08:00:00.000Z",
      kind: "question",
      text: "Round the font size up or down?",
      pending: null,
      actions: [],
    } as unknown as ForYouItem);
    const shows = () => events.filter((e): e is Show => e.type === "notification.show");
    const addApp = (name = "Mac app") => push.register({ name, kind: "app" }, ORIGIN, []).id;
    /** The app's page: a stream open on this backend, reporting under its device id. */
    const connect = (deviceId: string, inFront = false, tab = "app-tab") => {
      presence.open(tab);
      notifier!.reportPresence(tab, inFront, deviceId);
    };
    const arrive = (items: ForYouItem[], item: ForYouItem) => {
      items.push(item);
      hub.emit({ type: "card.updated", card: item.card });
    };
    const quietOff = () => save((set) => {
      set.quiet.on = false;
    });

    it("emits notification.show with the subtitle on its own and the path named after the backend, held until shown", async () => {
      const app = addApp();
      label = "studio";
      const items: ForYouItem[] = [];
      start(listing(items));
      connect(app);
      arrive(items, question());
      await waitFor(() => shows().length === 1);
      expect(shows()[0]).toEqual({
        type: "notification.show",
        device: app,
        note: {
          id: expect.any(String), title: "flux", subtitle: "Printer font size", body: "Round the font size up or down?",
          path: "/on/studio/cards/c1", tag: "hive-c1",
        },
      });
      expect(notifier!.heldFor(app)).toBe(1);
      await quiet();
      expect(shows()).toHaveLength(1);
    });

    it("doesn't look at For you again for notification.show", async () => {
      const app = addApp();
      start();
      await quiet();
      const forYou = vi.spyOn(hive, "forYou");
      hub.emit({
        type: "notification.show", device: app,
        note: { id: "n", title: "t", subtitle: "", body: "b", path: "/", tag: "x" },
      });
      await quiet();
      expect(forYou).not.toHaveBeenCalled();
    });

    it("is stopped by its switch, its kinds and its project's switch, like any device", async () => {
      db.insertProject({ id: "p1", name: "flux", path: "/flux", trustWarning: false, color: "blue" });
      const app = addApp();
      const items: ForYouItem[] = [];
      start(listing(items));
      connect(app);
      save((set) => {
        switches(app)(set).kinds.questions = false;
      });
      arrive(items, question("c1", "First"));
      await waitFor(() => logs.includes(`Notification for "First" to Mac app not sent: questions is off for it.`));
      save((set) => {
        switches(app)(set).kinds.questions = true;
        switches(app)(set).enabled = false;
      });
      arrive(items, question("c2", "Second"));
      await waitFor(() => logs.includes(`Notification for "Second" to Mac app not sent: its notifications are off.`));
      save((set) => {
        switches(app)(set).enabled = true;
      });
      db.setProjectNotifyOff("p1", [app]);
      arrive(items, question("c3", "Third"));
      await waitFor(() => logs.includes(`Notification for "Third" to Mac app not sent: its project is off for it.`));
      expect(shows()).toEqual([]);
      expect(notifier!.heldFor(app)).toBe(0);
    });

    it("counts a note sent once its page says it's shown, a refusal as its last failure, and ignores an unknown note", async () => {
      const app = addApp();
      const items: ForYouItem[] = [];
      start(listing(items));
      connect(app);
      arrive(items, question("c1"));
      await waitFor(() => shows().length === 1);
      expect(notifier!.shown(app, { note: "unknown", ok: true })).toEqual({ ok: true });
      expect(notifier!.heldFor(app)).toBe(1);
      expect(notifier!.settings().devices[0]).toMatchObject({ lastSentAt: null, lastFailure: null });
      notifier!.shown(app, { note: shows()[0]!.note.id, ok: true });
      expect(notifier!.heldFor(app)).toBe(0);
      expect(notifier!.settings().devices[0]!.lastSentAt).toEqual(expect.any(String));
      expect(logs).toContain(`Notification for "Printer font size" shown on Mac app.`);

      arrive(items, question("c2", "Second"));
      await waitFor(() => shows().length === 2);
      notifier!.shown(app, { note: shows()[1]!.note.id, ok: false, message: "Allow Claude Hive in System Settings › Notifications." });
      expect(notifier!.heldFor(app)).toBe(0);
      expect(notifier!.settings().devices[0]!.lastFailure).toMatchObject({
        message: "Allow Claude Hive in System Settings › Notifications.",
      });
      // A repeat of an answered note changes nothing.
      notifier!.shown(app, { note: shows()[1]!.note.id, ok: true });
      expect(notifier!.settings().devices[0]!.lastFailure).not.toBeNull();

      expect(() => notifier!.shown("nobody", { note: "n", ok: true })).toThrow(expect.objectContaining({ status: 404 }));
      const chrome = addDevice("Mac · Chrome", "card");
      expect(() => notifier!.shown(chrome.id, { note: "n", ok: true })).toThrow(expect.objectContaining({ status: 404 }));
    });

    // docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md: the hive's name in its own sentences, never in paths or tags.
    it("names a Linux hive by its name in the app's not-connected line, and keeps the label for paths and tags", async () => {
      const app = addApp();
      label = "studio";
      notifier = new Notifier({
        hive, db, hub, presence, push, settleMs: SETTLE, label: () => label, name: () => "Build box",
        log: () => {}, os: "linux",
      });
      expect(await notifier.testDevice(app)).toEqual({ ok: false, message: "The Mac app isn't connected to Build box." });
      connect(app);
      const answered = notifier.testDevice(app);
      expect(shows().at(-1)!.note).toMatchObject({ path: "/settings", tag: "hive-test-studio" });
      notifier.shown(app, { note: shows().at(-1)!.note.id, ok: true });
      await answered;
    });

    it("says the Mac on macOS whatever the hive's name", async () => {
      const app = addApp();
      notifier = new Notifier({
        hive, db, hub, presence, push, settleMs: SETTLE, label: () => label, name: () => "Build box", log: () => {},
        os: "macos",
      });
      expect(await notifier.testDevice(app)).toEqual({ ok: false, message: "The Mac app isn't connected to this Mac." });
    });

    it("schedules no pass for backend.updated", async () => {
      vi.useFakeTimers();
      const spy = vi.spyOn(hive, "forYou");
      start();
      await vi.advanceTimersByTimeAsync(SETTLE * 2);
      spy.mockClear();
      hub.emit({ type: "backend.updated", backend: { name: "Studio", label: null } });
      await vi.advanceTimersByTimeAsync(SETTLE * 3);
      expect(spy).not.toHaveBeenCalled();
    });

    it("answers the app's test: not connected, shown and never held, or no answer within 10 s", async () => {
      vi.useFakeTimers();
      const app = addApp();
      start();
      expect(await notifier!.testDevice(app)).toEqual({ ok: false, message: "The Mac app isn't connected to this Mac." });
      expect(notifier!.settings().devices[0]!.lastFailure).toMatchObject({ message: "The Mac app isn't connected to this Mac." });
      expect(shows()).toEqual([]);

      connect(app);
      const answered = notifier!.testDevice(app);
      const note = shows().at(-1)!.note;
      expect(note).toEqual({
        id: expect.any(String), title: "flux", subtitle: "Adjustable printer font size", body: "Round the font size up or down?",
        path: "/settings", tag: "hive-test-hive",
      });
      expect(notifier!.heldFor(app)).toBe(0);
      notifier!.shown(app, { note: note.id, ok: true });
      expect(await answered).toEqual({ ok: true });
      expect(notifier!.settings().devices[0]).toMatchObject({ lastSentAt: expect.any(String), lastFailure: null });

      const silent = notifier!.testDevice(app);
      await vi.advanceTimersByTimeAsync(9_999);
      notifier!.reportPresence("app-tab", false, app);
      expect(shows()).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(await silent).toEqual({ ok: false, message: "The Mac app didn't answer within 10 s." });
      // An answer after the 10 s is an unknown note.
      notifier!.shown(app, { note: shows()[1]!.note.id, ok: true });
      expect(notifier!.settings().devices[0]!.lastFailure).toMatchObject({ message: "The Mac app didn't answer within 10 s." });
    });

    it("holds a note while the app isn't connected, and sends it under the same id on each report until it's shown", async () => {
      const app = addApp();
      const items: ForYouItem[] = [];
      start(listing(items));
      quietOff();
      arrive(items, question());
      await waitFor(() => notifier!.heldFor(app) === 1);
      expect(shows()).toEqual([]);
      expect(logs).toContain(`Notification for "Printer font size" to Mac app held: the Mac app isn't connected. It goes out when it is.`);
      // Opened by hand, in front: with Stay quiet off, it shows.
      connect(app, true);
      expect(shows()).toHaveLength(1);
      const id = shows()[0]!.note.id;
      notifier!.reportPresence("app-tab", true, app);
      expect(shows().map((e) => e.note.id)).toEqual([id, id]);
      notifier!.shown(app, { note: id, ok: true });
      notifier!.reportPresence("app-tab", true, app);
      expect(shows()).toHaveLength(2);
    });

    it("drops a held note whose wait ended before the app reported in, and says why", async () => {
      const app = addApp();
      const items: ForYouItem[] = [];
      start(listing(items));
      quietOff();
      arrive(items, question());
      await waitFor(() => notifier!.heldFor(app) === 1);
      items.length = 0;
      connect(app);
      expect(shows()).toEqual([]);
      expect(notifier!.heldFor(app)).toBe(0);
      expect(logs).toContain(`Held notification for "Printer font size" to Mac app dropped: its wait ended.`);
    });

    it("drops a held note at 12 h, on the next report and on each check", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-20T08:00:00.000Z"));
      const app = addApp();
      const items: ForYouItem[] = [];
      start(listing(items), 0);
      quietOff();
      arrive(items, question("c1", "First"));
      await waitFor(() => notifier!.heldFor(app) === 1);
      vi.setSystemTime(new Date("2026-12-20T19:59:59.000Z"));
      connect(app);
      expect(shows()).toHaveLength(1);
      vi.setSystemTime(new Date("2026-12-20T20:00:00.000Z"));
      notifier!.reportPresence("app-tab", false, app);
      expect(shows()).toHaveLength(1);
      expect(notifier!.heldFor(app)).toBe(0);
      expect(logs).toContain(`Held notification for "First" to Mac app dropped: it's older than 12 h.`);

      presence.close("app-tab");
      arrive(items, question("c2", "Second"));
      await waitFor(() => notifier!.heldFor(app) === 1);
      vi.setSystemTime(new Date("2026-12-21T08:00:00.000Z"));
      hub.emit({ type: "card.updated", card: question("c2").card });
      await waitFor(() => notifier!.heldFor(app) === 0);
      expect(logs).toContain(`Held notification for "Second" to Mac app dropped: it's older than 12 h.`);
    });

    it("drops its held notes when the device is removed, by DELETE or a kept set, and on close()", async () => {
      const a = addApp();
      const b = addApp("Mac app 2");
      const c = addApp("Mac app 3");
      const items: ForYouItem[] = [];
      start(listing(items));
      quietOff();
      arrive(items, question());
      await waitFor(() => [a, b, c].every((id) => notifier!.heldFor(id) === 1));
      notifier!.removeDevice(a);
      expect(notifier!.heldFor(a)).toBe(0);
      save((set) => {
        set.removed.push(b);
      });
      expect(notifier!.heldFor(b)).toBe(0);
      expect(notifier!.heldFor(c)).toBe(1);
      notifier!.close();
      expect(notifier!.heldFor(c)).toBe(0);
    });

    it("with Stay quiet on, the app's own in-front report drops every held note", async () => {
      const app = addApp();
      const items: ForYouItem[] = [];
      start(listing(items));
      arrive(items, question("c1", "First"));
      arrive(items, question("c2", "Second"));
      await waitFor(() => notifier!.heldFor(app) === 2);
      connect(app, true);
      expect(shows()).toEqual([]);
      expect(notifier!.heldFor(app)).toBe(0);
      expect(logs).toContain(`Held notification for "First" to Mac app dropped: the hive is in front on Mac app.`);
    });

    it("with the app's tab in front under Stay quiet, a new wait notifies no device, Web Push devices included", async () => {
      const app = addApp();
      const mac = addDevice("Mac · Chrome", "card");
      const items: ForYouItem[] = [];
      start(listing(items));
      connect(app, true);
      arrive(items, question());
      await waitFor(() => logs.filter((l) => l.includes("not sent")).length === 2);
      await quiet();
      expect(shows()).toEqual([]);
      expect(mac.got()).toEqual([]);
      expect(logs).toContain(`Notification for "Printer font size" to Mac · Chrome not sent: the hive is in front on Mac app.`);
      expect(logs).toContain(`Notification for "Printer font size" to Mac app not sent: the hive is in front on Mac app.`);
    });
  });
});
