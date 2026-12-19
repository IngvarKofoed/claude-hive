// The notifier: a macOS notification each time a card joins For you, or a project chat asks you something
// (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, The notifier). For you decides what notifies, in its
// own words; the hub's events only say when to look again. A wait is a card plus its waitingSince, or a chat's pending
// item. One notification per wait: what was waiting at startup is seeded as seen, a wait must last the settle delay,
// and a wait the switches or Stay quiet silence is never sent later. A wait carries the placeholders' values, and the
// saved templates and sound are read when it's sent (docs/specs/2026-11-30-notification-sounds-and-texts.md).
//
// Two channels (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, The notifier's second channel): each
// ready wait goes to the Mac and to the iPhone, each behind its own gate. The Mac's send is tried once; the iPhone's
// crosses the internet, so a failure that may pass is tried again after 5 s, 30 s and 2 min.
//
// One Stay quiet for both (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, The gates): while it's
// on, the hive in front on either device, the Mac's page while you're using the Mac or the iPhone's app, silences the
// wait on both channels. Each gate asks at the same step, after the project's switch.
import {
  fillNotification, LANES, namedPath, NOTIFY_EXAMPLES, NOTIFY_KIND_OF, NOTIFY_KINDS, type HiveEvent, type NotifyKind, type NotifyStatus,
  type NotifyValues, type PlaySoundResult, type SettingsResponse, type TestNotificationResult,
  type TestPhoneNotificationResult,
} from "@hive/shared";
import { questionLine } from "../board/forYou";
import type { ProjectChats } from "../chats";
import type { HiveDb } from "../db";
import type { EventHub } from "../events";
import type { Hive } from "../hive";
import type { Client } from "../security";
import { PhonePush, phoneNote } from "./phone";
import type { Presence } from "./presence";
import type { NotificationSender } from "./sender";
import type { QuietChannel } from "./presence";
import {
  applyPatch, applyPhonePatch, applyQuietPatch, dropForeignOrigin, effectiveSound, readNotificationSettings,
  readPageOrigin, readPhoneNotificationSettings, readStayQuiet, saveNotificationSettings, savePageOrigin,
  savePhoneNotificationSettings, saveStayQuiet,
} from "./settings";
import type { SystemSounds } from "./sounds";
import { HttpError } from "../hive";

export { PhonePush } from "./phone";
export { IoregMacActivity, type MacActivity } from "./activity";
export { Presence } from "./presence";
export { TerminalNotifierSender, type NotificationSender, type Note } from "./sender";
export { MacSystemSounds, type SystemSounds } from "./sounds";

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
  sender: NotificationSender;
  /** The macOS system sounds: the names a notification can play, and playing one. */
  sounds: SystemSounds;
  presence: Presence;
  /** The iPhone's channel. Without it, the notifier keeps one on the same database that has no subscription yet. */
  phone?: PhonePush;
  /** This run's ports, localOnly's list: a saved page origin on another port is dropped at startup. */
  ports: number[];
  /** The hive's own port: links use it until a page has reported its origin. */
  hivePort: number;
  /**
   * The Mac's page at its Tailscale name, `{ origin: https://<name>:<port>, label: <first label> }`, while the hive holds
   * Tailscale's certificate for that name; null otherwise. A Mac notification then opens that page at the wait's named
   * path, and without it the stored page origin and the unnamed path
   * (docs/specs/2026-12-19-several-backends-in-one-page.md, Notifications and presence).
   */
  tailscalePage?: () => { origin: string; label: string } | null;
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
  /** The page the Mac's notification opens, without the origin. The iPhone's opens Home. */
  path: string;
  group: string;
}

/**
 * The page an iPhone notification opens: always Home. The Mac's opens the wait's own page (`Wait.path`).
 * docs/specs/2026-12-04-iphone-notifications-open-home-not-the-c.md
 */
export const PHONE_OPENS = "/";

/** When the iPhone's channel tries a failed send again, after the first try: 5 s, 30 s, then 2 min. */
export const PHONE_RETRY_MS = [5_000, 30_000, 120_000] as const;

/** The label Settings gives a kind's switch: what `{kind}` reads. */
const kindLabel = (kind: NotifyKind): string => NOTIFY_KINDS.find((k) => k.id === kind)?.label ?? "";

export class Notifier {
  /** Waits already notified, silenced or seeded at startup. */
  private seen = new Set<string>();
  /** Waits met but not yet old enough, with when they were first met. */
  private firstSeen = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private unsubscribe: () => void;
  private lastStatus: string | null = null;
  private closed = false;
  private phone: PhonePush;
  /** The iPhone's retries, by the wait's key. */
  private phoneRetries = new Map<string, NodeJS.Timeout>();
  private unsubscribePhone: () => void;

  constructor(private deps: NotifierDeps) {
    this.phone = deps.phone ?? new PhonePush({ db: deps.db, log: deps.log });
    // Every change of the iPhone's status reaches Settings and the ☰ mark.
    this.unsubscribePhone = this.phone.onChange(() => void this.emitAll());
    dropForeignOrigin(deps.db, deps.ports);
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

  close(): void {
    this.closed = true;
    this.unsubscribe();
    this.unsubscribePhone();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const timer of this.phoneRetries.values()) clearTimeout(timer);
    this.phoneRetries.clear();
  }

  // ---------- Settings (GET/PATCH /api/settings, POST /api/settings/test, POST /api/presence) ----------

  /** The switches, and whether a notification can reach you, looking for the helper afresh. */
  async settings(): Promise<SettingsResponse> {
    const status = await this.deps.sender.status({ fresh: true });
    this.emitIfChanged(status);
    return this.response(status);
  }

  /**
   * Saves any subset of the Mac's switches, sound and texts (`notifications`), of the iPhone's switches (`phone`), and
   * of Stay quiet (`quiet`); any may be left out, and all are checked before any is saved. It saves the stored
   * settings, never the effective sound, so a stored sound missing from the folder survives a patch of another
   * setting. Always sends settings.updated.
   */
  async patchSettings(body: unknown): Promise<SettingsResponse> {
    const { notifications, phone, quiet } =
      (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    if (notifications === undefined && phone === undefined && quiet === undefined) {
      throw new HttpError(400, "Send { notifications }, { phone } or { quiet } with the settings to change.");
    }
    const next = notifications === undefined
      ? null
      : applyPatch(readNotificationSettings(this.deps.db), notifications, this.deps.sounds.list());
    const nextPhone = phone === undefined ? null : applyPhonePatch(readPhoneNotificationSettings(this.deps.db), phone);
    const nextQuiet = quiet === undefined ? null : applyQuietPatch(readStayQuiet(this.deps.db), quiet);
    if (next) saveNotificationSettings(this.deps.db, next);
    if (nextPhone) savePhoneNotificationSettings(this.deps.db, nextPhone);
    if (nextQuiet) saveStayQuiet(this.deps.db, nextQuiet);
    const status = await this.deps.sender.status({ fresh: false });
    this.lastStatus = JSON.stringify(status);
    const response = this.response(status);
    this.deps.hub.emit({ type: "settings.updated", settings: response });
    return response;
  }

  /**
   * Sends a test notification that opens Settings, whatever the switches say, and answers with its outcome. It reads
   * as the card example under What a notification says: the saved texts filled with its values, and the saved sound.
   * It looks for the helper afresh first, so an install or uninstall since the page loaded counts: the send itself
   * would reuse a look up to a minute old.
   */
  async test(): Promise<TestNotificationResult> {
    const settings = readNotificationSettings(this.deps.db);
    await this.deps.sender.status({ fresh: true });
    const result = await this.deps.sender.send({
      ...fillNotification(settings.texts, NOTIFY_EXAMPLES[0]!.values),
      open: this.macOpens("/settings"),
      group: "hive-test",
      sound: effectiveSound(settings.sound, this.deps.sounds.list()),
    });
    this.emitIfChanged(await this.deps.sender.status({ fresh: false }));
    return result;
  }

  /**
   * Plays one of the system sounds on the Mac (POST /api/settings/sound), whatever the switches say: it's not a
   * notification. Only a named sound can be played: macOS default has no file, and None is silence.
   */
  async playSound(body: unknown): Promise<PlaySoundResult> {
    const sound = (body as { sound?: unknown } | null)?.sound;
    if (typeof sound !== "string") throw new HttpError(400, "Send { sound } with the name of a macOS sound.");
    if (!this.deps.sounds.macos) return { ok: false, message: "Sounds need macOS." };
    if (sound === "none" || sound === "default" || !this.deps.sounds.list().includes(sound)) {
      throw new HttpError(400, `There's no macOS sound called ${sound} to play.`);
    }
    return this.deps.sounds.play(sound);
  }

  /**
   * Sends the iPhone a test notification that opens Settings, whatever the switches say: the card example under What a
   * notification says, in the saved texts. It's tried once.
   */
  async testPhone(): Promise<TestPhoneNotificationResult> {
    if (!this.phone.hasSubscription()) return { ok: false, message: "No iPhone has turned notifications on yet." };
    const settings = readNotificationSettings(this.deps.db);
    const note = phoneNote(fillNotification(settings.texts, NOTIFY_EXAMPLES[0]!.values), "/settings", "hive-test");
    const result = await this.phone.send(note);
    return result.ok ? { ok: true } : { ok: false, message: result.message };
  }

  /**
   * PUT /api/phone/subscription: the installed app's subscription replaces the one the hive holds. `origin` is the
   * page's, which the guard has checked: the VAPID subject.
   */
  async subscribePhone(body: unknown, origin: string): Promise<SettingsResponse> {
    this.phone.subscribe(body, origin);
    const status = await this.deps.sender.status({ fresh: false });
    return this.response(status);
  }

  /**
   * The page's report: whether the tab is in front, and whether it runs as the installed app. Only the Mac's page saves
   * its origin, which the Mac's notification links use.
   */
  reportPresence(tab: string, inFront: boolean, app: boolean, origin: string | undefined, kind: Client["kind"]): void {
    this.deps.presence.report(tab, inFront, app);
    if (kind === "mac") savePageOrigin(this.deps.db, origin);
  }

  /**
   * The settings with the sound that will actually play, so Settings picks that tile, the sounds to pick from, the
   * iPhone's switches, status and key, and Stay quiet.
   */
  private response(status: NotifyStatus): SettingsResponse {
    const stored = readNotificationSettings(this.deps.db);
    const sounds = this.deps.sounds.list();
    return {
      notifications: { ...stored, sound: effectiveSound(stored.sound, sounds) },
      status,
      sounds,
      phone: {
        notifications: readPhoneNotificationSettings(this.deps.db),
        status: this.phone.status(),
        publicKey: this.phone.publicKey(),
      },
      quiet: readStayQuiet(this.deps.db),
    };
  }

  /** settings.updated with the whole response, whatever changed: the iPhone's status changes outside the Mac's. */
  private async emitAll(): Promise<void> {
    if (this.closed) return;
    const status = await this.deps.sender.status({ fresh: false });
    this.lastStatus = JSON.stringify(status);
    this.deps.hub.emit({ type: "settings.updated", settings: this.response(status) });
  }

  /** settings.updated, with the whole response, whenever the status differs from the last one sent. */
  private emitIfChanged(status: NotifyStatus): void {
    const key = JSON.stringify(status);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
    this.deps.hub.emit({ type: "settings.updated", settings: this.response(status) });
  }

  /** What a Mac notification opens: the Tailscale page while it's on offer (the test one, Settings, is unnamed), else the stored page. */
  private macOpens(path: string, named = false): string {
    const page = this.deps.tailscalePage?.();
    if (page) return `${page.origin}${named ? namedPath(page.label, path) : path}`;
    return `${this.origin()}${path}`;
  }

  private origin(): string {
    return readPageOrigin(this.deps.db) ?? `http://127.0.0.1:${this.deps.hivePort}`;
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
   * paused card: docs/specs/2026-12-03-pause-before-build.md) is no wait at all, so neither the Mac nor the iPhone hears.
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
      for (const wait of ready) await this.deliver(wait);
    } catch (error) {
      this.log(`Notifications: a check failed: ${(error as Error).message}`);
    }
  }

  /**
   * Both channels, each behind its own gate. The iPhone's send isn't waited for: it may take 10 s, and the Mac's
   * notifications never wait on it.
   */
  private async deliver(wait: Wait): Promise<void> {
    void this.toPhone(wait, 0);
    await this.toMac(wait);
  }

  /**
   * The Mac's gate, read now, then the send, with the templates and sound saved now: a save during the settle delay
   * applies. A wait the gate stops is silenced for good.
   */
  private async toMac(wait: Wait): Promise<void> {
    const settings = readNotificationSettings(this.deps.db);
    const silenced = (why: string) => this.log(`Notification for "${wait.values.card}" not sent: ${why}.`);
    if (!settings.enabled) return silenced("notifications are off");
    if (!settings.kinds[wait.kind]) return silenced(`${wait.kind} is off`);
    if (this.deps.db.getProject(wait.projectId)?.notify === false) return silenced("its project is off");
    const quiet = await this.quietReason("mac");
    if (quiet) return silenced(quiet);
    const status = await this.deps.sender.status({ fresh: false });
    this.emitIfChanged(status);
    if (!status.macos || !status.helper) return silenced("terminal-notifier can't be used");
    await this.deps.sender.send({
      ...fillNotification(settings.texts, wait.values),
      open: this.macOpens(wait.path, true),
      group: wait.group,
      sound: effectiveSound(settings.sound, this.deps.sounds.list()),
    });
    this.emitIfChanged(await this.deps.sender.status({ fresh: false }));
  }

  /**
   * Why Stay quiet holds back the channel's wait now, as where the hive is in front, or null while it's off or the hive
   * is in front on neither device. Either device in front holds back both channels.
   */
  private async quietReason(channel: QuietChannel): Promise<string | null> {
    const quiet = readStayQuiet(this.deps.db);
    if (!quiet.on) return null;
    const where = await this.deps.presence.whereInFront(channel, quiet.idleMinutes * 60_000);
    if (where.mac && where.iphone) return "the hive is in front on the Mac and on the iPhone";
    if (where.mac) return "the hive's page is in front on the Mac";
    if (where.iphone) return "the hive's app is in front on the iPhone";
    return null;
  }

  /** Why the iPhone's gate stops the wait now, in its order, or null when it passes. */
  private async phoneGate(wait: Wait): Promise<string | null> {
    const settings = readPhoneNotificationSettings(this.deps.db);
    if (!settings.enabled) return "the iPhone's notifications are off";
    if (!settings.kinds[wait.kind]) return `${wait.kind} is off on the iPhone`;
    if (this.deps.db.getProject(wait.projectId)?.notifyPhone === false) return "its project is off on the iPhone";
    const quiet = await this.quietReason("iphone");
    if (quiet) return quiet;
    if (!this.phone.hasSubscription()) return "no iPhone has turned notifications on";
    return null;
  }

  /**
   * The iPhone's gate, then the send, with the texts saved now. A send that fails in a way that may pass is tried again
   * after 5 s, 30 s and 2 min, while the wait is still there and the gate still passes; the last failed try is the
   * iPhone's last failure.
   */
  private async toPhone(wait: Wait, attempt: number): Promise<void> {
    if (this.closed) return;
    try {
      const why = await this.phoneGate(wait);
      if (this.closed) return;
      if (why) {
        this.log(attempt === 0
          ? `iPhone notification for "${wait.values.card}" not sent: ${why}.`
          : `iPhone notification for "${wait.values.card}" not tried again: ${why}.`);
        return;
      }
      const texts = readNotificationSettings(this.deps.db).texts;
      const note = phoneNote(fillNotification(texts, wait.values), PHONE_OPENS, wait.group);
      const lastTry = attempt >= PHONE_RETRY_MS.length;
      const result = await this.phone.send(note, { lastTry });
      if (result.ok || !result.retry || lastTry || this.closed) return;
      const timer = setTimeout(() => {
        this.phoneRetries.delete(wait.key);
        const now = this.current().find((w) => w.key === wait.key);
        if (!now) {
          this.log(`iPhone notification for "${wait.values.card}" not tried again: its wait ended.`);
          return;
        }
        void this.toPhone(now, attempt + 1);
      }, PHONE_RETRY_MS[attempt]);
      this.phoneRetries.set(wait.key, timer);
    } catch (error) {
      this.log(`iPhone notification for "${wait.values.card}" failed: ${(error as Error).message}`);
    }
  }
}
