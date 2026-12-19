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
import {
  deviceSwitches, fillNotification, LANES, namedPath, NOTIFY_EXAMPLES, NOTIFY_KIND_OF, NOTIFY_KINDS, type HiveEvent,
  type NotifyKind, type NotifyValues, type PushKey, type PushKeyPair, type PushDeviceAnswer, type SettingsResponse,
  type TestDeviceResult,
} from "@hive/shared";
import { questionLine } from "../board/forYou";
import type { ProjectChats } from "../chats";
import type { HiveDb } from "../db";
import { projectSummary } from "../db";
import type { EventHub } from "../events";
import type { Hive } from "../hive";
import { HttpError } from "../hive";
import { PushDevices, pushNote } from "./push";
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

export interface NotifierDeps {
  hive: Pick<Hive, "forYou">;
  chats: Pick<ProjectChats, "isDeleting">;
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
  /** The limit hold's notice, null while no hold stands. Its changes come with usage.updated. */
  limit?: { notice(): LimitNotice | null };
  /** How long a wait must last before it notifies. */
  settleMs?: number;
  log?: (message: string) => void;
}

/**
 * The events that never change For you or a chat's question: streaming text, passing lines, the settings, and a
 * session's transcript growing (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md), which comes many times a turn.
 */
const QUIET_EVENTS = new Set<HiveEvent["type"]>([
  "chat.delta", "projectChat.delta", "chat.activity", "projectChat.activity", "settings.updated",
  "session.updated", "session.delta", "session.activity", "tokens.updated", "projects.reordered",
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
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const timer of this.retries.values()) clearTimeout(timer);
    this.retries.clear();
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
    if (!this.push.remove(id)) throw new HttpError(404, "This hive holds no such device.");
    return { ok: true };
  }

  /**
   * POST /api/push/devices/:id/test: the card example under What a notification says, in the shared texts, opening
   * Settings, whatever the switches say. Its tag names this backend, so each backend's test stays on screen beside the
   * others'. Tried once.
   */
  async testDevice(id: string): Promise<TestDeviceResult> {
    if (!this.push.device(id)) throw new HttpError(404, "This hive holds no such device.");
    const texts = readShared(this.deps.db).texts;
    const note = pushNote(fillNotification(texts, NOTIFY_EXAMPLES[0]!.values), "/settings", `hive-test-${this.label() ?? "hive"}`);
    const result = await this.push.send(id, note);
    return result.ok ? { ok: true } : { ok: false, message: result.message };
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
   * Every wait now: For you's entries, and each chat's open question. An entry whose kind falls under no switch (a
   * paused card: docs/specs/2026-12-03-pause-before-build.md) is no wait at all, so no device hears of it.
   */
  private current(): Wait[] {
    const waits: Wait[] = this.deps.hive.forYou().items.flatMap((item): Wait[] => {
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
    const projects = new Map(this.deps.db.listProjects().map((p) => [p.id, p.name]));
    for (const chat of this.deps.db.listChats()) {
      if (chat.pending?.kind !== "question" || this.deps.chats.isDeleting(chat.id)) continue;
      waits.push({
        key: `chat:${chat.id}@${chat.pending.id}`,
        kind: "chat-questions",
        projectId: chat.projectId,
        values: {
          project: projects.get(chat.projectId) ?? "",
          card: `Chat: ${chat.title}`,
          what: questionLine(chat.pending.questions),
          lane: "",
          kind: kindLabel("chat-questions"),
        },
        path: `/projects/${encodeURIComponent(chat.projectId)}/chat/${encodeURIComponent(chat.id)}`,
        group: `hive-${chat.id}`,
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

  /** Every held device whose subscription hasn't ended, each behind its own gate, none waited for. */
  private deliver(wait: Wait): void {
    for (const device of this.push.devices()) {
      if (device.ended) continue;
      void this.toDevice(wait, device.id, 0);
    }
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
    if (device.ended) return "its subscription ended";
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
      const note = pushNote(fillNotification(texts, wait.values), this.pathFor(wait, deviceId), wait.group);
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
