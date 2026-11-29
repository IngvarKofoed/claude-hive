// The notification switches and the page's origin, stored in the `settings` table
// (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Settings, stored and served).
import { NOTIFY_KINDS, type NotificationSettings, type NotifyKind } from "@hive/shared";
import type { HiveDb } from "../db";
import { HttpError } from "../hive";

const NOTIFICATIONS = "notifications";
const PAGE_ORIGIN = "pageOrigin";
const TOP_KEYS = ["enabled", "sound", "quietInFront"] as const;

/** A missing row means every switch on, Stay quiet included. */
export function defaultNotificationSettings(): NotificationSettings {
  return {
    enabled: true,
    kinds: Object.fromEntries(NOTIFY_KINDS.map((k) => [k.id, true])) as Record<NotifyKind, boolean>,
    sound: true,
    quietInFront: true,
  };
}

/** The stored switches over the defaults: a missing row, a missing key or a value that isn't a boolean reads as on. */
export function readNotificationSettings(db: HiveDb): NotificationSettings {
  const stored = db.getSetting<Record<string, unknown>>(NOTIFICATIONS);
  const settings = defaultNotificationSettings();
  if (!stored || typeof stored !== "object") return settings;
  for (const key of TOP_KEYS) if (typeof stored[key] === "boolean") settings[key] = stored[key] as boolean;
  const kinds = stored.kinds as Record<string, unknown> | undefined;
  if (kinds && typeof kinds === "object") {
    for (const { id } of NOTIFY_KINDS) if (typeof kinds[id] === "boolean") settings.kinds[id] = kinds[id] as boolean;
  }
  return settings;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The switches after a patch (PATCH /api/settings): any subset, `kinds` too. An unknown key, or a value that isn't a
 * boolean, refuses the whole patch with 400.
 */
export function applyPatch(current: NotificationSettings, patch: unknown): NotificationSettings {
  if (!isObject(patch)) throw new HttpError(400, "Send { notifications } with the switches to change.");
  const next: NotificationSettings = { ...current, kinds: { ...current.kinds } };
  const kindIds = new Set<string>(NOTIFY_KINDS.map((k) => k.id));
  for (const [key, value] of Object.entries(patch)) {
    if (key === "kinds") {
      if (!isObject(value)) throw new HttpError(400, "kinds must be an object of switches.");
      for (const [kind, on] of Object.entries(value)) {
        if (!kindIds.has(kind)) throw new HttpError(400, `There's no notification kind called ${kind}.`);
        if (typeof on !== "boolean") throw new HttpError(400, `kinds.${kind} must be true or false.`);
        next.kinds[kind as NotifyKind] = on;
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
