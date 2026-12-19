// The notifier (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, How to verify): a real Hive and project
// chats on a fake runner, and a fake sender and sounds, so nothing reaches Notification Center or the speakers. The
// settle delay is short here. The sound and texts: docs/specs/2026-11-30-notification-sounds-and-texts.md.
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ForYouItem, HiveEvent, SettingsResponse } from "@hive/shared";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { Notifier, PhonePush, Presence, TerminalNotifierSender, type LimitNotice } from "./notifications";
import type { RunResult } from "./notifications/sender";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import {
  FakeMacActivity, FakeProbe, type FakePushService, fakePushService, FakeRunner, FakeSender, FakeSounds, makeRepo,
  makeSpecFormat, type TempRepo, waitFor,
} from "./testing";

const SETTLE = 40;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Long enough for any wait to have settled and been sent. */
const quiet = () => pause(SETTLE * 5);
const signal = () => new AbortController().signal;
const role = (name: string): Role => ({ name, model: "opus", kind: "conversation", instructions: `Be the ${name}.` });
const ask = (question: string) => ({
  questions: [{ question, header: "Q", multiSelect: false, options: [{ label: "Yes", description: "" }, { label: "No", description: "" }] }],
});

describe("notifications", () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let chats: ProjectChats;
  let hive: Hive;
  let sender: FakeSender;
  let sounds: FakeSounds;
  let presence: Presence;
  /** The Mac's idle time and lock, as Presence reads them for Stay quiet. */
  let activity: FakeMacActivity;
  let notifier: Notifier | null;
  /** The iPhone's channel, when a test gives the notifier one. */
  let phone: PhonePush | undefined;
  /** The Mac's Tailscale page, when a test says the hive holds Tailscale's certificate. */
  let tailscalePage: (() => { origin: string; label: string } | null) | undefined;
  let logs: string[];
  let format: ReturnType<typeof makeSpecFormat>;
  let events: HiveEvent[];
  const repos: TempRepo[] = [];
  const hives: Hive[] = [];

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
      hive: over, chats, db, hub, sender, sounds, presence, ports: [4317, 5173], hivePort: 4317, settleMs,
      log: (message) => logs.push(message), limit, phone, tailscalePage,
    });
    return notifier;
  };

  beforeEach(() => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    events = [];
    hub.subscribe((e) => events.push(e));
    runner = new FakeRunner();
    format = makeSpecFormat();
    chats = new ProjectChats({ db, hub, runner, role, log: () => {} });
    hive = newHive();
    sender = new FakeSender();
    sounds = new FakeSounds();
    activity = new FakeMacActivity();
    presence = new Presence(activity);
    notifier = null;
    phone = undefined;
    tailscalePage = undefined;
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

  describe("a Refine card's first turn ends (How to verify 1)", () => {
    it("sends one notification in For you's words that opens the card, and nothing more while it waits", async () => {
      const p = await project();
      start();
      const { id } = await waiting(p.id);
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toEqual({
        title: "repo",
        subtitle: "Printer font size",
        message: "Reply to the product owner, or say Good.",
        open: `http://127.0.0.1:4317/cards/${id}`,
        group: `hive-${id}`,
        sound: "default",
      });
      hub.emit({ type: "card.updated", card: hive.board().cards[0]! });
      await quiet();
      expect(sender.sent).toHaveLength(1);
    });

    it("links to the origin the page reported, and plays no sound when Sound is off", async () => {
      const p = await project();
      start();
      presence.open("tab");
      notifier!.reportPresence("tab", false, false, "http://localhost:5173", "mac");
      await notifier!.patchSettings({ notifications: { sound: "none" } });
      const { id } = await waiting(p.id);
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toMatchObject({ open: `http://localhost:5173/cards/${id}`, sound: "none" });
    });
  });

  describe("the page in front, and one notification per wait (How to verify 2)", () => {
    it("stays quiet while a tab is in front, and sends once Stay quiet is off", async () => {
      const p = await project();
      start();
      presence.open("tab");
      notifier!.reportPresence("tab", true, false, "http://127.0.0.1:4317", "mac");
      const { id } = await waiting(p.id);
      await quiet();
      expect(sender.sent).toEqual([]);

      await notifier!.patchSettings({ quiet: { on: false } });
      await replyAndWait(id);
      await waitFor(() => sender.sent.length === 1);
      await quiet();
      expect(sender.sent).toHaveLength(1);
    });

    it("sends again once the tab's stream closes, since a closed page can't keep the hive quiet", async () => {
      const p = await project();
      start();
      presence.open("tab");
      notifier!.reportPresence("tab", true, false, undefined, "mac");
      presence.close("tab");
      await waiting(p.id);
      await waitFor(() => sender.sent.length === 1);
    });

    it("notifies a new wait on the same card again", async () => {
      const p = await project();
      start();
      const { id } = await waiting(p.id);
      await waitFor(() => sender.sent.length === 1);
      await replyAndWait(id);
      await waitFor(() => sender.sent.length === 2);
      await quiet();
      expect(sender.sent).toHaveLength(2);
    });

    it("sends nothing for a wait that ends within the settle delay", async () => {
      const p = await project();
      start(hive, 300);
      const { id, po } = await inRefine(p.id);
      await po.end();
      await hive.sendMessage(id, "Per printer.");
      await pause(700);
      expect(sender.sent).toEqual([]);
    });
  });

  // docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Ready, on Home.
  describe("an idea whose card lands", () => {
    it("sends one Ready for you notification once the card it waits for is on main", async () => {
      const p = await project();
      const a = hive.createCard(p.id, "Phase 1", "The first phase.").id;
      db.updateCard(a, { lane: "ship", state: "working" });
      const b = hive.createCard(p.id, "Phase 2", "The second phase.", null, undefined, a).id;
      start();
      await quiet();
      expect(sender.sent).toEqual([]);
      const landing = hive as unknown as { finishLanding(id: string, landed: object): Promise<void> };
      await landing.finishLanding(a, {
        commit: "abc1234def", subject: "Phase 1", base: "main", remote: false, checkout: "updated",
      });
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toMatchObject({
        subtitle: "Phase 2", message: "“Phase 1” is on main. Start it when you're ready.", group: `hive-${b}`,
      });
      hub.emit({ type: "card.updated", card: hive.board().cards.find((c) => c.id === b)! });
      await quiet();
      expect(sender.sent).toHaveLength(1);
    });
  });

  describe("a restart, and project chats (How to verify 3)", () => {
    it("sends nothing for what was already waiting when the notifier starts", async () => {
      const p = await project();
      await waiting(p.id, "First");
      await waiting(p.id, "Second");
      expect(hive.forYou().items).toHaveLength(2);
      start();
      await quiet();
      expect(sender.sent).toEqual([]);
    });

    it("still notifies a turn the restart cut off, once recovery stops the card", async () => {
      const p = await project();
      await waiting(p.id, "Waiting");
      const cut = await inRefine(p.id, "Cut off");
      // The hive stops while the product owner's turn runs; a new one starts on the same database.
      const restarted = newHive();
      start(restarted);
      restarted.recoverAfterRestart();
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toMatchObject({
        subtitle: "Cut off",
        message: expect.stringContaining("cut off"),
        open: `http://127.0.0.1:4317/cards/${cut.id}`,
      });
      await quiet();
      expect(sender.sent).toHaveLength(1);
    });

    it("sends a project chat's question, titled with the chat, opening the chat", async () => {
      const p = await project();
      start();
      const { id } = chats.create(p.id, "Explain the board to me. Then ask.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part should I explain?"), signal());
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toEqual({
        title: "repo",
        subtitle: `Chat: ${chats.detail(id).title}`,
        message: "Which part should I explain?",
        open: `http://127.0.0.1:4317/projects/${p.id}/chat/${id}`,
        group: `hive-${id}`,
        sound: "default",
      });
    });

    it("seeds a chat's question that was waiting at startup", async () => {
      const p = await project();
      chats.create(p.id, "Explain the board to me.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part?"), signal());
      await waitFor(() => db.listChats()[0]!.pending !== null);
      start();
      await quiet();
      expect(sender.sent).toEqual([]);
    });
  });

  describe("the switches (How to verify 4)", () => {
    it("silences Your turn while another project's card question still notifies, and never sends the silenced wait", async () => {
      const a = await project();
      const b = await project();
      start();
      await notifier!.patchSettings({ notifications: { kinds: { "your-turn": false } } });
      await waiting(a.id, "Quiet");
      const asking = await inRefine(b.id, "Asking");
      void asking.po.handlers.canUseTool("AskUserQuestion", ask("Per printer or all?"), signal());
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toMatchObject({ subtitle: "Asking", message: "Per printer or all?" });

      await notifier!.patchSettings({ notifications: { kinds: { "your-turn": true } } });
      await quiet();
      expect(sender.sent).toHaveLength(1);
    });

    it("silences a project switched off, and leaves it silenced when switched back on", async () => {
      const a = await project();
      const b = await project();
      start();
      hive.updateProject(a.id, { notify: false });
      await waiting(a.id, "Quiet");
      await waiting(b.id, "Loud");
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toMatchObject({ subtitle: "Loud" });
      hive.updateProject(a.id, { notify: true });
      await quiet();
      expect(sender.sent).toHaveLength(1);
    });

    it("sends nothing while notifications are off, and nothing later for what waited meanwhile", async () => {
      const p = await project();
      start();
      await notifier!.patchSettings({ notifications: { enabled: false } });
      const { id } = await waiting(p.id);
      await quiet();
      await notifier!.patchSettings({ notifications: { enabled: true } });
      await quiet();
      expect(sender.sent).toEqual([]);
      await replyAndWait(id);
      await waitFor(() => sender.sent.length === 1);
    });

    it("sends nothing when the helper can't be used", async () => {
      const p = await project();
      sender.state = { ...sender.state, helper: null };
      start();
      await waiting(p.id);
      await quiet();
      expect(sender.sent).toEqual([]);
    });

    it("cuts a message over 200 characters, with an ellipsis", async () => {
      const p = await project();
      start();
      const { po } = await inRefine(p.id);
      await po.end({ kind: "error", message: `The turn failed: ${"x".repeat(300)}` });
      await waitFor(() => sender.sent.length === 1);
      const message = sender.sent[0]!.message;
      expect([...message]).toHaveLength(200);
      expect(message.endsWith("…")).toBe(true);
      expect(message.startsWith("The turn failed: xxx")).toBe(true);
    });

    it("sends settings.updated with the failure when a send fails", async () => {
      const p = await project();
      sender.next = { ok: false, message: "Notifications are turned off for this application." };
      start();
      await waiting(p.id);
      await waitFor(() => events.some((e) => e.type === "settings.updated" && e.settings.status.lastFailure !== null));
      const update = events.findLast((e) => e.type === "settings.updated") as { settings: SettingsResponse };
      expect(update.settings.status.lastFailure).toMatchObject({
        message: "Notifications are turned off for this application.",
      });
      expect(update.settings.notifications.enabled).toBe(true);
    });
  });

  // ---------- The iPhone's channel (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, How to verify 4) ----------

  describe("the iPhone's channel", () => {
    const ORIGIN = "https://mac.tail1234.ts.net:4317";
    let push: FakePushService;

    /** An iPhone that turned notifications on, its pushes taken by the fake push service. */
    const withPhone = () => {
      push = fakePushService();
      phone = new PhonePush({ db, fetch: push.fetch, log: () => {} });
      phone.subscribe(push.subscription(), ORIGIN);
    };

    /** A card whose product owner asks a question: a Questions wait. */
    async function asking(projectId: string, title = "Asking", question = "Per printer or all?") {
      const card = await inRefine(projectId, title);
      void card.po.handlers.canUseTool("AskUserQuestion", ask(question), signal());
      return card;
    }

    it("sends a card's question to the Mac and the iPhone once each, in the same words, the iPhone opening Home and the Mac the card", async () => {
      const p = await project();
      withPhone();
      start();
      const { id } = await asking(p.id);
      await waitFor(() => sender.sent.length === 1 && push.calls.length === 1);
      const mac = sender.sent[0]!;
      expect(mac).toMatchObject({ title: "repo", subtitle: "Asking", message: "Per printer or all?" });
      expect(mac.open).toBe(`http://127.0.0.1:4317/cards/${id}`);
      expect(push.calls[0]!.payload).toEqual({
        title: mac.title, body: `${mac.subtitle}\n${mac.message}`, path: "/", tag: `hive-${id}`,
      });
      expect(push.calls[0]!.claims).toMatchObject({ sub: ORIGIN });
      await quiet();
      expect(sender.sent).toHaveLength(1);
      expect(push.calls).toHaveLength(1);
    });

    it("sends a project chat's question to the iPhone opening Home, and to the Mac opening the chat", async () => {
      const p = await project();
      withPhone();
      start();
      const { id } = chats.create(p.id, "Explain the board to me. Then ask.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part should I explain?"), signal());
      await waitFor(() => sender.sent.length === 1 && push.calls.length === 1);
      expect(sender.sent[0]!.open).toBe(`http://127.0.0.1:4317/projects/${p.id}/chat/${id}`);
      expect(push.calls[0]!.payload).toMatchObject({ path: "/", tag: `hive-${id}` });
    });

    it("sends the usage limit to the iPhone opening Home, and to the Mac opening the card", async () => {
      const p = await project();
      withPhone();
      const mk = (key: string) => ({
        key, cardId: "card-1", projectId: p.id, project: "repo", card: "Printer font size",
        lane: "Build", what: "5-hour limit hit \u00b7 resets 15:50",
      }) as LimitNotice;
      let current: LimitNotice | null = mk("limit:five_hour@old");
      start(hive, SETTLE, { notice: () => current });
      current = mk("limit:five_hour@new");
      hub.emit({
        type: "usage.updated",
        usage: { status: "ok", account: null, windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null, others: [] },
      });
      await waitFor(() => sender.sent.length === 1 && push.calls.length === 1);
      expect(sender.sent[0]!.open).toBe("http://127.0.0.1:4317/cards/card-1");
      expect(push.calls[0]!.payload).toMatchObject({ path: "/", tag: "hive-usage-limit" });
    });

    // docs/specs/2026-12-03-pause-before-build.md, While it's paused: a null kind is no wait at all. Paused by the switch
    // through Review & sign off, a sign-off you didn't press (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
    it("sends a paused card to neither the Mac nor the iPhone, with every switch on, while a stuck card beside it sends", async () => {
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
      withPhone();
      start();
      await quiet();
      const seeded = sender.sent.length;

      hive.review(id, undefined, { signoff: true });
      await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
      await waitFor(() => hive.forYou().items.some((i) => i.card.id === id && i.kind === "paused"));
      const stuck = await inRefine(p.id, "Stuck");
      await stuck.po.end({ kind: "error", message: "The product owner failed." });
      await waitFor(() => sender.sent.length === seeded + 1 && push.calls.length === 1);
      await quiet();
      expect(presence.anyInFront()).toBe(false);
      expect(sender.sent.slice(seeded).map((n) => n.subtitle)).toEqual(["Stuck"]);
      expect(push.calls.map((c) => (c.payload as { tag: string }).tag)).toEqual([`hive-${stuck.id}`]);
    });

    // docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, How to verify 3: either device holds back both.
    it("sends neither the iPhone nor the Mac anything while the iPhone's app is in front", async () => {
      const p = await project();
      withPhone();
      start();
      presence.open("app", "device");
      notifier!.reportPresence("app", true, true, "https://mac.tail1234.ts.net:4317", "device");
      await asking(p.id);
      await waitFor(() => logs.some((l) => l.startsWith(`Notification for "Asking"`)));
      await quiet();
      expect(sender.sent).toHaveLength(0);
      expect(push.calls).toHaveLength(0);
      expect(logs).toContain(`iPhone notification for "Asking" not sent: the hive's app is in front on the iPhone.`);
      expect(logs).toContain(`Notification for "Asking" not sent: the hive's app is in front on the iPhone.`);
      expect(activity.reads).toBe(0);
    });

    it("doesn't let an app report older than 60 s, or Safari in front, hold either device back", async () => {
      const p = await project();
      withPhone();
      start();
      presence.open("app", "device");
      presence.report("app", true, true, Date.now() - 61_000);
      presence.open("safari", "device");
      presence.report("safari", true, false);
      await asking(p.id);
      await waitFor(() => sender.sent.length === 1 && push.calls.length === 1);
    });

    it("holds back only the iPhone on an app report 40 s old, and the Mac sends", async () => {
      const p = await project();
      withPhone();
      start();
      presence.open("app", "device");
      presence.report("app", true, true, Date.now() - 40_000);
      await asking(p.id);
      await waitFor(() => sender.sent.length === 1);
      await quiet();
      expect(push.calls).toHaveLength(0);
      expect(logs).toContain(`iPhone notification for "Asking" not sent: the hive's app is in front on the iPhone.`);
    });

    // docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, How to verify 2.
    it("sends neither the Mac nor the iPhone anything while the Mac's page is in front and you're at the Mac", async () => {
      const p = await project();
      withPhone();
      start();
      presence.open("mac", "mac");
      notifier!.reportPresence("mac", true, false, "http://127.0.0.1:4317", "mac");
      await asking(p.id);
      await waitFor(() => logs.some((l) => l.startsWith(`iPhone notification for "Asking"`)) &&
        logs.some((l) => l.startsWith(`Notification for "Asking"`)));
      await quiet();
      expect(sender.sent).toHaveLength(0);
      expect(push.calls).toHaveLength(0);
      expect(logs).toContain(`Notification for "Asking" not sent: the hive's page is in front on the Mac.`);
      expect(logs).toContain(`iPhone notification for "Asking" not sent: the hive's page is in front on the Mac.`);
    });

    const offs: [string, () => Promise<unknown>][] = [
      ["Questions off under the iPhone's kinds", () => notifier!.patchSettings({ phone: { kinds: { questions: false } } })],
      ["the iPhone's all switch off", () => notifier!.patchSettings({ phone: { enabled: false } })],
    ];
    for (const [what, turnOff] of offs) {
      it(`notifies only the Mac with ${what}`, async () => {
        const p = await project();
        withPhone();
        start();
        await turnOff();
        await asking(p.id);
        await waitFor(() => sender.sent.length === 1);
        await quiet();
        expect(push.calls).toHaveLength(0);
      });
    }

    it("notifies only the Mac for a project whose iPhone switch is off", async () => {
      const a = await project();
      const b = await project();
      withPhone();
      start();
      hive.updateProject(a.id, { notifyPhone: false });
      await asking(a.id, "Quiet on the iPhone");
      await asking(b.id, "Loud");
      await waitFor(() => sender.sent.length === 2 && push.calls.length === 1);
      expect(push.calls[0]!.payload).toMatchObject({ body: "Loud\nPer printer or all?" });
    });

    it("leaves the Mac's switches to the Mac: Questions off on the Mac still sends the iPhone", async () => {
      const p = await project();
      withPhone();
      start();
      await notifier!.patchSettings({ notifications: { kinds: { questions: false } } });
      await asking(p.id);
      await waitFor(() => push.calls.length === 1);
      await quiet();
      expect(sender.sent).toHaveLength(0);
    });

    it("sends nothing to the iPhone, and says why, before an iPhone turned notifications on", async () => {
      const p = await project();
      start();
      await asking(p.id);
      await waitFor(() => sender.sent.length === 1);
      expect(logs).toContain(`iPhone notification for "Asking" not sent: no iPhone has turned notifications on.`);
    });

    it("tries a 503 again after 5 s, 30 s and 2 min, and the last failure is the iPhone's", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      const p = await project();
      withPhone();
      for (let i = 0; i < 4; i++) push.answer(503, JSON.stringify({ reason: "ServiceUnavailable" }));
      start();
      await asking(p.id);
      await waitFor(() => push.calls.length === 1);
      expect(phone!.status().lastFailure).toBeNull();
      // Each try is timed from the end of the one before; the clock also runs on in real time, hence the margins.
      await vi.advanceTimersByTimeAsync(4_000);
      expect(push.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      await waitFor(() => push.calls.length === 2);
      await vi.advanceTimersByTimeAsync(27_000);
      expect(push.calls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(4_000);
      await waitFor(() => push.calls.length === 3);
      await vi.advanceTimersByTimeAsync(115_000);
      expect(push.calls).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(6_000);
      await waitFor(() => push.calls.length === 4);
      await waitFor(() => phone!.status().lastFailure !== null);
      expect(push.calls.map((c) => (c.payload as { path: string }).path)).toEqual(["/", "/", "/", "/"]);
      expect(phone!.status().lastFailure!.message).toBe("Apple's push service answered 503: ServiceUnavailable");
      await vi.advanceTimersByTimeAsync(300_000);
      expect(push.calls).toHaveLength(4);
      expect(sender.sent).toHaveLength(1);
      expect(events.some((e) => e.type === "settings.updated" && e.settings.phone.status.lastFailure !== null)).toBe(true);
    });

    it("sends a retry that passes, and records no failure", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      const p = await project();
      withPhone();
      push.answer(429);
      start();
      await asking(p.id);
      await waitFor(() => push.calls.length === 1);
      await vi.advanceTimersByTimeAsync(5_500);
      await waitFor(() => push.calls.length === 2);
      await waitFor(() => phone!.status().lastSentAt !== null);
      expect(phone!.status().lastFailure).toBeNull();
    });

    const drops: [string, string, (id: string) => Promise<unknown> | unknown][] = [
      ["the wait ends", "its wait ended", (id) => hive.sendMessage(id, "Per printer.")],
      ["an iPhone switch goes off", "the iPhone's notifications are off", () => notifier!.patchSettings({ phone: { enabled: false } })],
      ["the app comes to the front", "the hive's app is in front on the iPhone", () => {
        presence.open("app", "device");
        presence.report("app", true, true);
      }],
      ["the Mac's page comes to the front", "the hive's page is in front on the Mac", () => {
        presence.open("mac", "mac");
        presence.report("mac", true);
      }],
    ];
    for (const [what, why, end] of drops) {
      it(`drops a retry once ${what}`, async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
        const p = await project();
        withPhone();
        push.answer(503);
        start();
        const { id } = await asking(p.id);
        await waitFor(() => push.calls.length === 1);
        await end(id);
        await vi.advanceTimersByTimeAsync(200_000);
        expect(push.calls).toHaveLength(1);
        expect(logs).toContain(`iPhone notification for "Asking" not tried again: ${why}.`);
      });
    }

    it("clears the retries on close(), and the Mac's channel still sends once with no retry", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      const p = await project();
      withPhone();
      push.answer(503);
      sender.next = { ok: false, message: "boom" };
      start();
      await asking(p.id);
      await waitFor(() => push.calls.length === 1 && sender.sent.length === 1);
      notifier!.close();
      await vi.advanceTimersByTimeAsync(200_000);
      expect(push.calls).toHaveLength(1);
      expect(sender.sent).toHaveLength(1);
    });

    it("doesn't hold the Mac's notification while the iPhone's send hangs", async () => {
      const p = await project();
      push = fakePushService();
      phone = new PhonePush({ db, fetch: push.fetch, log: () => {}, timeoutMs: 60_000 });
      phone.subscribe(push.subscription(), ORIGIN);
      push.hang();
      start();
      await asking(p.id);
      await waitFor(() => push.calls.length === 1 && sender.sent.length === 1);
    });

    // docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md: the hive in front on either device holds back
    // both, the Mac's page only while you've used the Mac within the idle limit and it isn't locked.
    describe("one Stay quiet for both devices", () => {
      const macInFront = () => {
        presence.open("mac", "mac");
        notifier!.reportPresence("mac", true, false, "http://127.0.0.1:4317", "mac");
      };
      const appInFront = () => {
        presence.open("app", "device");
        notifier!.reportPresence("app", true, true, "https://mac.tail1234.ts.net:4317", "device");
      };
      /** Both channels have had their say on the wait: sent or held back. */
      const bothDecided = (card = "Asking") => waitFor(() =>
        (sender.sent.length > 0 || logs.some((l) => l.startsWith(`Notification for "${card}"`))) &&
        (push.calls.length > 0 || logs.some((l) => l.startsWith(`iPhone notification for "${card}"`))));

      it("names both devices when the hive is in front on both", async () => {
        const p = await project();
        withPhone();
        start();
        macInFront();
        appInFront();
        await asking(p.id);
        await bothDecided();
        await quiet();
        expect(sender.sent).toHaveLength(0);
        expect(push.calls).toHaveLength(0);
        expect(logs).toContain(`Notification for "Asking" not sent: the hive is in front on the Mac and on the iPhone.`);
        expect(logs).toContain(`iPhone notification for "Asking" not sent: the hive is in front on the Mac and on the iPhone.`);
      });

      it("sends both while only a Safari tab is in front on the iPhone (How to verify 3)", async () => {
        const p = await project();
        withPhone();
        start();
        presence.open("safari", "device");
        notifier!.reportPresence("safari", true, false, "https://mac.tail1234.ts.net:4317", "device");
        await asking(p.id);
        await waitFor(() => sender.sent.length === 1 && push.calls.length === 1);
      });

      const away: [string, () => Promise<unknown> | void][] = [
        ["you haven't touched the Mac for longer than the limit", async () => {
          await notifier!.patchSettings({ quiet: { idleMinutes: 1 } });
          activity.value = { idleMs: 61_000, locked: false };
        }],
        ["the Mac is locked", () => {
          activity.value = { idleMs: 0, locked: true };
        }],
        ["the Mac's idle time can't be read", () => {
          activity.value = null;
        }],
      ];
      for (const [what, setUp] of away) {
        it(`sends both while the Mac's page is in front but ${what} (How to verify 4)`, async () => {
          const p = await project();
          withPhone();
          start();
          await setUp();
          macInFront();
          await asking(p.id);
          await waitFor(() => sender.sent.length === 1 && push.calls.length === 1);
          expect(activity.reads).toBeGreaterThan(0);
        });
      }

      it("holds back both when you've used the Mac just under the limit", async () => {
        const p = await project();
        withPhone();
        start();
        await notifier!.patchSettings({ quiet: { idleMinutes: 1 } });
        activity.value = { idleMs: 59_000, locked: false };
        macInFront();
        await asking(p.id);
        await bothDecided();
        await quiet();
        expect(sender.sent).toHaveLength(0);
        expect(push.calls).toHaveLength(0);
      });

      it("sends both while Stay quiet is off, with the hive in front on both, and reads nothing", async () => {
        const p = await project();
        withPhone();
        start();
        await notifier!.patchSettings({ quiet: { on: false } });
        macInFront();
        appInFront();
        await asking(p.id);
        await waitFor(() => sender.sent.length === 1 && push.calls.length === 1);
        expect(activity.reads).toBe(0);
      });

      it("keeps the step: a project switched off on the iPhone says so, not where the hive is in front", async () => {
        const p = await project();
        withPhone();
        start();
        hive.updateProject(p.id, { notifyPhone: false });
        macInFront();
        await asking(p.id);
        await bothDecided();
        expect(logs).toContain(`iPhone notification for "Asking" not sent: its project is off on the iPhone.`);
        expect(logs).toContain(`Notification for "Asking" not sent: the hive's page is in front on the Mac.`);
      });
    });
  });

  // docs/specs/2026-12-19-several-backends-in-one-page.md, Notifications and presence.
  describe("the Mac's Tailscale page", () => {
    const TS = { origin: "https://mac.tail4a2b.ts.net:4317", label: "mac" };

    it("opens a card and a chat at the named path while the certificate is held, and the iPhone still Home", async () => {
      const p = await project();
      tailscalePage = () => TS;
      const push = fakePushService();
      phone = new PhonePush({ db, fetch: push.fetch, log: () => {} });
      phone.subscribe(push.subscription(), TS.origin);
      start();
      const { id } = await waiting(p.id);
      const chat = chats.create(p.id, "Explain the board to me. Then ask.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part?"), signal());
      await waitFor(() => sender.sent.length === 2 && push.calls.length === 2);
      expect(sender.sent.map((n) => n.open).sort()).toEqual([
        `${TS.origin}/on/mac/cards/${id}`, `${TS.origin}/on/mac/projects/${p.id}/chat/${chat.id}`,
      ].sort());
      for (const call of push.calls) expect(call.payload).toMatchObject({ path: "/" });
    });

    it("opens the test notification at the Tailscale page's Settings, unnamed", async () => {
      tailscalePage = () => TS;
      start();
      await notifier!.test();
      expect(sender.sent[0]!.open).toBe("https://mac.tail4a2b.ts.net:4317/settings");
    });

    it("opens the stored origin and the unnamed path without the certificate", async () => {
      const p = await project();
      tailscalePage = () => null;
      start();
      const { id } = await waiting(p.id);
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]!.open).toBe(`http://127.0.0.1:4317/cards/${id}`);
      await notifier!.test();
      expect(sender.sent.at(-1)!.open).toBe("http://127.0.0.1:4317/settings");
    });
  });

  describe("settings and the test notification", () => {
    it("serves the switches with a fresh status, and sends settings.updated on every patch", async () => {
      start();
      const before = await notifier!.settings();
      expect(before.notifications.enabled).toBe(true);
      expect(sender.statusCalls.at(-1)).toEqual({ fresh: true });
      events.length = 0;
      const after = await notifier!.patchSettings({ notifications: { sound: "none" } });
      expect(after.notifications.sound).toBe("none");
      expect(after.sounds).toEqual(["Basso", "Glass", "Hero", "Tink"]);
      expect(events).toEqual([{ type: "settings.updated", settings: after }]);
      await expect(notifier!.patchSettings({ notifications: { sound: "off" } })).rejects.toMatchObject({ status: 400 });
      await expect(notifier!.patchSettings({ notifications: { sound: false } })).rejects.toMatchObject({ status: 400 });
    });

    it("sends a test that reads as the card example and opens Settings, whatever the switches say", async () => {
      start();
      await notifier!.patchSettings({ notifications: { enabled: false } });
      expect(await notifier!.test()).toEqual({ ok: true });
      expect(sender.sent).toEqual([{
        title: "flux", subtitle: "Adjustable printer font size", message: "Round the font size up or down?",
        open: "http://127.0.0.1:4317/settings", group: "hive-test", sound: "default",
      }]);
      sender.next = { ok: false, message: "boom" };
      expect(await notifier!.test()).toEqual({ ok: false, message: "boom" });
    });

    it("fills the test with the saved texts and plays the saved sound (How to verify 2)", async () => {
      start();
      await notifier!.patchSettings({ notifications: { sound: "Glass", texts: { title: "{project} · {lane}", message: "{kind}: {what}" } } });
      expect(await notifier!.test()).toEqual({ ok: true });
      expect(sender.sent).toEqual([{
        title: "flux · Build", subtitle: "Adjustable printer font size", message: "Questions: Round the font size up or down?",
        open: "http://127.0.0.1:4317/settings", group: "hive-test", sound: "Glass",
      }]);
    });

    it("looks for the helper afresh before a test send, so an install or uninstall since the page loaded counts", async () => {
      const files = new Set<string>();
      const runs: string[][] = [];
      const ok: RunResult = { code: 0, stdout: "", stderr: "", timedOut: false, error: null };
      const real = new TerminalNotifierSender({
        platform: "darwin",
        exists: (path) => files.has(path),
        run: async (file, args) => {
          if (!files.has(file)) return { ...ok, code: null, error: `spawn ${file} ENOENT` };
          runs.push(args);
          return args[0] === "-version" ? { ...ok, stdout: "terminal-notifier 3.1.0.\n" } : ok;
        },
        path: "/usr/bin",
        now: () => new Date(),
        log: () => {},
        image: null,
      });
      notifier = new Notifier({
        hive, chats, db, hub, sender: real, sounds, presence, ports: [4317], hivePort: 4317, settleMs: SETTLE, log: () => {},
      });

      // The page loads: not installed. You install it, and press Send a test notification within the minute.
      expect((await notifier.settings()).status.helper).toBeNull();
      files.add("/opt/homebrew/bin/terminal-notifier");
      expect(await notifier.test()).toEqual({ ok: true });
      expect(runs.some((args) => args.includes("Adjustable printer font size"))).toBe(true);

      // The page loads again: installed. You uninstall it, and press the button again within the minute.
      expect((await notifier.settings()).status.helper).not.toBeNull();
      files.clear();
      expect(await notifier.test()).toEqual({ ok: false, message: "terminal-notifier isn't installed, so nothing is sent." });
      const after = await notifier.settings();
      expect(after.status).toMatchObject({ helper: null, lastFailure: null });
    });

    // docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, The setting.
    it("saves Stay quiet, answers it, and sends settings.updated", async () => {
      start();
      expect((await notifier!.settings()).quiet).toEqual({ on: true, idleMinutes: 3 });
      events.length = 0;
      const after = await notifier!.patchSettings({ quiet: { idleMinutes: 5 } });
      expect(after.quiet).toEqual({ on: true, idleMinutes: 5 });
      expect(events).toEqual([{ type: "settings.updated", settings: after }]);
      expect((await notifier!.patchSettings({ quiet: { on: false } })).quiet).toEqual({ on: false, idleMinutes: 5 });
      expect(db.getSetting("stayQuiet")).toEqual({ on: false, idleMinutes: 5 });
      expect(after.notifications).not.toHaveProperty("quietInFront");
      expect(after.phone.notifications).not.toHaveProperty("quietInFront");
    });

    it("refuses the old Stay quiet switches, a bad quiet, and a body with none of the three, saving nothing", async () => {
      start();
      await expect(notifier!.patchSettings({ notifications: { quietInFront: false } })).rejects.toMatchObject({ status: 400 });
      await expect(notifier!.patchSettings({ phone: { quietInFront: false } })).rejects.toMatchObject({ status: 400 });
      await expect(notifier!.patchSettings({ quiet: { idleMinutes: 0 } })).rejects.toMatchObject({ status: 400 });
      await expect(notifier!.patchSettings({ quiet: "on" })).rejects.toMatchObject({ status: 400 });
      await expect(notifier!.patchSettings({})).rejects.toMatchObject({
        status: 400, message: "Send { notifications }, { phone } or { quiet } with the settings to change.",
      });
      events.length = 0;
      await expect(notifier!.patchSettings({
        notifications: { sound: "none" }, phone: { enabled: false }, quiet: { idleMinutes: 61 },
      })).rejects.toMatchObject({ status: 400 });
      expect(db.getSetting("notifications")).toBeUndefined();
      expect(db.getSetting("phoneNotifications")).toBeUndefined();
      expect(db.getSetting("stayQuiet")).toBeUndefined();
      expect(events).toEqual([]);
    });

    it("drops a saved page origin on a port this run doesn't use", () => {
      db.setSetting("pageOrigin", "http://127.0.0.1:5999");
      start();
      expect(db.getSetting("pageOrigin")).toBeUndefined();
    });
  });

  describe("the sound and the texts (docs/specs/2026-11-30-notification-sounds-and-texts.md)", () => {
    /** A For you that lists what the test puts in it, for a card in a lane the real board would take long to reach. */
    const listing = (items: ForYouItem[]) => ({ forYou: () => ({ items }) }) as unknown as Hive;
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

    it("sends a Build card's question with the picked sound and its own project and lane (How to verify 2)", async () => {
      const items: ForYouItem[] = [];
      start(listing(items));
      await notifier!.patchSettings({ notifications: { sound: "Glass", texts: { title: "{project} · {lane}", subtitle: "{card} ({kind})" } } });
      items.push(buildQuestion());
      hub.emit({ type: "card.updated", card: buildQuestion().card });
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toEqual({
        title: "flux · Build",
        subtitle: "Printer font size (Questions)",
        message: "Round the font size up or down?",
        open: "http://127.0.0.1:4317/cards/c1",
        group: "hive-c1",
        sound: "Glass",
      });
    });

    it("applies texts saved during the settle delay to the wait that's sent", async () => {
      const items: ForYouItem[] = [];
      start(listing(items), SETTLE * 3);
      items.push(buildQuestion({ card: { ...buildQuestion().card, lane: "tryit" }, kind: "try-it", text: "Try the app." }));
      hub.emit({ type: "card.updated", card: buildQuestion().card });
      await pause(SETTLE);
      expect(sender.sent).toEqual([]);
      await notifier!.patchSettings({ notifications: { texts: { title: "{lane}: {project}" } } });
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toMatchObject({ title: "Try it: flux", subtitle: "Printer font size", message: "Try the app." });
    });

    it("fills a project chat's lane as empty and its kind as Project chat questions, and leaves an empty subtitle out (How to verify 3)", async () => {
      const p = await project();
      start();
      await notifier!.patchSettings({ notifications: { texts: { title: "[{lane}] {project}", subtitle: "", message: "{kind} · {what}" } } });
      chats.create(p.id, "Explain the board to me. Then ask.");
      void runner.last.handlers.canUseTool("AskUserQuestion", ask("Which part should I explain?"), signal());
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toMatchObject({
        title: "[] repo",
        subtitle: "",
        message: "Project chat questions · Which part should I explain?",
      });
    });

    it("sends, and shows, a stored sound missing from the folder as macOS default, and keeps it stored", async () => {
      const p = await project();
      db.setSetting("notifications", { sound: "Glass" });
      sounds.sounds = ["Basso"];
      start();
      expect((await notifier!.settings()).notifications.sound).toBe("default");
      const patched = await notifier!.patchSettings({ notifications: { enabled: true } });
      expect(patched.notifications.sound).toBe("default");
      expect(db.getSetting<{ sound: unknown }>("notifications")!.sound).toBe("Glass");
      await waiting(p.id);
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]!.sound).toBe("default");
      // The sound comes back, and so does the choice.
      sounds.sounds = ["Basso", "Glass"];
      expect((await notifier!.settings()).notifications.sound).toBe("Glass");
    });

    it("reads an old Sound switch as None or macOS default, and the untouched texts as today's (How to verify 1)", async () => {
      start();
      db.setSetting("notifications", { sound: false });
      expect((await notifier!.settings()).notifications).toMatchObject({
        sound: "none", texts: { title: "{project}", subtitle: "{card}", message: "{what}" },
      });
      db.setSetting("notifications", { sound: true });
      expect((await notifier!.settings()).notifications.sound).toBe("default");
    });

    it("plays a listed sound through the sounds, whatever the switches say, and touches no setting (How to verify 1)", async () => {
      start();
      await notifier!.patchSettings({ notifications: { enabled: false } });
      const before = db.getSetting("notifications");
      events.length = 0;
      expect(await notifier!.playSound({ sound: "Glass" })).toEqual({ ok: true });
      expect(sounds.played).toEqual(["Glass"]);
      expect(db.getSetting("notifications")).toEqual(before);
      expect(events).toEqual([]);
      expect(sender.sent).toEqual([]);
      sounds.next = { ok: false, message: "afplay exited with code 1." };
      expect(await notifier!.playSound({ sound: "Hero" })).toEqual({ ok: false, message: "afplay exited with code 1." });
    });

    it("refuses to play None, macOS default, an unknown name or a non-string with 400", async () => {
      start();
      for (const body of [{ sound: "none" }, { sound: "default" }, { sound: "Loud" }, { sound: 3 }, {}, null]) {
        await expect(notifier!.playSound(body)).rejects.toMatchObject({ status: 400 });
      }
      expect(sounds.played).toEqual([]);
    });

    it("answers that sounds need macOS off macOS", async () => {
      sounds.macos = false;
      start();
      expect(await notifier!.playSound({ sound: "Glass" })).toEqual({ ok: false, message: "Sounds need macOS." });
      expect(sounds.played).toEqual([]);
    });
  });

  describe("the hive's icon on notifications (docs/specs/2026-11-30-hive-icon-in-the-header-as-favicon-and-i.md)", () => {
    const IMAGE = "/hive/assets/hive-icon.png";
    const HELPER = "/opt/homebrew/bin/terminal-notifier";
    /** A real sender on fake deps where the helper and the image both exist; `runs` holds every send's arguments. */
    const withImage = () => {
      const runs: string[][] = [];
      const ok: RunResult = { code: 0, stdout: "", stderr: "", timedOut: false, error: null };
      const real = new TerminalNotifierSender({
        platform: "darwin",
        exists: (path) => path === HELPER || path === IMAGE,
        run: async (_file, args) => {
          if (args[0] === "-version") return { ...ok, stdout: "terminal-notifier 3.1.0.\n" };
          runs.push(args);
          return ok;
        },
        path: "/usr/bin",
        now: () => new Date(),
        log: () => {},
        image: IMAGE,
      });
      notifier = new Notifier({
        hive, chats, db, hub, sender: real, sounds, presence, ports: [4317, 5173], hivePort: 4317, settleMs: SETTLE, log: () => {},
      });
      return runs;
    };

    it("runs the helper with -contentImage for Settings' test notification (How to verify 3)", async () => {
      const runs = withImage();
      expect(await notifier!.test()).toEqual({ ok: true });
      expect(runs).toHaveLength(1);
      expect(runs[0]!.slice(-2)).toEqual(["-contentImage", IMAGE]);
    });

    it("runs the helper with -contentImage for a Refine card's For you notification (How to verify 4)", async () => {
      const p = await project();
      const runs = withImage();
      await waiting(p.id);
      await waitFor(() => runs.length === 1);
      expect(runs[0]!.slice(-2)).toEqual(["-contentImage", IMAGE]);
      expect(runs[0]).toContain("Reply to the product owner, or say Good.");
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
      lane: "Build", what: "5-hour limit hit \u00b7 resets 15:50", ...over,
    });
    const limit = { notice: () => current };
    const tick = () => hub.emit({ type: "turn.ended", cardId: "c1" });

    beforeEach(() => {
      current = null;
    });

    it("sends one notification, named after the project and card, and nothing more while the key stands", async () => {
      const p = await project();
      current = notice({ projectId: p.id });
      start(hive, SETTLE, limit);
      // The standing notice at startup is seeded: a new key is what sends.
      current = notice({ projectId: p.id, key: "limit:five_hour@new" });
      tick();
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]).toEqual({
        title: "repo", subtitle: "Printer font size", message: "5-hour limit hit \u00b7 resets 15:50",
        open: "http://127.0.0.1:4317/cards/card-1", group: "hive-usage-limit", sound: "default",
      });
      tick();
      hub.emit(usageEvent());
      await quiet();
      expect(sender.sent).toHaveLength(1);
    });

    it("fills {kind} as Usage limit", async () => {
      const p = await project();
      start(hive, SETTLE, limit);
      await notifier!.patchSettings({ notifications: { texts: { title: "{kind}" } } });
      current = notice({ projectId: p.id });
      hub.emit(usageEvent());
      await waitFor(() => sender.sent.length === 1);
      expect(sender.sent[0]!.title).toBe("Usage limit");
    });

    it("sends again for a new key, and for the same key once the notice has gone and come back", async () => {
      const p = await project();
      start(hive, SETTLE, limit);
      current = notice({ projectId: p.id });
      hub.emit(usageEvent());
      await waitFor(() => sender.sent.length === 1);
      current = notice({ projectId: p.id, key: "limit:five_hour@later" });
      hub.emit(usageEvent());
      await waitFor(() => sender.sent.length === 2);
      // The notifier forgets a wait that ended, so the same key coming back is a new wait.
      current = null;
      hub.emit(usageEvent());
      await quiet();
      current = notice({ projectId: p.id, key: "limit:five_hour@later" });
      hub.emit(usageEvent());
      await waitFor(() => sender.sent.length === 3);
    });

    it("is silenced by the Usage limit switch, and by its project's switch", async () => {
      const p = await project();
      start(hive, SETTLE, limit);
      await notifier!.patchSettings({ notifications: { kinds: { "usage-limit": false } } });
      current = notice({ projectId: p.id });
      hub.emit(usageEvent());
      await quiet();
      expect(sender.sent).toEqual([]);
      await notifier!.patchSettings({ notifications: { kinds: { "usage-limit": true } } });
      hive.updateProject(p.id, { notify: false });
      current = notice({ projectId: p.id, key: "limit:five_hour@other" });
      hub.emit(usageEvent());
      await quiet();
      expect(sender.sent).toEqual([]);
    });

    it("sends nothing for a notice that already stands when the notifier starts", async () => {
      const p = await project();
      current = notice({ projectId: p.id });
      start(hive, SETTLE, limit);
      hub.emit(usageEvent());
      await quiet();
      expect(sender.sent).toEqual([]);
    });

    it("looks again on usage.updated alone", async () => {
      const p = await project();
      start(hive, SETTLE, limit);
      await quiet();
      current = notice({ projectId: p.id });
      hub.emit(usageEvent());
      await waitFor(() => sender.sent.length === 1);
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
});
