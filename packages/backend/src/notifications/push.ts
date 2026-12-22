// Web Push to every device that lists this backend (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md,
// The shared key; Devices; Sending). One VAPID key pair, the same on every backend, which the page carries between them:
// a key with no devices loses to any key that has one, and among keys with devices the oldest `since` wins, so a backend
// adopts only a winning key and never flips back. Each device is a subscription on Apple's or Google's push service,
// with an id that's the same on every backend. A send POSTs the encrypted note to the device's push service and reads
// its answer: sent, gone (the device ends here), refused, or a failure that may pass, which the notifier tries again.
// What happened last lives in memory, per device.
import { createPrivateKey, createPublicKey, randomUUID, type webcrypto } from "node:crypto";
import {
  keyWins, PUSH_SERVICE_NAMES, PUSH_SERVICE_ORIGINS, type DeviceOpens, type DeviceStatus, type PushJwk, type PushKey,
  type PushBadge, type PushKeyPair, type PushService,
} from "@hive/shared";
import type { HiveDb } from "../db";
import { HttpError } from "../hive";
import {
  DEVICE_ID_LIMIT, readDevices, readKey, writeDevices, writeKey, type StoredAppDevice, type StoredDevice, type StoredKey,
  type StoredPushDevice,
} from "./settings";
import { encrypt, makeVapidKeys, vapidAuth } from "./webPush";

/**
 * How long a push service keeps a notification for a device that's off, or for Chrome while it's quit: 12 h, in s. The
 * Mac app's held notes last as long (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md).
 */
export const TTL_S = 43_200;
/** How long a send may take before it counts as a failure that may pass. */
export const PUSH_SEND_TIMEOUT_MS = 10_000;
/** The longest device name a PUT may store. */
const NAME_LIMIT = 60;

/** One notification, as the service worker shows it. */
export interface PushNote {
  title: string;
  /** The subtitle and message on two lines, or the message alone: a web notification has no subtitle of its own. */
  body: string;
  /** The page to open on a click, without the origin. */
  path: string;
  /** A newer notification with the same tag replaces the older one. */
  tag: string;
  /**
   * The app's badge: this backend's count for the device, or null to clear it, which the notifier fills on every send
   * (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md). Absent, the service worker leaves the badge.
   */
  badge?: PushBadge;
}

/** The note from the filled texts: the title as it is, and the subtitle above the message when there is one. */
export function pushNote(filled: { title: string; subtitle: string; message: string }, path: string, tag: string): PushNote {
  return { title: filled.title, body: filled.subtitle ? `${filled.subtitle}\n${filled.message}` : filled.message, path, tag };
}

/** How a send went. `retry`: it failed in a way that may pass (the network, a timeout, 429, a 5xx). */
export type PushSendResult = { ok: true } | { ok: false; retry: boolean; message: string };

/** The words a device ends with when this backend adopts another key: its subscription was made with the old one. */
export const keyChangedLine = (name: string): string =>
  `The hive's key changed. ${name} turns notifications on again by itself the next time it opens the hive.`;

/** The 403's hint: the push service refused the hive's key, as after the key changed under the subscription. */
export const refusedHint = (name: string): string => `Open the hive on ${name} to turn its notifications on again.`;

export interface PushDevicesDeps {
  db: HiveDb;
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (message: string) => void;
  timeoutMs?: number;
  /** A new device's id; a UUID unless a test gives it. */
  newId?: () => string;
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** The bytes of a base64url value, or null when it isn't one. */
function bytesOf(value: unknown): Buffer | null {
  if (typeof value !== "string" || !BASE64URL.test(value)) return null;
  return Buffer.from(value.replace(/=+$/, ""), "base64url");
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The push service an endpoint is on, or null for any other origin. */
function serviceOf(endpoint: string): PushService | null {
  let origin: string;
  try {
    origin = new URL(endpoint).origin;
  } catch {
    return null;
  }
  for (const [service, allowed] of Object.entries(PUSH_SERVICE_ORIGINS) as [PushService, string][]) {
    if (origin === allowed && endpoint.startsWith(`${allowed}/`)) return service;
  }
  return null;
}

/** The public key, the raw P-256 point in base64url, that a private JWK's own `d` makes; null when it isn't one. */
function publicKeyOf(jwk: PushJwk): string | null {
  try {
    if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d || !jwk.x || !jwk.y) return null;
    const derived = createPublicKey(createPrivateKey({ key: jwk as webcrypto.JsonWebKey, format: "jwk" }))
      .export({ format: "jwk" }) as PushJwk;
    if (derived.x !== jwk.x || derived.y !== jwk.y) return null;
    return Buffer.concat([Buffer.from([0x04]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")])
      .toString("base64url");
  } catch {
    return null;
  }
}

export class PushDevices {
  /** Each device's last send and last failure, in memory, by its id. */
  private memory = new Map<string, { lastSentAt: string | null; lastFailure: { at: string; message: string } | null }>();
  private listeners = new Set<() => void>();

  constructor(private deps: PushDevicesDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private log(message: string): void {
    (this.deps.log ?? console.log)(message);
  }

  /** Called on every change of the key, the devices or their status: Settings and the ☰ mark follow it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  // ---------- The shared key ----------

  /** The key pair, made the first time it's needed, with `since` null. */
  private storedKey(): StoredKey {
    const held = readKey(this.deps.db);
    if (held) return held;
    const made = { ...makeVapidKeys(), since: null };
    writeKey(this.deps.db, made);
    this.log("Made the hive's key for push notifications.");
    return made;
  }

  /** The public key and its `since`: what SettingsResponse carries. */
  key(): PushKey {
    const { publicKey, since } = this.storedKey();
    return { publicKey, since };
  }

  /** The whole pair, the private part included: GET /api/push/key. */
  keyPair(): PushKeyPair {
    return { ...this.storedKey() };
  }

  /**
   * PUT /api/push/key: the pair is checked (its JWK's own `d`, `x` and `y` must make the public key), then the same
   * public key with a `since` this backend lacks only stamps it, and another key is adopted only when it wins over the
   * held one. Adopting ends every held device's subscription here, since each was made with the old key. Answers the
   * key held afterwards, whatever it did.
   */
  adoptKey(body: unknown): PushKey {
    if (!isObject(body) || typeof body.publicKey !== "string" || !isObject(body.privateJwk)) {
      throw new HttpError(400, "Send { publicKey, privateJwk, since } from GET /api/push/key.");
    }
    const since = body.since;
    if (since !== null && (typeof since !== "string" || Number.isNaN(Date.parse(since)))) {
      throw new HttpError(400, "since must be an ISO time or null.");
    }
    const jwk = body.privateJwk as PushJwk;
    if (publicKeyOf(jwk) !== body.publicKey) {
      throw new HttpError(400, "The key's private part doesn't make its public key.");
    }
    const offered: StoredKey = {
      publicKey: body.publicKey,
      privateJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d },
      since: since as string | null,
    };
    const held = readKey(this.deps.db);
    if (!held) {
      writeKey(this.deps.db, offered);
      this.log("Took the hive's shared key for push notifications.");
      this.changed();
      return { publicKey: offered.publicKey, since: offered.since };
    }
    if (held.publicKey === offered.publicKey) {
      if (held.since === null && offered.since !== null) {
        writeKey(this.deps.db, { ...held, since: offered.since });
        this.changed();
        return { publicKey: held.publicKey, since: offered.since };
      }
      return { publicKey: held.publicKey, since: held.since };
    }
    if (!keyWins(offered, held)) return { publicKey: held.publicKey, since: held.since };
    writeKey(this.deps.db, offered);
    const at = this.now().toISOString();
    const devices = readDevices(this.deps.db);
    // The Mac app has no subscription, so another key changes nothing for it.
    writeDevices(this.deps.db, devices.map((d) =>
      d.kind === "push" ? { ...d, ended: d.ended ?? { at, message: keyChangedLine(d.name) } } : d));
    const ended = devices.filter((d) => d.kind === "push").length;
    this.log(`Took the hive's shared key for push notifications; ${ended} device(s) turn notifications on again.`);
    this.changed();
    return { publicKey: offered.publicKey, since: offered.since };
  }

  // ---------- The devices ----------

  devices(): StoredDevice[] {
    return readDevices(this.deps.db);
  }

  device(id: string): StoredDevice | undefined {
    return this.devices().find((d) => d.id === id);
  }

  /** Every held device with its last send and failure, oldest first. The Mac app has no service and never ends. */
  statuses(): DeviceStatus[] {
    return this.devices()
      .map((d): DeviceStatus => ({
        id: d.id, name: d.name, opens: d.opens, kind: d.kind,
        service: d.kind === "push" ? d.service : null,
        since: d.since,
        ended: d.kind === "push" ? d.ended : null,
        lastSentAt: this.memory.get(d.id)?.lastSentAt ?? null, lastFailure: this.memory.get(d.id)?.lastFailure ?? null,
      }))
      .sort((a, b) => a.since.localeCompare(b.since));
  }

  /**
   * PUT /api/push/devices: registers a device's subscription and answers its id. `origin` is the page's, which the
   * guard has checked: the VAPID subject, and it must be https (the Mac's own localhost page can't take Web Push).
   * Refused with 400 for anything malformed, 409 when the subscription was made with another key than this backend's,
   * and 410 when the id is in the shared set's `removed`. Without an id, the device held with the same endpoint answers
   * with its id and keeps its name; otherwise it's a new device. A known endpoint held under another id is replaced: one
   * row per endpoint. The key's `since` is stamped by its first device, and the device's `ended` is cleared.
   */
  register(body: unknown, origin: string, removed: readonly string[]): { id: string } {
    if (isObject(body) && body.kind === "app") return this.registerApp(body, removed);
    if (isObject(body) && body.kind !== undefined && body.kind !== "push") {
      throw new HttpError(400, "kind must be push or app.");
    }
    if (!/^https:\/\/[^/]+$/.test(origin)) {
      throw new HttpError(400, "A device turns notifications on from the hive's https page, not from localhost.");
    }
    if (!isObject(body)) throw new HttpError(400, "Send { id?, name, opens, key, endpoint, keys: { p256dh, auth } }.");
    const { id, name, opens, key, endpoint, keys } = body;
    if (id !== undefined && (typeof id !== "string" || id.length === 0 || id.length > DEVICE_ID_LIMIT)) {
      throw new HttpError(400, `id must be 1 to ${DEVICE_ID_LIMIT} characters.`);
    }
    if (typeof name !== "string" || name.trim() === "" || [...name].length > NAME_LIMIT) {
      throw new HttpError(400, `name must be 1 to ${NAME_LIMIT} characters.`);
    }
    if (opens !== "home" && opens !== "card") throw new HttpError(400, "opens must be home or card.");
    const service = typeof endpoint === "string" && endpoint.length <= 2000 ? serviceOf(endpoint) : null;
    if (!service || typeof endpoint !== "string") {
      throw new HttpError(400,
        `The endpoint must be on Apple's push service, ${PUSH_SERVICE_ORIGINS.apple}/…, or Google's, ${PUSH_SERVICE_ORIGINS.google}/….`);
    }
    if (!isObject(keys)) throw new HttpError(400, "Send keys: { p256dh, auth }.");
    const p256dh = bytesOf(keys.p256dh);
    if (!p256dh || p256dh.length !== 65 || p256dh[0] !== 0x04) {
      throw new HttpError(400, "keys.p256dh must be a P-256 public key: 65 bytes, base64url.");
    }
    const auth = bytesOf(keys.auth);
    if (!auth || auth.length !== 16) throw new HttpError(400, "keys.auth must be 16 bytes, base64url.");
    const held = this.storedKey();
    if (key !== held.publicKey) {
      throw new HttpError(409, "The subscription was made with another key than this hive's. The page brings every hive to one key, then subscribes again.");
    }
    if (typeof id === "string" && removed.includes(id)) {
      throw new HttpError(410, "This device was removed. Turn notifications on again on it to add it back.");
    }

    const now = this.now().toISOString();
    let devices = readDevices(this.deps.db);
    const pushRows = devices.filter((d): d is StoredPushDevice => d.kind === "push");
    // A device removed while this backend held it under the same endpoint isn't handed back its id.
    const byEndpoint = pushRows.find((d) => d.endpoint === endpoint && !removed.includes(d.id));
    const deviceId = typeof id === "string" ? id : (byEndpoint?.id ?? (this.deps.newId ?? randomUUID)());
    const heldUnderId = devices.find((d) => d.id === deviceId);
    const known = heldUnderId?.kind === "push" ? heldUnderId : undefined;
    const replaced = pushRows.filter((d) => d.id !== deviceId && d.endpoint === endpoint).map((d) => d.id);
    const device: StoredPushDevice = {
      kind: "push",
      id: deviceId,
      // Without an id, a device this backend already holds keeps its name: the page names a device once.
      name: typeof id !== "string" && known ? known.name : name.trim(),
      opens,
      endpoint,
      p256dh: p256dh.toString("base64url"),
      auth: auth.toString("base64url"),
      service,
      origin,
      since: heldUnderId?.since ?? now,
      ended: null,
      // The filter the page last reported stays until it reports again.
      hidden: known?.hidden ?? [],
    };
    devices = devices.filter((d) => d.id !== deviceId && !replaced.includes(d.id));
    devices.push(device);
    this.deps.db.transaction(() => {
      writeDevices(this.deps.db, devices);
      if (held.since === null) writeKey(this.deps.db, { ...held, since: now });
    });
    for (const gone of replaced) this.memory.delete(gone);
    if (known?.endpoint !== endpoint) this.memory.delete(deviceId);
    if (!known || known.endpoint !== endpoint || known.ended || known.name !== device.name) {
      this.log(`${device.name} turned notifications on (${PUSH_SERVICE_NAMES[service]}).`);
    }
    this.changed();
    return { id: deviceId };
  }

  /**
   * PUT /api/push/devices/:id/hidden (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md): the ids of
   * this backend's projects the device's Projects filter hides, already checked. 404 unless a Web Push device with that
   * id is held. Nothing on the page shows it, so it sends no `settings.updated`.
   */
  setHidden(id: string, hidden: string[]): void {
    const devices = readDevices(this.deps.db);
    const device = devices.find((d) => d.id === id);
    if (!device || device.kind !== "push") throw new HttpError(404, "This hive holds no such device.");
    writeDevices(this.deps.db, devices.map((d) => (d.id === id && d.kind === "push" ? { ...d, hidden: [...new Set(hidden)] } : d)));
  }

  /**
   * The Mac app's PUT (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md, The app as a device): no https
   * check and no key check, since it has no subscription. 410 for an id in `removed`; without an id, a new one. The name is
   * stored as given, it always opens the card, and the key's `since` isn't stamped by it: only a subscription made with
   * the key counts.
   */
  private registerApp(body: Record<string, unknown>, removed: readonly string[]): { id: string } {
    const { id, name } = body;
    if (id !== undefined && (typeof id !== "string" || id.length === 0 || id.length > DEVICE_ID_LIMIT)) {
      throw new HttpError(400, `id must be 1 to ${DEVICE_ID_LIMIT} characters.`);
    }
    if (typeof name !== "string" || name.trim() === "" || [...name].length > NAME_LIMIT) {
      throw new HttpError(400, `name must be 1 to ${NAME_LIMIT} characters.`);
    }
    if (typeof id === "string" && removed.includes(id)) {
      throw new HttpError(410, "This device was removed. Turn notifications on again on it to add it back.");
    }
    const devices = readDevices(this.deps.db);
    const deviceId = typeof id === "string" ? id : (this.deps.newId ?? randomUUID)();
    const held = devices.find((d) => d.id === deviceId);
    const device: StoredAppDevice = {
      kind: "app",
      id: deviceId,
      name: name.trim(),
      opens: "card",
      since: held?.since ?? this.now().toISOString(),
    };
    writeDevices(this.deps.db, [...devices.filter((d) => d.id !== deviceId), device]);
    if (held?.kind !== "app") this.memory.delete(deviceId);
    if (!held || held.kind !== "app" || held.name !== device.name) {
      this.log(`${device.name} turned notifications on (the Mac app).`);
    }
    this.changed();
    return { id: deviceId };
  }

  /** DELETE /api/push/devices/:id: drops the device and its status. Says whether it held one. */
  remove(id: string): boolean {
    const devices = readDevices(this.deps.db);
    const kept = devices.filter((d) => d.id !== id);
    this.memory.delete(id);
    if (kept.length === devices.length) return false;
    writeDevices(this.deps.db, kept);
    this.log(`Removed the device ${devices.find((d) => d.id === id)?.name ?? id}.`);
    this.changed();
    return true;
  }

  /** Forgets the in-memory status of devices the shared set's `removed` dropped from the store. */
  forget(ids: readonly string[]): void {
    for (const id of ids) this.memory.delete(id);
    if (ids.length > 0) this.changed();
  }

  // ---------- Sending ----------

  /**
   * One push of the note to a device. Its answer: 201 sent; 404 or 410 the subscription is gone, so the device ends on
   * this backend (unless a newer endpoint replaced it meanwhile); 403 the push service refused the hive's key, never
   * tried again; a network error, the 10 s timeout, 429 or a 5xx may pass, so `retry` is set and, unless it's the last
   * try, nothing is recorded; anything else is the last failure at once.
   */
  async send(deviceId: string, note: PushNote, options: { lastTry?: boolean } = {}): Promise<PushSendResult> {
    const lastTry = options.lastTry ?? true;
    const device = this.device(deviceId);
    if (!device) return { ok: false, retry: false, message: "This hive holds no such device." };
    if (device.kind === "app") return { ok: false, retry: false, message: "The Mac app gets no Web Push." };
    if (device.ended) return { ok: false, retry: false, message: device.ended.message };
    const keys = this.storedKey();
    const serviceName = PUSH_SERVICE_NAMES[device.service];
    const body = encrypt(JSON.stringify(note), device.p256dh, device.auth);
    const timeoutMs = this.deps.timeoutMs ?? PUSH_SEND_TIMEOUT_MS;
    let response: Response;
    try {
      response = await (this.deps.fetch ?? fetch)(device.endpoint, {
        method: "POST",
        headers: {
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(TTL_S),
          Urgency: "high",
          Authorization: vapidAuth(device.endpoint, device.origin, keys, this.now().getTime()),
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const err = error as Error;
      const message = err.name === "TimeoutError" || err.name === "AbortError"
        ? `${serviceName} didn't answer within ${Math.round(timeoutMs / 1000)} s.`
        : `${serviceName} couldn't be reached: ${err.message}`;
      return this.failed(device, note, message, true, lastTry);
    }
    if (response.status === 201 || response.status === 200 || response.status === 202) {
      this.memory.set(device.id, { lastSentAt: this.now().toISOString(), lastFailure: null });
      this.log(`Notification sent to ${device.name}: ${note.title}`);
      this.changed();
      return { ok: true };
    }
    const why = await this.reason(response, serviceName);
    if (response.status === 404 || response.status === 410) {
      const devices = readDevices(this.deps.db);
      const now = devices.find((d) => d.id === device.id);
      // A new subscription PUT meanwhile isn't the one that's gone.
      if (now?.kind === "push" && now.endpoint === device.endpoint) {
        writeDevices(this.deps.db, devices.map((d) =>
          d.id === device.id && d.kind === "push" ? { ...d, ended: { at: this.now().toISOString(), message: why } } : d));
        this.log(`${device.name}'s notifications ended: ${why}`);
        this.changed();
      }
      return { ok: false, retry: false, message: why };
    }
    if (response.status === 403) return this.failed(device, note, `${why}. ${refusedHint(device.name)}`, false, true);
    const passing = response.status === 429 || response.status >= 500;
    return this.failed(device, note, why, passing, lastTry || !passing);
  }

  /** The service's status and its `reason`, in words. */
  private async reason(response: Response, serviceName: string): Promise<string> {
    let reason = "";
    try {
      const text = (await response.text()).trim();
      try {
        const parsed = JSON.parse(text) as { reason?: unknown };
        reason = typeof parsed.reason === "string" ? parsed.reason : text;
      } catch {
        reason = text;
      }
    } catch {
      // No body: the status says it.
    }
    reason = reason.split("\n")[0]!.slice(0, 200);
    return `${serviceName} answered ${response.status}${reason ? `: ${reason}` : ""}`;
  }

  /** The Mac app's page reported a note shown: its last send, and no failure. */
  recordShown(deviceId: string): void {
    this.memory.set(deviceId, { lastSentAt: this.now().toISOString(), lastFailure: null });
    this.changed();
  }

  /** The Mac app's page reported a note not shown: its last failure, in the app's words. */
  recordFailed(deviceId: string, message: string): void {
    const before = this.memory.get(deviceId);
    this.memory.set(deviceId, { lastSentAt: before?.lastSentAt ?? null, lastFailure: { at: this.now().toISOString(), message } });
    this.changed();
  }

  private failed(device: StoredDevice, note: PushNote, message: string, retry: boolean, record: boolean): PushSendResult {
    if (record) {
      const before = this.memory.get(device.id);
      this.memory.set(device.id, { lastSentAt: before?.lastSentAt ?? null, lastFailure: { at: this.now().toISOString(), message } });
      this.log(`Notification "${note.title}" to ${device.name} didn't go out: ${message}`);
      this.changed();
    } else {
      this.log(`Notification "${note.title}" to ${device.name} didn't go out, and is tried again: ${message}`);
    }
    return { ok: false, retry, message };
  }
}

export type { DeviceOpens };
