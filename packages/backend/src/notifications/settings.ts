// The notification settings and the page's origin, stored in the `settings` table
// (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Settings, stored and served). The sound and the texts:
// docs/specs/2026-11-30-notification-sounds-and-texts.md.
import {
  DEFAULT_NOTIFY_TEXTS, NOTIFY_KINDS, type NotificationSettings, type NotifyKind, type NotifySound, type NotifyTexts,
  type PhoneNotificationSettings,
} from "@hive/shared";
import type { HiveDb } from "../db";
import { HttpError } from "../hive";

const NOTIFICATIONS = "notifications";
/** The iPhone's own switches (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md). */
const PHONE_NOTIFICATIONS = "phoneNotifications";
const PAGE_ORIGIN = "pageOrigin";
/** The switches at the top level: booleans. */
const TOP_KEYS = ["enabled", "quietInFront"] as const;
const TEXT_KEYS = ["title", "subtitle", "message"] as const;
/** The longest template a patch may save. */
export const TEXT_LIMIT = 500;

/** A missing row means every switch on, Stay quiet included, macOS default's sound and the default texts. */
export function defaultNotificationSettings(): NotificationSettings {
  return {
    enabled: true,
    kinds: Object.fromEntries(NOTIFY_KINDS.map((k) => [k.id, true])) as Record<NotifyKind, boolean>,
    sound: "default",
    quietInFront: true,
    texts: { ...DEFAULT_NOTIFY_TEXTS },
  };
}

/**
 * The stored sound. The old switch's `false` is None and `true` macOS default; any other non-empty string stays as
 * stored, unchecked against the folder: patchSettings saves the whole object it reads, so a fallback here would
 * overwrite a saved choice for good. Anything else is macOS default.
 */
function readSound(stored: unknown): NotifySound {
  if (stored === false) return "none";
  if (typeof stored === "string" && stored !== "") return stored;
  return "default";
}

/**
 * The stored settings over the defaults: a missing row, a missing key or a value of the wrong type reads as its
 * default. An empty text is kept: it's a choice, handled when the notification is filled.
 */
export function readNotificationSettings(db: HiveDb): NotificationSettings {
  const stored = db.getSetting<Record<string, unknown>>(NOTIFICATIONS);
  const settings = defaultNotificationSettings();
  if (!stored || typeof stored !== "object") return settings;
  for (const key of TOP_KEYS) if (typeof stored[key] === "boolean") settings[key] = stored[key] as boolean;
  settings.sound = readSound(stored.sound);
  const kinds = stored.kinds as Record<string, unknown> | undefined;
  if (kinds && typeof kinds === "object") {
    for (const { id } of NOTIFY_KINDS) if (typeof kinds[id] === "boolean") settings.kinds[id] = kinds[id] as boolean;
  }
  const texts = stored.texts as Record<string, unknown> | undefined;
  if (texts && typeof texts === "object") {
    for (const key of TEXT_KEYS) if (typeof texts[key] === "string") settings.texts[key] = texts[key] as string;
  }
  return settings;
}

/**
 * The sound that will actually play: a stored name that isn't among the system sounds plays, and shows, as macOS
 * default. The stored name stays, and comes back if the sound does.
 */
export function effectiveSound(sound: NotifySound, sounds: readonly string[]): NotifySound {
  return sound === "none" || sound === "default" || sounds.includes(sound) ? sound : "default";
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The settings after a patch (PATCH /api/settings): any subset. The switches, `kinds` too, take booleans; `sound`
 * takes "none", "default" or one of `sounds`; `texts` takes any of its three fields, each a string of at most 500
 * characters, merged over the current texts. Anything else refuses the whole patch with 400.
 */
export function applyPatch(current: NotificationSettings, patch: unknown, sounds: readonly string[]): NotificationSettings {
  if (!isObject(patch)) throw new HttpError(400, "Send { notifications } with the settings to change.");
  const next: NotificationSettings = { ...current, kinds: { ...current.kinds }, texts: { ...current.texts } };
  const kindIds = new Set<string>(NOTIFY_KINDS.map((k) => k.id));
  for (const [key, value] of Object.entries(patch)) {
    if (key === "kinds") {
      if (!isObject(value)) throw new HttpError(400, "kinds must be an object of switches.");
      for (const [kind, on] of Object.entries(value)) {
        if (!kindIds.has(kind)) throw new HttpError(400, `There's no notification kind called ${kind}.`);
        if (typeof on !== "boolean") throw new HttpError(400, `kinds.${kind} must be true or false.`);
        next.kinds[kind as NotifyKind] = on;
      }
    } else if (key === "sound") {
      if (typeof value !== "string" || (value !== "none" && value !== "default" && !sounds.includes(value))) {
        throw new HttpError(400, "sound must be none, default or the name of a macOS sound.");
      }
      next.sound = value;
    } else if (key === "texts") {
      if (!isObject(value)) throw new HttpError(400, "texts must be an object with a title, subtitle or message.");
      for (const [field, text] of Object.entries(value)) {
        if (!(TEXT_KEYS as readonly string[]).includes(field)) {
          throw new HttpError(400, `There's no notification text called ${field}.`);
        }
        if (typeof text !== "string") throw new HttpError(400, `texts.${field} must be a string.`);
        if ([...text].length > TEXT_LIMIT) {
          throw new HttpError(400, `texts.${field} is longer than ${TEXT_LIMIT} characters.`);
        }
        next.texts[field as keyof NotifyTexts] = text;
      }
    } else if ((TOP_KEYS as readonly string[]).includes(key)) {
      if (typeof value !== "boolean") throw new HttpError(400, `${key} must be true or false.`);
      next[key as (typeof TOP_KEYS)[number]] = value;
    } else {
      throw new HttpError(400, `There's no notification setting called ${key}.`);
    }
  }
  return next;
}

export function saveNotificationSettings(db: HiveDb, settings: NotificationSettings): void {
  db.setSetting(NOTIFICATIONS, settings);
}

// ---------- The iPhone's switches (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Settings) ----------

/** A missing row means every switch on, Stay quiet included. */
export function defaultPhoneNotificationSettings(): PhoneNotificationSettings {
  return {
    enabled: true,
    kinds: Object.fromEntries(NOTIFY_KINDS.map((k) => [k.id, true])) as Record<NotifyKind, boolean>,
    quietInFront: true,
  };
}

/** The stored switches over the defaults: a missing row, key or a value of the wrong type reads as its default. */
export function readPhoneNotificationSettings(db: HiveDb): PhoneNotificationSettings {
  const stored = db.getSetting<Record<string, unknown>>(PHONE_NOTIFICATIONS);
  const settings = defaultPhoneNotificationSettings();
  if (!isObject(stored)) return settings;
  for (const key of TOP_KEYS) if (typeof stored[key] === "boolean") settings[key] = stored[key] as boolean;
  const kinds = stored.kinds;
  if (isObject(kinds)) {
    for (const { id } of NOTIFY_KINDS) if (typeof kinds[id] === "boolean") settings.kinds[id] = kinds[id] as boolean;
  }
  return settings;
}

/**
 * The iPhone's switches after a patch (PATCH /api/settings `{ phone }`): any subset, checked as `applyPatch` checks the
 * Mac's. There's no sound and no texts: iOS plays its own sound, and the texts are the Mac's.
 */
export function applyPhonePatch(current: PhoneNotificationSettings, patch: unknown): PhoneNotificationSettings {
  if (!isObject(patch)) throw new HttpError(400, "Send { phone } with the iPhone's settings to change.");
  const next: PhoneNotificationSettings = { ...current, kinds: { ...current.kinds } };
  const kindIds = new Set<string>(NOTIFY_KINDS.map((k) => k.id));
  for (const [key, value] of Object.entries(patch)) {
    if (key === "kinds") {
      if (!isObject(value)) throw new HttpError(400, "phone.kinds must be an object of switches.");
      for (const [kind, on] of Object.entries(value)) {
        if (!kindIds.has(kind)) throw new HttpError(400, `There's no notification kind called ${kind}.`);
        if (typeof on !== "boolean") throw new HttpError(400, `phone.kinds.${kind} must be true or false.`);
        next.kinds[kind as NotifyKind] = on;
      }
    } else if ((TOP_KEYS as readonly string[]).includes(key)) {
      if (typeof value !== "boolean") throw new HttpError(400, `phone.${key} must be true or false.`);
      next[key as (typeof TOP_KEYS)[number]] = value;
    } else {
      throw new HttpError(400, `There's no iPhone notification setting called ${key}.`);
    }
  }
  return next;
}

export function savePhoneNotificationSettings(db: HiveDb, settings: PhoneNotificationSettings): void {
  db.setSetting(PHONE_NOTIFICATIONS, settings);
}

/** The origins localOnly lets a page call from: the hive's own address, on one of its ports. */
const ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost):(\d+)$/;

/** The page's own origin, as its last presence report sent it; null until one has. */
export function readPageOrigin(db: HiveDb): string | null {
  const origin = db.getSetting<unknown>(PAGE_ORIGIN);
  return typeof origin === "string" && ORIGIN.test(origin) ? origin : null;
}

/** Saves the page's origin when it's a hive origin that differs from the stored one. Says whether it saved. */
export function savePageOrigin(db: HiveDb, origin: string | undefined): boolean {
  if (!origin || !ORIGIN.test(origin) || readPageOrigin(db) === origin) return false;
  db.setSetting(PAGE_ORIGIN, origin);
  return true;
}

/**
 * At startup: a saved origin on a port this run doesn't use (the hive's own and Vite's) is deleted, so a switch from
 * `npm run dev` to a built hive, or to other ports, never leaves a dead link.
 */
export function dropForeignOrigin(db: HiveDb, ports: number[]): void {
  const stored = db.getSetting<unknown>(PAGE_ORIGIN);
  if (stored === undefined) return;
  const match = typeof stored === "string" ? ORIGIN.exec(stored) : null;
  if (!match || !ports.includes(Number(match[2]))) db.deleteSetting(PAGE_ORIGIN);
}
