// The notifier: a macOS notification each time a card joins For you, or a project chat asks you something
// (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, The notifier). For you decides what notifies, in its
// own words; the hub's events only say when to look again. A wait is a card plus its waitingSince, or a chat's pending
// item. One notification per wait: what was waiting at startup is seeded as seen, a wait must last the settle delay,
// and a wait the switches or the page silence is never sent later. A wait carries the placeholders' values, and the
// saved templates and sound are read when it's sent (docs/specs/2026-11-30-notification-sounds-and-texts.md).
import {
  fillNotification, LANES, NOTIFY_EXAMPLES, NOTIFY_KIND_OF, NOTIFY_KINDS, type HiveEvent, type NotifyKind, type NotifyStatus,
  type NotifyValues, type PlaySoundResult, type SettingsResponse, type TestNotificationResult,
} from "@hive/shared";
import { questionLine } from "../board/forYou";
import type { ProjectChats } from "../chats";
import type { HiveDb } from "../db";
import type { EventHub } from "../events";
import type { Hive } from "../hive";
import type { Presence } from "./presence";
import type { NotificationSender } from "./sender";
import {
  applyPatch, dropForeignOrigin, effectiveSound, readNotificationSettings, readPageOrigin, saveNotificationSettings,
  savePageOrigin,
} from "./settings";
import type { SystemSounds } from "./sounds";
import { HttpError } from "../hive";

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
  /** This run's ports, localOnly's list: a saved page origin on another port is dropped at startup. */
  ports: number[];
  /** The hive's own port: links use it until a page has reported its origin. */
  hivePort: number;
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
  /** The page to open, without the origin. */
  path: string;
  group: string;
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
  private lastStatus: string | null = null;
  private closed = false;

  constructor(private deps: NotifierDeps) {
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
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ---------- Settings (GET/PATCH /api/settings, POST /api/settings/test, POST /api/presence) ----------

  /** The switches, and whether a notification can reach you, looking for the helper afresh. */
  async settings(): Promise<SettingsResponse> {
    const status = await this.deps.sender.status({ fresh: true });
    this.emitIfChanged(status);
    return this.response(status);
  }

  /**
   * Saves any subset of the switches, the sound and the texts; refuses anything else. It saves the stored settings,
   * never the effective sound, so a stored sound missing from the folder survives a patch of another setting. Always
   * sends settings.updated.
   */
  async patchSettings(patch: unknown): Promise<SettingsResponse> {
    const next = applyPatch(readNotificationSettings(this.deps.db), patch, this.deps.sounds.list());
    saveNotificationSettings(this.deps.db, next);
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
      open: `${this.origin()}/settings`,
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

  /** The page's report: whether the tab is in front, and its origin, saved when it changed. */
  reportPresence(tab: string, inFront: boolean, origin: string | undefined): void {
    this.deps.presence.report(tab, inFront);
    savePageOrigin(this.deps.db, origin);
  }

  /** The settings with the sound that will actually play, so Settings picks that tile, and the sounds to pick from. */
  private response(status: NotifyStatus): SettingsResponse {
    const stored = readNotificationSettings(this.deps.db);
    const sounds = this.deps.sounds.list();
    return { notifications: { ...stored, sound: effectiveSound(stored.sound, sounds) }, status, sounds };
  }

  /** settings.updated, with the whole response, whenever the status differs from the last one sent. */
  private emitIfChanged(status: NotifyStatus): void {
    const key = JSON.stringify(status);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
    this.deps.hub.emit({ type: "settings.updated", settings: this.response(status) });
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

  /** Every wait now: For you's entries, and each chat's open question. */
  private current(): Wait[] {
    const waits: Wait[] = this.deps.hive.forYou().items.map((item) => ({
      key: `card:${item.card.id}@${item.since}`,
      kind: NOTIFY_KIND_OF[item.kind],
      projectId: item.card.projectId,
      values: {
        project: item.projectName,
        card: item.card.title,
        what: item.text,
        lane: LANES.find((l) => l.id === item.card.lane)?.name ?? "",
        kind: kindLabel(NOTIFY_KIND_OF[item.kind]),
      },
      path: `/cards/${encodeURIComponent(item.card.id)}`,
      group: `hive-${item.card.id}`,
    }));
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
   * The gate, read now, then the send, with the templates and sound saved now: a save during the settle delay
   * applies. A wait the gate stops is silenced for good.
   */
  private async deliver(wait: Wait): Promise<void> {
    const settings = readNotificationSettings(this.deps.db);
    const silenced = (why: string) => this.log(`Notification for "${wait.values.card}" not sent: ${why}.`);
    if (!settings.enabled) return silenced("notifications are off");
    if (!settings.kinds[wait.kind]) return silenced(`${wait.kind} is off`);
    if (this.deps.db.getProject(wait.projectId)?.notify === false) return silenced("its project is off");
    if (settings.quietInFront && this.deps.presence.anyInFront()) return silenced("the hive's page is in front");
    const status = await this.deps.sender.status({ fresh: false });
    this.emitIfChanged(status);
    if (!status.macos || !status.helper) return silenced("terminal-notifier can't be used");
    await this.deps.sender.send({
      ...fillNotification(settings.texts, wait.values),
      open: `${this.origin()}${wait.path}`,
      group: wait.group,
      sound: effectiveSound(settings.sound, this.deps.sounds.list()),
    });
    this.emitIfChanged(await this.deps.sender.status({ fresh: false }));
  }
}
