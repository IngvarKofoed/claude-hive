// The notifier: a notification each time a card joins For you, or a project chat asks you something
// (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, The notifier). For you decides what notifies, in its
// own words; the hub's events only say when to look again. A wait is a card plus its waitingSince, or a chat's pending
// item. One notification per wait: what was waiting at startup is seeded as seen, a wait must last the settle delay,
// and a wait the switches or Stay quiet silence is never sent later. A wait carries the placeholders' values, and the
// saved texts are read when it's sent (docs/specs/2026-11-30-notification-sounds-and-texts.md).
//
// Every device that lists this backend (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Sending):
// each ready wait goes over Web Push to every held device whose subscription hasn't ended, each behind its own gate and
// not waited for. A failure that may pass is tried again after 5 s, 30 s and 2 min, keyed by the wait and the device.
// Under Stay quiet, the hive in front on any device that lists this backend silences the wait for every device.
//
// The Mac app (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md, Sending to the app) is a device with no
// subscription: its note goes out as `notification.show` on the hub, which its own page hands to the app and answers on
// /shown. Until then the note is held, in memory, and sent again each time the app's page reports in on this backend,
// while its wait stands, its gate passes and it's under 12 h old.
import { randomUUID } from "node:crypto";
import {
  deviceSwitches, fillNotification, LANES, machineWords, namedPath, NOTIFY_EXAMPLES, NOTIFY_KIND_OF, NOTIFY_KINDS,
  HIDDEN_LIMIT, type AppNote, type HiveEvent, type HostOs, type NotifyKind, type NotifyTexts, type NotifyValues, type PushKey,
  type PushBadge, type PushKeyPair, type PushDeviceAnswer, type SettingsResponse, type ShownBody, type TestDeviceResult,
} from "@hive/shared";
import type { HiveDb } from "../db";
import { projectSummary } from "../db";
import type { EventHub } from "../events";
import type { Hive } from "../hive";
import { HttpError } from "../hive";
import { hostOs } from "../machine";
import { PushDevices, pushNote, TTL_S } from "./push";
import type { Presence } from "./presence";
import { checkShared, keepShared, readShared, upgradeNotifications } from "./settings";

export { PushDevices } from "./push";
export { Presence } from "./presence";

/**
 * The standing usage-limit notice: the hive-wide limit hold, as one wait. `key` is `limit:<type>@<resetsAt or
 * "unknown">`, so a new hit, or a new reset time, is a new wait (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md).
 */
export interface LimitNotice {
  key: string;
  cardId: string;
  projectId: string;
  project: string;
  card: string;
  lane: string;
  what: string;
}

/** A card that landed on main in the last 12 h: one "landed" wait, keyed by its landing's `at`. */
export interface LandedNotice {
  cardId: string;
  projectId: string;
  project: string;
  card: string;
  /** When the `landed` event was written (ISO). */
  at: string;
  /** The landing commit, short. */
  commit: string;
}

export interface NotifierDeps {
  hive: Pick<Hive, "forYou" | "landedNotices">;
  db: HiveDb;
  hub: EventHub;
  presence: Presence;
  /** The devices and the shared key. Without it, the notifier keeps its own on the same database. */
  push?: PushDevices;
  /**
   * This backend's own first label, from its Tailscale name, or null without one. A device that opens the card gets the
   * wait's path named after it (`/on/<label>/cards/<id>`), so the page at another machine's name opens it here.
   */
  label?: () => string | null;
  /** The name the hive was given, which its own sentences use before the label (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md). */
  name?: () => string | null;
  /** The limit hold's notice, null while no hold stands. Its changes come with usage.updated. */
  limit?: { notice(): LimitNotice | null };
  /** How long a wait must last before it notifies. */
  settleMs?: number;
  /** The OS this backend runs on, for the words that name its machine; the process's own unless a test gives it. */
  os?: HostOs;
  log?: (message: string) => void;
}

/**
 * The events that never change For you or a chat's question: streaming text, passing lines, the settings, and a
 * session's transcript growing (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md), which comes many times a turn.
 */
const QUIET_EVENTS = new Set<HiveEvent["type"]>([
  "chat.delta", "projectChat.delta", "chat.activity", "projectChat.activity", "settings.updated",
  "session.updated", "session.delta", "session.activity", "tokens.updated", "projects.reordered", "notification.show",
  "backend.updated", "hive.updating", "projectChat.files",
]);

/** One wait, with what the templates' placeholders are filled with. */
interface Wait {
  /** `card:<id>@<since>` or `chat:<chatId>@<pendingId>`. */
  key: string;
  kind: NotifyKind;
  projectId: string;
  values: NotifyValues;
  /** The wait's own page, without the origin and unnamed: a device that opens the card gets it. */
  path: string;
  /** The notification's tag: a newer one with the same tag replaces the older. */
  group: string;
}

/**
 * The page a device that opens Home gets: the installed app on a touch device
 * (docs/specs/2026-12-04-iphone-notifications-open-home-not-the-c.md).
 */
export const HOME_PATH = "/";

/** When a failed send is tried again, after the first try: 5 s, 30 s, then 2 min. */
export const PUSH_RETRY_MS = [5_000, 30_000, 120_000] as const;

/** How long the Mac app's note is held for it: as long as a push service keeps one, 12 h. */
export const APP_HOLD_MS = TTL_S * 1000;
/** How long the Mac app's test waits for the app to say it's shown: the app answers within its own 8 s. */
export const APP_TEST_MS = 10_000;

/** A note held for the Mac app until its page says it's shown: its id on every send, its wait, and when it was first sent. */
interface HeldNote {
  noteId: string;
  wait: Wait;
  firstAt: number;
}

/** The Mac app's note, from the filled texts: the subtitle stays a field of its own. */
export function appNote(id: string, filled: NotifyTexts, path: string, tag: string): AppNote {
  return { id, title: filled.title, subtitle: filled.subtitle, body: filled.message, path, tag };
}

/** The label Settings gives a kind's switch: what `{kind}` reads. */
const kindLabel = (kind: NotifyKind): string => NOTIFY_KINDS.find((k) => k.id === kind)?.label ?? "";

export class Notifier {
  /** Waits already notified, silenced or seeded at startup. */
  private seen = new Set<string>();
  /** Waits met but not yet old enough, with when they were first met. */
  private firstSeen = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private unsubscribe: () => void;
  private closed = false;
  private push: PushDevices;
  /** Each pending retry, by `<wait key>|<device id>`. */
  private retries = new Map<string, NodeJS.Timeout>();
  private unsubscribePush: () => void;
  /** The Mac app's held notes: by device id, then by wait key. */
  private pending = new Map<string, Map<string, HeldNote>>();
  /** The Mac app's test notes waiting for /shown, by note id. Never held. */
  private tests = new Map<string, { device: string; settle: (result: TestDeviceResult) => void }>();
  private unsubscribeReport: () => void;

  constructor(private deps: NotifierDeps) {
    // Before anything reads the settings: the rows before this card become the shared set, the key and the devices.
    upgradeNotifications(deps.db);
    this.push = deps.push ?? new PushDevices({ db: deps.db, log: deps.log });
    // Every change of the key, the devices or their status reaches Settings and the ☰ mark.
    this.unsubscribePush = this.push.onChange(() => this.emitAll());
    for (const wait of this.current()) this.seen.add(wait.key);
    this.unsubscribe = deps.hub.subscribe((event) => {
      if (!QUIET_EVENTS.has(event.type)) this.schedule(this.settleMs);
    });
    // The Mac app's page reported in: its held notes go out again. Presence has stored the report, so Stay quiet sees it.
    this.unsubscribeReport = deps.presence.onReport((deviceId) => this.resend(deviceId));
    // A wait that recovery after the restart creates is looked at even if no event follows.
    this.schedule(this.settleMs);
  }

  private get settleMs(): number {
    return this.deps.settleMs ?? 3000;
  }

  private log(message: string): void {
    (this.deps.log ?? console.log)(message);
  }

  private label(): string | null {
    return this.deps.label?.() ?? null;
  }

  close(): void {
    this.closed = true;
    this.unsubscribe();
    this.unsubscribePush();
    this.unsubscribeReport();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const timer of this.retries.values()) clearTimeout(timer);
    this.retries.clear();
    this.pending.clear();
    for (const test of [...this.tests.values()]) test.settle({ ok: false, message: "The hive stopped before the Mac app answered." });
  }

  /** The words for this backend's own machine: "this Mac", or the label on Linux. */
  private machine(): string {
    return machineWords(this.deps.os ?? hostOs(), this.deps.name?.() ?? this.label()).this;
  }

  /** What a time is now, in ms: Date.now(), which fake timers move. */
  private nowMs(): number {
    return Date.now();
  }

  // ---------- Settings, the key and the devices (routes/settings.ts) ----------

  /** GET /api/settings: the shared set, the devices with their status, the key without its private part, the label. */
  settings(): SettingsResponse {
    return {
      shared: readShared(this.deps.db),
      devices: this.push.statuses(),
      key: this.push.key(),
      label: this.label(),
    };
  }

  /**
   * PUT /api/settings: the whole set, checked, and kept only when it's newer than the held one. Keeping it drops the
   * removed devices, their pending retries and their ids from every project's notify_off. Answers the settings either
   * way; settings.updated goes out only when it kept the set.
   */
  putSettings(body: unknown): SettingsResponse {
    const set = checkShared(body);
    const kept = keepShared(this.deps.db, set);
    if (kept) {
      this.push.forget(kept.dropped);
      for (const id of kept.dropped) this.clearRetries(id);
      for (const id of kept.dropped) this.dropHeld(id, "it was removed");
      for (const projectId of kept.projects) {
        const project = this.deps.db.getProject(projectId);
        if (project) this.deps.hub.emit({ type: "project.updated", project: projectSummary(project) });
      }
      this.emitAll();
    }
    return this.settings();
  }

  /** GET /api/push/key: the whole pair, which the page carries to a backend holding another key. */
  key(): PushKeyPair {
    return this.push.keyPair();
  }

  /** PUT /api/push/key: adopted only when it wins; answers the key held afterwards. */
  putKey(body: unknown): PushKey {
    return this.push.adoptKey(body);
  }

  /** PUT /api/push/devices: `origin` is the page's, which the guard has checked. */
  registerDevice(body: unknown, origin: string): PushDeviceAnswer {
    const { id } = this.push.register(body, origin, readShared(this.deps.db).removed);
    return { id, settings: this.settings() };
  }

  /** DELETE /api/push/devices/:id: the device, its status and its pending retries; 404 for one this backend doesn't hold. */
  removeDevice(id: string): { ok: true } {
    this.clearRetries(id);
    this.dropHeld(id, "it was removed");
    if (!this.push.remove(id)) throw new HttpError(404, "This hive holds no such device.");
    return { ok: true };
  }

  /**
   * PUT /api/push/devices/:id/hidden (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md): the ids of
   * this backend's projects the device's Projects filter hides. 400 unless `{ hidden }` is a list of at most 500 ids;
   * 404 unless this backend holds a Web Push device with the id.
   */
  setHidden(id: string, body: unknown): { ok: true } {
    const hidden = typeof body === "object" && body !== null ? (body as { hidden?: unknown }).hidden : undefined;
    if (!Array.isArray(hidden) || !hidden.every((h) => typeof h === "string" && h.length > 0 && h.length <= 200)) {
      throw new HttpError(400, "Send { hidden }: the ids of the projects the filter hides.");
    }
    if (hidden.length > HIDDEN_LIMIT) throw new HttpError(400, `hidden holds more than ${HIDDEN_LIMIT} projects.`);
    this.push.setHidden(id, hidden as string[]);
    return { ok: true };
  }

  /**
   * The badge a Web Push note carries for a device, counted now, so each retry carries the count as it is at its try:
   * null while its Badge switch is off, else this backend's label (or "own") and the For you entries, cards and waiting
   * chats, the device's Projects filter doesn't hide, paused cards included. The kind switches and notify_off never change the number.
   */
  private badgeFor(deviceId: string): PushBadge {
    if (!deviceSwitches(readShared(this.deps.db), deviceId).badge) return null;
    const device = this.push.device(deviceId);
    const hidden = new Set(device?.kind === "push" ? device.hidden : []);
    const { items, chats } = this.deps.hive.forYou();
    const count = items.filter((item) => !hidden.has(item.card.projectId)).length
      + chats.filter((chat) => !hidden.has(chat.chat.projectId)).length;
    return { backend: this.label() ?? "own", count };
  }

  /**
   * POST /api/push/devices/:id/test: the card example under What a notification says, in the shared texts, opening
   * Settings, whatever the switches say. Its tag names this backend, so each backend's test stays on screen beside the
   * others'. Tried once.
   */
  async testDevice(id: string): Promise<TestDeviceResult> {
    const device = this.push.device(id);
    if (!device) throw new HttpError(404, "This hive holds no such device.");
    const texts = readShared(this.deps.db).texts;
    const filled = fillNotification(texts, NOTIFY_EXAMPLES[0]!.values);
    const tag = `hive-test-${this.label() ?? "hive"}`;
    if (device.kind === "app") return this.testApp(id, appNote(randomUUID(), filled, "/settings", tag));
    const note = { ...pushNote(filled, "/settings", tag), badge: this.badgeFor(id) };
    const result = await this.push.send(id, note);
    return result.ok ? { ok: true } : { ok: false, message: result.message };
  }

  /**
   * The Mac app's test: never held. Without an open stream it can't reach the app; otherwise it waits up to 10 s for the
   * app's page to say it's shown. Either way the answer is recorded as the device's last send or failure, as a Web Push
   * test's is.
   */
  private testApp(deviceId: string, note: AppNote): Promise<TestDeviceResult> {
    const record = (result: TestDeviceResult): TestDeviceResult => {
      if (result.ok) this.push.recordShown(deviceId);
      else this.push.recordFailed(deviceId, result.message);
      this.log(result.ok
        ? `Test notification shown on ${this.nameOf(deviceId)}.`
        : `Test notification to ${this.nameOf(deviceId)} didn't show: ${result.message}`);
      return result;
    };
    if (!this.deps.presence.hasStream(deviceId)) {
      return Promise.resolve(record({ ok: false, message: `The Mac app isn't connected to ${this.machine()}.` }));
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle({ ok: false, message: "The Mac app didn't answer within 10 s." }), APP_TEST_MS);
      const settle = (result: TestDeviceResult) => {
        if (!this.tests.delete(note.id)) return;
        clearTimeout(timer);
        resolve(record(result));
      };
      this.tests.set(note.id, { device: deviceId, settle });
      this.deps.hub.emit({ type: "notification.show", device: deviceId, note });
    });
  }

  /**
   * POST /api/push/devices/:id/shown: the Mac app's page says what became of a note. Shown, it leaves the held notes and is
   * the device's last send; not shown, it leaves them too, and its message is the last failure. An unknown note, one
   * already answered or dropped, is ignored. 404 for a device that isn't a Mac app this backend holds.
   */
  shown(deviceId: string, body: ShownBody): { ok: true } {
    const device = this.push.device(deviceId);
    if (!device || device.kind !== "app") throw new HttpError(404, "This hive holds no such Mac app.");
    const message = body.message?.trim() || "The Mac app didn't show it.";
    const test = this.tests.get(body.note);
    if (test) {
      if (test.device === deviceId) test.settle(body.ok ? { ok: true } : { ok: false, message });
      return { ok: true };
    }
    const held = this.pending.get(deviceId);
    const entry = held && [...held].find(([, note]) => note.noteId === body.note);
    if (!held || !entry) return { ok: true };
    const [key, note] = entry;
    held.delete(key);
    if (held.size === 0) this.pending.delete(deviceId);
    if (body.ok) {
      this.push.recordShown(deviceId);
      this.log(`Notification for "${note.wait.values.card}" shown on ${device.name}.`);
    } else {
      this.push.recordFailed(deviceId, message);
      this.log(`Notification for "${note.wait.values.card}" to ${device.name} didn't show: ${message}`);
    }
    return { ok: true };
  }

  /** POST /api/presence: whether the tab is in front, as the page decides it, and its device id. */
  reportPresence(tab: string, inFront: boolean, device: string | null): void {
    this.deps.presence.report(tab, inFront, device);
  }

  /** settings.updated with the whole response, whatever changed. */
  private emitAll(): void {
    if (this.closed) return;
    this.deps.hub.emit({ type: "settings.updated", settings: this.settings() });
  }

  private clearRetries(deviceId: string): void {
    for (const [key, timer] of this.retries) {
      if (key.endsWith(`|${deviceId}`)) {
        clearTimeout(timer);
        this.retries.delete(key);
      }
    }
  }

  // ---------- Watching For you and the chats ----------

  /** One check, unless one is already scheduled: every scheduled delay is at most the settle delay. */
  private schedule(delay: number): void {
    if (this.timer || this.closed) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.check();
    }, Math.max(0, delay));
  }

  /**
   * Every wait now: For you's entries, the limit notice, each card that landed on main in the last 12 h (never on Home or in the
   * badge), and each chat's open question. An entry whose kind falls under no switch (a
   * paused card: docs/specs/2026-12-03-pause-before-build.md) is no wait at all, so no device hears of it.
   */
  private current(): Wait[] {
    const { items, chats } = this.deps.hive.forYou();
    const waits: Wait[] = items.flatMap((item): Wait[] => {
      const kind = NOTIFY_KIND_OF[item.kind];
      if (kind === null) return [];
      return [{
        key: `card:${item.card.id}@${item.since}`,
        kind,
        projectId: item.card.projectId,
        values: {
          project: item.projectName,
          card: item.card.title,
          what: item.text,
          lane: LANES.find((l) => l.id === item.card.lane)?.name ?? "",
          kind: kindLabel(kind),
        },
        path: `/cards/${encodeURIComponent(item.card.id)}`,
        group: `hive-${item.card.id}`,
      }];
    });
    const notice = this.deps.limit?.notice();
    if (notice) {
      waits.push({
        key: notice.key,
        kind: "usage-limit",
        projectId: notice.projectId,
        values: { project: notice.project, card: notice.card, what: notice.what, lane: notice.lane, kind: kindLabel("usage-limit") },
        path: `/cards/${encodeURIComponent(notice.cardId)}`,
        group: "hive-usage-limit",
      });
    }
    for (const l of this.deps.hive.landedNotices()) {
      waits.push({
        key: `landed:${l.cardId}@${l.at}`,
        kind: "landed",
        projectId: l.projectId,
        values: { project: l.project, card: l.card, what: `Landed on main as ${l.commit}.`, lane: "Done", kind: kindLabel("landed") },
        path: `/cards/${encodeURIComponent(l.cardId)}`,
        group: `hive-${l.cardId}`,
      });
    }
    // A chat's wait comes from For you's chats, Home's own list, so Home, the badge and the notification agree
    // (docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md, One source for the chat's wait).
    for (const chat of chats) {
      waits.push({
        key: `chat:${chat.chat.id}@${chat.pending.id}`,
        kind: "chat-questions",
        projectId: chat.chat.projectId,
        values: {
          project: chat.projectName,
          card: `Chat: ${chat.chat.title}`,
          what: chat.text,
          lane: "",
          kind: kindLabel("chat-questions"),
        },
        path: `/projects/${encodeURIComponent(chat.chat.projectId)}/chat/${encodeURIComponent(chat.chat.id)}`,
        group: `hive-${chat.chat.id}`,
      });
    }
    return waits;
  }

  private async check(): Promise<void> {
    if (this.closed) return;
    try {
      const now = Date.now();
      const waits = this.current();
      const keys = new Set(waits.map((w) => w.key));
      // A wait that ended is forgotten, so a later one with a new key is new.
      for (const key of [...this.firstSeen.keys()]) if (!keys.has(key)) this.firstSeen.delete(key);
      for (const key of [...this.seen]) if (!keys.has(key)) this.seen.delete(key);
      this.pruneHeld(now);
      const ready: Wait[] = [];
      let soonest: number | null = null;
      for (const wait of waits) {
        if (this.seen.has(wait.key)) continue;
        const first = this.firstSeen.get(wait.key);
        const left = first === undefined ? this.settleMs : this.settleMs - (now - first);
        if (first === undefined) this.firstSeen.set(wait.key, now);
        if (left > 0) {
          soonest = soonest === null ? left : Math.min(soonest, left);
          continue;
        }
        // Seen from here on, whether it's sent or silenced.
        this.firstSeen.delete(wait.key);
        this.seen.add(wait.key);
        ready.push(wait);
      }
      if (soonest !== null) this.schedule(soonest);
      for (const wait of ready) this.deliver(wait);
    } catch (error) {
      this.log(`Notifications: a check failed: ${(error as Error).message}`);
    }
  }

  /**
   * Every held device whose subscription hasn't ended, each behind its own gate, none waited for. The Mac app has no
   * subscription, so it never ends: its note goes through `toApp`.
   */
  private deliver(wait: Wait): void {
    for (const device of this.push.devices()) {
      if (device.kind === "app") {
        this.toApp(wait, device.id);
        continue;
      }
      if (device.ended) continue;
      void this.toDevice(wait, device.id, 0);
    }
  }

  // ---------- The Mac app ----------

  /** The Mac app's gate, then the note, held until its page says it's shown, and sent at once while its stream is open. */
  private toApp(wait: Wait, deviceId: string): void {
    if (this.closed) return;
    const name = this.nameOf(deviceId);
    try {
      const why = this.gate(wait, deviceId);
      if (why) {
        this.log(`Notification for "${wait.values.card}" to ${name} not sent: ${why}.`);
        return;
      }
      const held: HeldNote = { noteId: randomUUID(), wait, firstAt: this.nowMs() };
      let notes = this.pending.get(deviceId);
      if (!notes) this.pending.set(deviceId, (notes = new Map()));
      notes.set(wait.key, held);
      this.emitHeld(deviceId, held);
    } catch (error) {
      this.log(`Notification for "${wait.values.card}" to ${name} failed: ${(error as Error).message}`);
    }
  }

  /**
   * One send of a held note, with the texts saved now, only while a tab of the app has its stream open on this backend.
   * Otherwise it waits for the app's next report.
   */
  private emitHeld(deviceId: string, held: HeldNote): void {
    const name = this.nameOf(deviceId);
    if (!this.deps.presence.hasStream(deviceId)) {
      this.log(`Notification for "${held.wait.values.card}" to ${name} held: the Mac app isn't connected. It goes out when it is.`);
      return;
    }
    const filled = fillNotification(readShared(this.deps.db).texts, held.wait.values);
    const note = appNote(held.noteId, filled, this.pathFor(held.wait, deviceId), held.wait.group);
    this.deps.hub.emit({ type: "notification.show", device: deviceId, note });
    this.log(`Notification for "${held.wait.values.card}" sent to ${name}, until it says it's shown.`);
  }

  /**
   * The Mac app's page reported in: each held note goes out again under its same id while its wait still stands, its gate
   * passes (Stay quiet included) and it's under 12 h old. Any other is dropped, with the reason.
   */
  private resend(deviceId: string): void {
    if (this.closed) return;
    const held = this.pending.get(deviceId);
    if (!held || held.size === 0) return;
    try {
      const now = this.nowMs();
      const waits = new Map(this.current().map((w) => [w.key, w]));
      for (const [key, note] of [...held]) {
        const wait = waits.get(key);
        const why = now - note.firstAt >= APP_HOLD_MS ? "it's older than 12 h"
          : !wait ? "its wait ended"
          : this.gate(wait, deviceId);
        if (why) {
          held.delete(key);
          this.log(`Held notification for "${note.wait.values.card}" to ${this.nameOf(deviceId)} dropped: ${why}.`);
          continue;
        }
        note.wait = wait!;
        this.emitHeld(deviceId, note);
      }
      if (held.size === 0) this.pending.delete(deviceId);
    } catch (error) {
      this.log(`Held notifications to ${this.nameOf(deviceId)} failed: ${(error as Error).message}`);
    }
  }

  /** Every held note past 12 h is dropped, on each check. */
  private pruneHeld(now: number): void {
    for (const [deviceId, held] of this.pending) {
      for (const [key, note] of held) {
        if (now - note.firstAt < APP_HOLD_MS) continue;
        held.delete(key);
        this.log(`Held notification for "${note.wait.values.card}" to ${this.nameOf(deviceId)} dropped: it's older than 12 h.`);
      }
      if (held.size === 0) this.pending.delete(deviceId);
    }
  }

  /** A device's held notes, all dropped: it was removed. */
  private dropHeld(deviceId: string, why: string): void {
    const held = this.pending.get(deviceId);
    if (!held) return;
    this.pending.delete(deviceId);
    if (held.size > 0) this.log(`${held.size} held notification(s) to ${this.nameOf(deviceId)} dropped: ${why}.`);
  }

  /** How many notes are held for a device: for tests. */
  heldFor(deviceId: string): number {
    return this.pending.get(deviceId)?.size ?? 0;
  }

  /** A device's name, for the log. */
  private nameOf(deviceId: string): string {
    return this.push.device(deviceId)?.name ?? deviceId;
  }

  /**
   * Why Stay quiet holds back a device's notification now, as where the hive is in front, or null while it's off or the
   * hive is in front nowhere.
   */
  private quietReason(deviceId: string): string | null {
    if (!readShared(this.deps.db).quiet.on) return null;
    const where = this.deps.presence.whereInFront(deviceId);
    if (!where) return null;
    const name = where.device === null ? null : (this.push.device(where.device)?.name ?? null);
    return `the hive is in front on ${name ?? "a page with no notifications turned on"}`;
  }

  /** Why a device's gate stops the wait now, in its order, or null when it passes. */
  private gate(wait: Wait, deviceId: string): string | null {
    const shared = readShared(this.deps.db);
    const switches = deviceSwitches(shared, deviceId);
    if (!switches.enabled) return "its notifications are off";
    if (!switches.kinds[wait.kind]) return `${wait.kind} is off for it`;
    if (this.deps.db.getProject(wait.projectId)?.notifyOff.includes(deviceId)) return "its project is off for it";
    const quiet = this.quietReason(deviceId);
    if (quiet) return quiet;
    const device = this.push.device(deviceId);
    if (!device) return "it was removed";
    if (device.kind === "push" && device.ended) return "its subscription ended";
    return null;
  }

  /** The page a device's notification opens: Home, or the wait's own page, named after this backend while it has a name. */
  private pathFor(wait: Wait, deviceId: string): string {
    if (this.push.device(deviceId)?.opens === "home") return HOME_PATH;
    const label = this.label();
    return label ? namedPath(label, wait.path) : wait.path;
  }

  /**
   * A device's gate, then the send, with the texts saved now. A send that fails in a way that may pass is tried again
   * after 5 s, 30 s and 2 min, while the wait is still there and the gate still passes; the last failed try is the
   * device's last failure.
   */
  private async toDevice(wait: Wait, deviceId: string, attempt: number): Promise<void> {
    if (this.closed) return;
    const name = this.nameOf(deviceId);
    try {
      const why = this.gate(wait, deviceId);
      if (why) {
        this.log(attempt === 0
          ? `Notification for "${wait.values.card}" to ${name} not sent: ${why}.`
          : `Notification for "${wait.values.card}" to ${name} not tried again: ${why}.`);
        return;
      }
      const texts = readShared(this.deps.db).texts;
      const note = {
        ...pushNote(fillNotification(texts, wait.values), this.pathFor(wait, deviceId), wait.group),
        badge: this.badgeFor(deviceId),
      };
      const lastTry = attempt >= PUSH_RETRY_MS.length;
      const result = await this.push.send(deviceId, note, { lastTry });
      if (result.ok || !result.retry || lastTry || this.closed) return;
      const key = `${wait.key}|${deviceId}`;
      const timer = setTimeout(() => {
        this.retries.delete(key);
        const now = this.current().find((w) => w.key === wait.key);
        if (!now) {
          this.log(`Notification for "${wait.values.card}" to ${name} not tried again: its wait ended.`);
          return;
        }
        void this.toDevice(now, deviceId, attempt + 1);
      }, PUSH_RETRY_MS[attempt]);
      this.retries.set(key, timer);
    } catch (error) {
      this.log(`Notification for "${wait.values.card}" to ${name} failed: ${(error as Error).message}`);
    }
  }
}
