// Notifications when a card needs you (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md): the seven kinds the
// Settings page switches and the notifier reads, and the texts, with the one fill function the notifier and the page's
// examples share (docs/specs/2026-11-30-notification-sounds-and-texts.md). Every backend sends over Web Push to every
// device that lists it, with one key pair and one set of settings shared by all of them
// (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md): the key, the devices, the shared set, and the pure
// rules both sides decide by.

import type { ForYouKind } from "./index";

/** The seven switches under "What to notify about", in the Settings page's order. */
export type NotifyKind = "questions" | "stuck" | "usage-limit" | "your-turn" | "ready" | "chat-questions" | "landed";

export interface NotifyKindInfo {
  id: NotifyKind;
  label: string;
  description: string;
}

/**
 * The seven kinds, in the order Settings lists them, with the words it shows. Usage limit is the hive's own wait, never a
 * For you entry (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md).
 */
export const NOTIFY_KINDS: readonly NotifyKindInfo[] = [
  { id: "questions", label: "Questions", description: "A session asks you something, or asks to do something" },
  {
    id: "stuck",
    label: "Stuck",
    description: "A turn failed or stopped, a plan has to wait for code, or nothing runs and the card needs you to carry on",
  },
  {
    id: "usage-limit",
    label: "Usage limit",
    description: "The plan's usage limit stops your cards: once each time it's hit, with when it resets",
  },
  { id: "your-turn", label: "Your turn in a chat", description: "Refine, Mockup or Spec waits for your reply" },
  {
    id: "ready",
    label: "Ready for you",
    description:
      "A brief, mockup or spec its session calls ready, a spec to sign off or review again, an app to try, a card to land, an idea whose card is on main",
  },
  { id: "chat-questions", label: "Project chat questions", description: "A project chat asks you something" },
  { id: "landed", label: "Landed on main", description: "A card you landed is on main" },
];

/**
 * Which switch a For you entry falls under. A project chat's question is always `chat-questions`. A null kind never
 * notifies, on the Mac or the iPhone: only `paused`, a card you paused yourself
 * (docs/specs/2026-12-03-pause-before-build.md).
 */
export const NOTIFY_KIND_OF: Record<ForYouKind, NotifyKind | null> = {
  question: "questions",
  permission: "questions",
  stuck: "stuck",
  waiting: "stuck",
  "plan-waits": "stuck",
  "your-turn": "your-turn",
  ready: "ready",
  "sign-off": "ready",
  "review-again": "ready",
  "try-it": "ready",
  land: "ready",
  paused: null,
};

/** One set of templates for every notification. Each may hold the placeholders in NOTIFY_PLACEHOLDERS. */
export interface NotifyTexts {
  title: string;
  subtitle: string;
  message: string;
}

/** The templates a hive starts with: today's text, the project, the card, then For you's line. */
export const DEFAULT_NOTIFY_TEXTS: Readonly<NotifyTexts> = { title: "{project}", subtitle: "{card}", message: "{what}" };

/** The placeholders a template can hold, written `{key}`. */
export type NotifyPlaceholder = "project" | "card" | "what" | "lane" | "kind";

/** What each placeholder is filled with for one notification. */
export type NotifyValues = Record<NotifyPlaceholder, string>;

/** The placeholders, in the order the Settings page lists them, with the words it shows. */
export const NOTIFY_PLACEHOLDERS: readonly { key: NotifyPlaceholder; description: string }[] = [
  { key: "project", description: "the project's name" },
  { key: "card", description: "the card's title, or \"Chat: \" and the chat's title for a project chat" },
  { key: "what", description: "what it wants, as Home words it" },
  { key: "lane", description: "the card's lane, such as Build or Try it; empty for a project chat" },
  { key: "kind", description: "the switch it falls under, such as Questions" },
];

/** The example notifications Settings draws, and the test notification reads as the first. */
export const NOTIFY_EXAMPLES: readonly { caption: string; values: NotifyValues }[] = [
  {
    caption: "A card's question in Build",
    values: {
      project: "flux",
      card: "Adjustable printer font size",
      what: "Round the font size up or down?",
      lane: "Build",
      kind: "Questions",
    },
  },
  {
    caption: "A project chat's question",
    values: {
      project: "flux",
      card: "Chat: Printer settings cleanup",
      what: "Should the old print dialog stay for now?",
      lane: "",
      kind: "Project chat questions",
    },
  },
  {
    caption:
      "The usage limit stops a card. The first card it stops names the notification; nothing more while the limit holds.",
    values: {
      project: "claude-hive",
      card: "Search Done cards by commit",
      what: "5-hour limit hit · resets 15:50",
      lane: "Check",
      kind: "Usage limit",
    },
  },
  {
    caption: "A card lands on main",
    values: {
      project: "flux",
      card: "Adjustable printer font size",
      what: "Landed on main as abc1234.",
      lane: "Done",
      kind: "Landed on main",
    },
  },
];

/** The longest a notification's title, subtitle or message gets. */
export const NOTIFY_TEXT_LIMIT = 200;
/** An empty title would show as "Terminal", so it reads this. */
export const EMPTY_TITLE = "Claude Hive";
/** An empty message reads this, as it did before templates. */
export const EMPTY_MESSAGE = "Open the hive to see what it needs.";

/** A placeholder token: braces around anything without braces or white space. */
const TOKEN = /\{([^{}\s]+)\}/g;
const PLACEHOLDER_KEYS = new Set<string>(NOTIFY_PLACEHOLDERS.map((p) => p.key));

/** Cut to the limit, with an ellipsis. */
function cap(text: string, limit = NOTIFY_TEXT_LIMIT): string {
  const chars = [...text];
  return chars.length <= limit ? text : `${chars.slice(0, limit - 1).join("").trimEnd()}…`;
}

/** Each known `{key}` replaced by its value in one pass, so a value is never expanded again. */
function fill(template: string, values: NotifyValues): string {
  return template.replace(TOKEN, (token, key: string) =>
    PLACEHOLDER_KEYS.has(key) ? values[key as NotifyPlaceholder] : token);
}

/**
 * One notification's title, subtitle and message from the templates: the placeholders filled in one pass (an unknown
 * one, or one in another case, stays as typed), each trimmed at its ends, an empty title read as "Claude Hive" and an
 * empty message as "Open the hive to see what it needs.", and each capped at 200 characters. An empty subtitle stays
 * empty: the notification has none.
 */
export function fillNotification(texts: NotifyTexts, values: NotifyValues): NotifyTexts {
  const title = fill(texts.title, values).trim();
  const subtitle = fill(texts.subtitle, values).trim();
  const message = fill(texts.message, values).trim();
  return {
    title: cap(title || EMPTY_TITLE),
    subtitle: cap(subtitle),
    message: cap(message || EMPTY_MESSAGE),
  };
}

/** Each distinct `{…}` in a template that isn't a placeholder, braces included, in the order it first appears. */
export function unknownPlaceholders(template: string): string[] {
  const unknown: string[] = [];
  for (const [token, key] of template.matchAll(TOKEN)) {
    if (!PLACEHOLDER_KEYS.has(key ?? "") && !unknown.includes(token)) unknown.push(token);
  }
  return unknown;
}


// ---------- Web Push from every backend (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md) ----------

/** The push services a subscription's endpoint may be on: Apple's (the iPhone's app) and Google's (Chrome). */
export type PushService = "apple" | "google";

/** Each push service's one origin. An endpoint on any other is refused. */
export const PUSH_SERVICE_ORIGINS: Readonly<Record<PushService, string>> = {
  apple: "https://web.push.apple.com",
  google: "https://fcm.googleapis.com",
};

/** A push service in words, for its answers: "Google's push service answered 403…". */
export const PUSH_SERVICE_NAMES: Readonly<Record<PushService, string>> = {
  apple: "Apple's push service",
  google: "Google's push service",
};

/**
 * What a device's notification opens: Home for the installed app on a touch device
 * (docs/specs/2026-12-04-iphone-notifications-open-home-not-the-c.md), the card or chat itself for any other.
 */
export type DeviceOpens = "home" | "card";

/**
 * A backend's VAPID public key, the raw P-256 point in base64url, and `since`: when the key took its first device (ISO),
 * or null while it has none. `since` moves once, from null to a time, and never again.
 */
export interface PushKey {
  publicKey: string;
  since: string | null;
}

/** A P-256 private key as a JWK: what `KeyObject.export({ format: "jwk" })` gives. */
export interface PushJwk {
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  d?: string;
}

/** GET and PUT /api/push/key: the whole pair, which the page carries from the backend holding the winning key. */
export interface PushKeyPair extends PushKey {
  privateJwk: PushJwk;
}

/**
 * PUT /api/push/devices: a device registers its subscription. Without `id` the backend answers the id of the device it
 * holds with the same endpoint, or a new one. `key` is the public key the subscription was made with: another key than
 * the backend's is a 409, and the page runs its key sync again.
 */
export interface PushDeviceBody {
  id?: string;
  /** Absent on every Web Push body; the Mac app's body says "app" (`AppDeviceBody`). */
  kind?: "push";
  /** "iPhone", "iPad" or "<OS> · Chrome", numbered when it would clash ("iPhone 2"), stored as given. */
  name: string;
  opens: DeviceOpens;
  key: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/**
 * The two kinds of device a backend holds: a Web Push subscription (the iPhone's app, Chrome), or the Mac app, reached over
 * the page's own event stream (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md).
 */
export type DeviceKind = "push" | "app";

/**
 * PUT /api/push/devices from the Mac app: no subscription, no key. Without `id` the backend answers a new one; an id in
 * the shared set's `removed` is a 410.
 */
export interface AppDeviceBody {
  id?: string;
  /** "Mac app", numbered when it would clash ("Mac app 2"), stored as given. */
  name: string;
  kind: "app";
}

/** Either body PUT /api/push/devices takes. */
export type RegisterDeviceBody = PushDeviceBody | AppDeviceBody;

/** POST /api/push/devices/:id/shown: the Mac app's page reports what became of one note. */
export interface ShownBody {
  /** The note's id, as `notification.show` carried it. */
  note: string;
  ok: boolean;
  /** Why it didn't show, when `ok` is false. */
  message?: string;
}

/** PUT /api/push/devices' answer: the device's id, the same on every backend, and the settings afterwards. */
export interface PushDeviceAnswer {
  id: string;
  settings: SettingsResponse;
}

/** One device's switches in the shared set: Send notifications, and each kind. */
export interface DeviceSwitches {
  enabled: boolean;
  /** Every known kind, and any kind a newer page saved that this version doesn't know, kept as given. */
  kinds: Record<NotifyKind, boolean> & Record<string, boolean>;
  /**
   * Badge: whether the installed app on a touch device shows Home's count on its icon
   * (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md). Only such a device's cell can switch it.
   */
  badge: boolean;
}

/** Stay quiet: hold back every device's notifications while the hive is in front on any device. */
export interface QuietSettings {
  on: boolean;
  /** How long after you last used the Mac Chrome's page still counts as in front: whole minutes, 1–60. */
  idleMinutes: number;
}

/** The fewest and most minutes Stay quiet's field takes. */
export const IDLE_MINUTES_MIN = 1;
export const IDLE_MINUTES_MAX = 60;
/** The most ids `removed` keeps: the newest. */
export const REMOVED_LIMIT = 50;

/**
 * The one set of notification settings, saved on every backend as the `notifySettings` row. A backend keeps a PUT set
 * only when its `savedAt` is newer than its own (`newerSet`).
 */
export interface SharedNotifySettings {
  /** When a page saved it (ISO); null for a set the upgrade or the defaults made, never saved from a page. */
  savedAt: string | null;
  texts: NotifyTexts;
  quiet: QuietSettings;
  /** Each device's switches, by its id. A device with no entry reads as every switch on (`deviceSwitches`). */
  devices: Record<string, DeviceSwitches>;
  /** The ids of removed devices, the newest last, at most REMOVED_LIMIT. A backend that keeps the set drops them. */
  removed: string[];
}

/** A device a backend holds, as Settings' Your devices shows it. */
export interface DeviceStatus {
  id: string;
  name: string;
  opens: DeviceOpens;
  kind: DeviceKind;
  /** The push service its subscription is on; null for the Mac app, which has none. */
  service: PushService | null;
  /** When this backend first held the device (ISO). Your devices lists them oldest first. */
  since: string;
  /** The push service said the subscription is gone, or the key changed under it: when, and its words. */
  ended: { at: string; message: string } | null;
  /**
   * When the last notification to it reached its push service, or for the Mac app when its page reported it shown (ISO),
   * or null when none has in this run.
   */
  lastSentAt: string | null;
  /** The last send that failed, once its tries were used up; cleared by the next good send. */
  lastFailure: { at: string; message: string } | null;
}

/** GET and PUT /api/settings, and the `settings.updated` event. */
export interface SettingsResponse {
  shared: SharedNotifySettings;
  devices: DeviceStatus[];
  /** The key the backend holds, without its private part: GET /api/push/key gives that. */
  key: PushKey;
  /** The backend's own first label, from its Tailscale name, or null without one. */
  label: string | null;
}

/**
 * PUT /api/push/devices/:id/hidden: the ids of this backend's projects the device's Projects filter hides, so a push's
 * badge counts what its Home shows (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md).
 */
export interface HiddenProjectsBody {
  hidden: string[];
}

/** The most ids a hidden list takes. */
export const HIDDEN_LIMIT = 500;

/**
 * What a Web Push note carries for the app's badge: the sending backend's own label (or "own" without one) and its
 * count for this device, or null when the device's Badge switch is off. The service worker sums the latest per backend.
 */
export type PushBadge = { backend: string; count: number } | null;

/** POST /api/presence: whether this tab's page is in front of you. */
export interface PresenceBody {
  /** The tab id the page put on its /api/events stream. */
  tab: string;
  /**
   * Visible and focused, and also either the installed app on a touch device, or Chrome's idle detector reading you
   * active and the screen unlocked.
   */
  inFront: boolean;
  /** The page's device id, once it has one. */
  device?: string;
}

/** POST /api/push/devices/:id/test: how the test notification's send went. */
export type TestDeviceResult = { ok: true } | { ok: false; message: string };

/** Every switch on: a device with no entry in the shared set. */
export function allOnSwitches(): DeviceSwitches {
  return {
    enabled: true,
    kinds: Object.fromEntries(NOTIFY_KINDS.map((k) => [k.id, true])) as Record<NotifyKind, boolean> & Record<string, boolean>,
    badge: true,
  };
}

/** The set a backend starts with: never saved, the default texts, Stay quiet on at 3 minutes, no devices. */
export function defaultSharedSettings(): SharedNotifySettings {
  return { savedAt: null, texts: { ...DEFAULT_NOTIFY_TEXTS }, quiet: { on: true, idleMinutes: 3 }, devices: {}, removed: [] };
}

/** A device's switches in the set: a missing entry, a missing kind, or a missing badge, reads as on. */
export function deviceSwitches(shared: Pick<SharedNotifySettings, "devices">, id: string): DeviceSwitches {
  const entry = Object.prototype.hasOwnProperty.call(shared.devices, id) ? shared.devices[id] : undefined;
  const all = allOnSwitches();
  if (!entry) return all;
  for (const { id: kind } of NOTIFY_KINDS) if (typeof entry.kinds?.[kind] === "boolean") all.kinds[kind] = entry.kinds[kind];
  return { enabled: entry.enabled !== false, kinds: all.kinds, badge: typeof entry.badge === "boolean" ? entry.badge : true };
}

/** An ISO time as ms; NaN for anything that doesn't read. */
const timeOf = (iso: string): number => Date.parse(iso);

/**
 * Whether key `a` wins over key `b`: a key with a `since` beats one without; between two with one, the older wins; a
 * tie, or two without, goes to the smaller `publicKey`. A key never wins over itself.
 */
export function keyWins(a: PushKey, b: PushKey): boolean {
  if (a.since !== null && b.since === null) return true;
  if (a.since === null && b.since !== null) return false;
  if (a.since !== null && b.since !== null) {
    const ta = timeOf(a.since);
    const tb = timeOf(b.since);
    if (ta < tb) return true;
    if (ta > tb) return false;
  }
  return a.publicKey < b.publicKey;
}

/** The winning key among several, or null for none. */
export function winningKey<T extends PushKey>(keys: readonly T[]): T | null {
  let best: T | null = null;
  for (const key of keys) if (best === null || keyWins(key, best)) best = key;
  return best;
}

/** Whether set `a` is newer than set `b` by `savedAt`: null is the oldest, and an equal time is not newer. */
export function newerSet(a: Pick<SharedNotifySettings, "savedAt">, b: Pick<SharedNotifySettings, "savedAt">): boolean {
  if (a.savedAt === null) return false;
  if (b.savedAt === null) return true;
  return timeOf(a.savedAt) > timeOf(b.savedAt);
}
