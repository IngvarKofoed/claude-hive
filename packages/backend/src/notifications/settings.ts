// What the notifications keep in the `settings` table (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md):
// the one shared set (`notifySettings`), the VAPID key pair every backend shares (`pushKey`), and the devices this
// backend sends to (`pushDevices`), with the upgrade that makes them from the rows before it. The old rows
// (`notifications`, `phoneNotifications`, `stayQuiet`, `phonePush`, `pageOrigin`) and the projects' `notify` and
// `notify_phone` columns stay where they are, unread, so a revert finds every switch as it was.
import { randomUUID } from "node:crypto";
import {
  DEFAULT_NOTIFY_TEXTS, defaultSharedSettings, IDLE_MINUTES_MAX, IDLE_MINUTES_MIN, newerSet, NOTIFY_KINDS,
  REMOVED_LIMIT, type DeviceOpens, type DeviceSwitches, type NotifyKind, type NotifyTexts, type PushJwk,
  type PushService, type SharedNotifySettings,
} from "@hive/shared";
import type { HiveDb } from "../db";
import { HttpError } from "../hive";

export const NOTIFY_SETTINGS = "notifySettings";
export const PUSH_KEY = "pushKey";
export const PUSH_DEVICES = "pushDevices";
/** The rows before this card, read only by the upgrade. */
const OLD_NOTIFICATIONS = "notifications";
const OLD_PHONE_NOTIFICATIONS = "phoneNotifications";
const OLD_STAY_QUIET = "stayQuiet";
const OLD_PHONE_PUSH = "phonePush";

const TEXT_KEYS = ["title", "subtitle", "message"] as const;
/** The longest template a set may carry. */
export const TEXT_LIMIT = 500;
/** The longest device id a set, a PATCH or a PUT may carry. */
export const DEVICE_ID_LIMIT = 100;
/** The most devices a set may carry switches for. */
const DEVICES_LIMIT = 200;

export { IDLE_MINUTES_MAX, IDLE_MINUTES_MIN };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isIdleMinutes = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= IDLE_MINUTES_MIN && v <= IDLE_MINUTES_MAX;
const isDeviceId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= DEVICE_ID_LIMIT;
const kindIds = new Set<string>(NOTIFY_KINDS.map((k) => k.id));

// ---------- The key and the devices, as stored ----------

/** The key pair every backend shares, and when it took its first device (null while it has none). */
export interface StoredKey {
  publicKey: string;
  privateJwk: PushJwk;
  since: string | null;
}

/** What every held device has, whatever its kind. */
interface StoredDeviceBase {
  id: string;
  name: string;
  opens: DeviceOpens;
  /** When this backend first held the device (ISO). */
  since: string;
}

/** A Web Push device: its subscription, and where it was PUT from. A stored row without `kind` is one of these. */
export interface StoredPushDevice extends StoredDeviceBase {
  kind: "push";
  endpoint: string;
  p256dh: string;
  auth: string;
  service: PushService;
  /** The page's https origin: the VAPID subject. */
  origin: string;
  /** The push service said it's gone, or the key changed under it. Cleared by the device's next PUT. */
  ended: { at: string; message: string } | null;
  /**
   * The ids of this backend's projects the device's Projects filter hides, so its badge counts what its Home shows
   * (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md). Empty for an older row; kept across a re-PUT.
   */
  hidden: string[];
}

/**
 * The Mac app (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md, The app as a device): no endpoint, keys
 * or origin, since it's reached over the page's own event stream; it opens the card, and never ends.
 */
export interface StoredAppDevice extends StoredDeviceBase {
  kind: "app";
  opens: "card";
}

/** A device this backend sends to. */
export type StoredDevice = StoredPushDevice | StoredAppDevice;

export function readKey(db: HiveDb): StoredKey | null {
  const stored = db.getSetting<unknown>(PUSH_KEY);
  if (!isObject(stored) || typeof stored.publicKey !== "string" || !isObject(stored.privateJwk)) return null;
  return {
    publicKey: stored.publicKey,
    privateJwk: stored.privateJwk as PushJwk,
    since: typeof stored.since === "string" ? stored.since : null,
  };
}

export function writeKey(db: HiveDb, key: StoredKey): void {
  db.setSetting(PUSH_KEY, key);
}

/** The held devices; a row that doesn't read is left out. A row without `kind` reads as a Web Push device. */
export function readDevices(db: HiveDb): StoredDevice[] {
  const stored = db.getSetting<unknown>(PUSH_DEVICES);
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((d): StoredDevice[] => {
    if (!isObject(d) || typeof d.id !== "string") return [];
    const base = {
      id: d.id,
      name: typeof d.name === "string" ? d.name : "Device",
      since: typeof d.since === "string" ? d.since : new Date(0).toISOString(),
    };
    if (d.kind === "app") return [{ ...base, kind: "app", opens: "card" }];
    if (d.kind !== undefined && d.kind !== "push") return [];
    if (typeof d.endpoint !== "string" || typeof d.p256dh !== "string" || typeof d.auth !== "string" ||
      typeof d.origin !== "string") return [];
    return [{
      ...base,
      kind: "push",
      opens: d.opens === "home" ? "home" : "card",
      endpoint: d.endpoint,
      p256dh: d.p256dh,
      auth: d.auth,
      service: d.service === "google" ? "google" : "apple",
      origin: d.origin,
      ended: isObject(d.ended) && typeof d.ended.at === "string" && typeof d.ended.message === "string"
        ? { at: d.ended.at, message: d.ended.message }
        : null,
      hidden: Array.isArray(d.hidden) ? d.hidden.filter((h): h is string => typeof h === "string") : [],
    }];
  });
}

export function writeDevices(db: HiveDb, devices: StoredDevice[]): void {
  db.setSetting(PUSH_DEVICES, devices);
}

// ---------- The shared set ----------

/** A device's switches as stored: each kind that isn't a boolean reads as on. */
function readSwitches(stored: unknown): DeviceSwitches | null {
  if (!isObject(stored)) return null;
  const kinds = Object.fromEntries(NOTIFY_KINDS.map((k) => [k.id, true])) as Record<NotifyKind, boolean>;
  if (isObject(stored.kinds)) {
    for (const { id } of NOTIFY_KINDS) if (typeof stored.kinds[id] === "boolean") kinds[id] = stored.kinds[id];
  }
  return { enabled: stored.enabled !== false, kinds, badge: stored.badge !== false };
}

/**
 * The held set over the defaults: never saved, the default texts, Stay quiet on at 3 minutes, no devices, nothing
 * removed. A field of the wrong type reads as its default.
 */
export function readShared(db: HiveDb): SharedNotifySettings {
  const stored = db.getSetting<unknown>(NOTIFY_SETTINGS);
  const set = defaultSharedSettings();
  if (!isObject(stored)) return set;
  if (typeof stored.savedAt === "string" && !Number.isNaN(Date.parse(stored.savedAt))) set.savedAt = stored.savedAt;
  if (isObject(stored.texts)) {
    for (const key of TEXT_KEYS) if (typeof stored.texts[key] === "string") set.texts[key] = stored.texts[key];
  }
  if (isObject(stored.quiet)) {
    if (typeof stored.quiet.on === "boolean") set.quiet.on = stored.quiet.on;
    if (isIdleMinutes(stored.quiet.idleMinutes)) set.quiet.idleMinutes = stored.quiet.idleMinutes;
  }
  if (isObject(stored.devices)) {
    for (const [id, switches] of Object.entries(stored.devices)) {
      const read = readSwitches(switches);
      if (read && isDeviceId(id)) set.devices[id] = read;
    }
  }
  if (Array.isArray(stored.removed)) set.removed = stored.removed.filter(isDeviceId).slice(-REMOVED_LIMIT);
  return set;
}

/**
 * A PUT /api/settings body as a set, checked as the old patches checked each field: `savedAt` an ISO time or null, the
 * three texts strings of at most 500 characters, Stay quiet's `on` a boolean and `idleMinutes` a whole number from 1 to
 * 60, each device's switches booleans for known kinds (a missing kind reads as on), and `removed` device ids, of which
 * the newest 50 are kept. Anything else is a 400 that names it.
 */
export function checkShared(body: unknown): SharedNotifySettings {
  if (!isObject(body)) throw new HttpError(400, "Send the whole set: { savedAt, texts, quiet, devices, removed }.");
  for (const key of Object.keys(body)) {
    if (!["savedAt", "texts", "quiet", "devices", "removed"].includes(key)) {
      throw new HttpError(400, `There's no notification setting called ${key}.`);
    }
  }
  const { savedAt, texts, quiet, devices, removed } = body;
  if (savedAt !== null && (typeof savedAt !== "string" || Number.isNaN(Date.parse(savedAt)))) {
    throw new HttpError(400, "savedAt must be an ISO time or null.");
  }
  if (!isObject(texts)) throw new HttpError(400, "texts must be an object with a title, subtitle and message.");
  const nextTexts = { ...DEFAULT_NOTIFY_TEXTS } as NotifyTexts;
  for (const [field, text] of Object.entries(texts)) {
    if (!(TEXT_KEYS as readonly string[]).includes(field)) throw new HttpError(400, `There's no notification text called ${field}.`);
    if (typeof text !== "string") throw new HttpError(400, `texts.${field} must be a string.`);
    if ([...text].length > TEXT_LIMIT) throw new HttpError(400, `texts.${field} is longer than ${TEXT_LIMIT} characters.`);
    nextTexts[field as keyof NotifyTexts] = text;
  }
  for (const field of TEXT_KEYS) if (!(field in texts)) throw new HttpError(400, `texts.${field} is missing.`);
  if (!isObject(quiet)) throw new HttpError(400, "quiet must be { on, idleMinutes }.");
  for (const key of Object.keys(quiet)) {
    if (key !== "on" && key !== "idleMinutes") throw new HttpError(400, `There's no Stay quiet setting called ${key}.`);
  }
  if (typeof quiet.on !== "boolean") throw new HttpError(400, "quiet.on must be true or false.");
  if (!isIdleMinutes(quiet.idleMinutes)) {
    throw new HttpError(400, `quiet.idleMinutes must be a whole number from ${IDLE_MINUTES_MIN} to ${IDLE_MINUTES_MAX}.`);
  }
  if (!isObject(devices)) throw new HttpError(400, "devices must be an object of each device's switches.");
  const entries = Object.entries(devices);
  if (entries.length > DEVICES_LIMIT) throw new HttpError(400, `devices holds more than ${DEVICES_LIMIT} devices.`);
  const nextDevices: Record<string, DeviceSwitches> = {};
  for (const [id, switches] of entries) {
    if (!isDeviceId(id)) throw new HttpError(400, `A device id must be 1 to ${DEVICE_ID_LIMIT} characters.`);
    if (!isObject(switches)) throw new HttpError(400, `devices.${id} must be { enabled, kinds }.`);
    if (typeof switches.enabled !== "boolean") throw new HttpError(400, `devices.${id}.enabled must be true or false.`);
    const kinds = Object.fromEntries(NOTIFY_KINDS.map((k) => [k.id, true])) as Record<NotifyKind, boolean>;
    if (switches.kinds !== undefined) {
      if (!isObject(switches.kinds)) throw new HttpError(400, `devices.${id}.kinds must be an object of switches.`);
      for (const [kind, on] of Object.entries(switches.kinds)) {
        if (!kindIds.has(kind)) throw new HttpError(400, `There's no notification kind called ${kind}.`);
        if (typeof on !== "boolean") throw new HttpError(400, `devices.${id}.kinds.${kind} must be true or false.`);
        kinds[kind as NotifyKind] = on;
      }
    }
    if (switches.badge !== undefined && typeof switches.badge !== "boolean") {
      throw new HttpError(400, `devices.${id}.badge must be true or false.`);
    }
    nextDevices[id] = { enabled: switches.enabled, kinds, badge: switches.badge !== false };
  }
  if (!Array.isArray(removed) || !removed.every(isDeviceId)) {
    throw new HttpError(400, `removed must be a list of device ids, each 1 to ${DEVICE_ID_LIMIT} characters.`);
  }
  return {
    savedAt: savedAt as string | null,
    texts: nextTexts,
    quiet: { on: quiet.on, idleMinutes: quiet.idleMinutes },
    devices: nextDevices,
    removed: [...new Set(removed)].slice(-REMOVED_LIMIT),
  };
}

/** What keeping a set changed beyond the set itself. */
export interface Kept {
  /** The held devices it dropped, being in `removed`. */
  dropped: string[];
  /** The projects whose notify_off lost a removed id. */
  projects: string[];
}

/**
 * Keeps a checked set only when it's newer than the held one (`newerSet`, null the oldest), and answers null otherwise.
 * Keeping it drops every held device listed in `removed`, and their ids from every project's notify_off.
 */
export function keepShared(db: HiveDb, set: SharedNotifySettings): Kept | null {
  if (!newerSet(set, readShared(db))) return null;
  return db.transaction(() => {
    db.setSetting(NOTIFY_SETTINGS, set);
    const removed = new Set(set.removed);
    const devices = readDevices(db);
    const dropped = devices.filter((d) => removed.has(d.id)).map((d) => d.id);
    if (dropped.length > 0) writeDevices(db, devices.filter((d) => !removed.has(d.id)));
    const projects: string[] = [];
    for (const project of db.listProjects()) {
      if (!project.notifyOff.some((id) => removed.has(id))) continue;
      db.setProjectNotifyOff(project.id, project.notifyOff.filter((id) => !removed.has(id)));
      projects.push(project.id);
    }
    return { dropped, projects };
  });
}

// ---------- The upgrade ----------

/** The old switches' shape, as `notifications` and `phoneNotifications` kept them: each that doesn't read, on. */
function oldSwitches(stored: unknown): DeviceSwitches {
  return readSwitches(stored) ?? readSwitches({})!;
}

/**
 * Once, while there's no `notifySettings` row: makes the shared set, the key and the devices from the rows before them.
 * `phonePush.vapid` becomes `pushKey`, its `since` the held subscription's `at` (null without one); the subscription
 * becomes a device named "iPhone" that opens Home, with a new id; the set takes the texts from `notifications`, Stay
 * quiet from `stayQuiet` and the iPhone's switches from `phoneNotifications`; each project with `notify_phone = 0` gets
 * the iPhone's id in notify_off. The Mac's own switches, its sound and `projects.notify` aren't carried over: Chrome on
 * the Mac is a new device. It only adds: no old row or column is written.
 */
export function upgradeNotifications(db: HiveDb, now: Date = new Date(), newId: () => string = randomUUID): void {
  if (db.getSetting<unknown>(NOTIFY_SETTINGS) !== undefined) return;
  db.transaction(() => {
    const set = defaultSharedSettings();
    const oldTexts = db.getSetting<unknown>(OLD_NOTIFICATIONS);
    if (isObject(oldTexts) && isObject(oldTexts.texts)) {
      for (const key of TEXT_KEYS) if (typeof oldTexts.texts[key] === "string") set.texts[key] = oldTexts.texts[key];
    }
    const quiet = db.getSetting<unknown>(OLD_STAY_QUIET);
    if (isObject(quiet)) {
      if (typeof quiet.on === "boolean") set.quiet.on = quiet.on;
      if (isIdleMinutes(quiet.idleMinutes)) set.quiet.idleMinutes = quiet.idleMinutes;
    }

    const phonePush = db.getSetting<unknown>(OLD_PHONE_PUSH);
    const vapid = isObject(phonePush) && isObject(phonePush.vapid) && typeof phonePush.vapid.publicKey === "string" &&
      isObject(phonePush.vapid.privateJwk)
      ? { publicKey: phonePush.vapid.publicKey, privateJwk: phonePush.vapid.privateJwk as PushJwk }
      : null;
    const sub = isObject(phonePush) && isObject(phonePush.subscription) ? phonePush.subscription : null;
    const subscription = sub && typeof sub.endpoint === "string" && typeof sub.p256dh === "string" &&
      typeof sub.auth === "string" && typeof sub.origin === "string"
      ? {
        endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, origin: sub.origin,
        at: typeof sub.at === "string" ? sub.at : now.toISOString(),
      }
      : null;

    // A subscription made with a key the row no longer holds can't be sent to: it's left behind with the old row.
    if (vapid && readKey(db) === null) writeKey(db, { ...vapid, since: subscription ? subscription.at : null });
    if (vapid && subscription && db.getSetting<unknown>(PUSH_DEVICES) === undefined) {
      const id = newId();
      writeDevices(db, [{
        kind: "push", id, name: "iPhone", opens: "home", endpoint: subscription.endpoint, p256dh: subscription.p256dh,
        auth: subscription.auth, service: "apple", origin: subscription.origin, since: subscription.at, ended: null, hidden: [],
      }]);
      set.devices[id] = oldSwitches(db.getSetting<unknown>(OLD_PHONE_NOTIFICATIONS));
      for (const projectId of db.listProjectIdsWithPhoneOff()) {
        const project = db.getProject(projectId);
        if (project) db.setProjectNotifyOff(projectId, [...project.notifyOff, id]);
      }
    }
    db.setSetting(NOTIFY_SETTINGS, set);
  });
}
