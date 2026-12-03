// Sending to the iPhone (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Sending to the iPhone): one
// Web Push subscription, the one the installed app last PUT, kept in the `phonePush` setting with the hive's VAPID key
// pair. A send POSTs the encrypted note to Apple's push service and reads its answer: sent, gone (the subscription
// ends), refused, or a failure that may pass, which the notifier tries again. What happened last lives in memory, as
// the Mac's sender's does.
import { createHash } from "node:crypto";
import { PHONE_PUSH_ORIGIN, type PhoneStatus } from "@hive/shared";
import type { HiveDb } from "../db";
import { HttpError } from "../hive";
import { encrypt, makeVapidKeys, vapidAuth, type VapidKeys } from "./webPush";

const PHONE_PUSH = "phonePush";
/** How long Apple keeps a notification for an iPhone that's off: 12 hours, in seconds. */
const TTL_S = 43_200;
/** How long a send may take before it counts as a failure that may pass. */
export const PHONE_SEND_TIMEOUT_MS = 10_000;
/** The 403's words: Apple refused the hive's key, as after the key changed under a subscription made with the old one. */
export const REFUSED_HINT = "Open the hive from your iPhone's home screen to turn notifications on again.";

/** The subscription the hive holds: the endpoint and keys the app's push manager gave, and where it was PUT from. */
interface StoredSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** The page's origin, `https://<Tailscale name>:<port>`: the VAPID subject. */
  origin: string;
  /** When it was first PUT (ISO). */
  at: string;
}

interface Stored {
  vapid: VapidKeys | null;
  subscription: StoredSubscription | null;
  ended: { at: string; message: string } | null;
}

/** One notification for the iPhone, as the service worker shows it. */
export interface PhoneNote {
  title: string;
  /** The subtitle and message on two lines, or the message alone: a web notification has no subtitle of its own. */
  body: string;
  /** The page to open on tap, without the origin. */
  path: string;
  /** A newer notification with the same tag replaces the older one: the Mac's group. */
  tag: string;
}

/** The note from the filled texts: the title as it is, and the subtitle above the message when there is one. */
export function phoneNote(filled: { title: string; subtitle: string; message: string }, path: string, tag: string): PhoneNote {
  return { title: filled.title, body: filled.subtitle ? `${filled.subtitle}\n${filled.message}` : filled.message, path, tag };
}

/** How a send went. `retry`: it failed in a way that may pass (the network, a timeout, 429, a 5xx). */
export type PhoneSendResult = { ok: true } | { ok: false; retry: boolean; message: string };

export interface PhonePushDeps {
  db: HiveDb;
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (message: string) => void;
  timeoutMs?: number;
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** The bytes of a base64url key, or null when it isn't one. */
function keyBytes(value: unknown): Buffer | null {
  if (typeof value !== "string" || !BASE64URL.test(value)) return null;
  return Buffer.from(value.replace(/=+$/, ""), "base64url");
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** SHA-256 of the endpoint, base64url without padding: the page hashes its own the same way. */
export const endpointHash = (endpoint: string): string => createHash("sha256").update(endpoint, "utf8").digest("base64url");

export class PhonePush {
  private lastSentAt: string | null = null;
  private lastFailure: { at: string; message: string } | null = null;
  private listeners = new Set<() => void>();

  constructor(private deps: PhonePushDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private log(message: string): void {
    (this.deps.log ?? console.log)(message);
  }

  private read(): Stored {
    const stored = this.deps.db.getSetting<Partial<Stored>>(PHONE_PUSH);
    const vapid = isObject(stored?.vapid) && typeof stored.vapid.publicKey === "string" && isObject(stored.vapid.privateJwk)
      ? (stored.vapid as VapidKeys)
      : null;
    return { vapid, subscription: stored?.subscription ?? null, ended: stored?.ended ?? null };
  }

  private write(stored: Stored): void {
    this.deps.db.setSetting(PHONE_PUSH, stored);
  }

  /** The key pair, made the first time it's needed and kept: a new one would orphan the iPhone's subscription. */
  private keys(): VapidKeys {
    const stored = this.read();
    if (stored.vapid) return stored.vapid;
    const vapid = makeVapidKeys();
    this.write({ ...stored, vapid });
    this.log("Made the hive's key for iPhone notifications.");
    return vapid;
  }

  /** Called on every change of the status: Settings and the ☰ mark follow it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /** The hive's public VAPID key, the raw point in base64url: the page subscribes with it. */
  publicKey(): string {
    return this.keys().publicKey;
  }

  hasSubscription(): boolean {
    return this.read().subscription !== null;
  }

  status(): PhoneStatus {
    const { subscription, ended } = this.read();
    return {
      since: subscription?.at ?? null,
      endpointHash: subscription ? endpointHash(subscription.endpoint) : null,
      lastSentAt: this.lastSentAt,
      lastFailure: this.lastFailure,
      ended,
    };
  }

  /**
   * PUT /api/phone/subscription: the subscription replaces the one the hive holds, and `ended` is cleared. The endpoint
   * must be on Apple's push host, and the keys base64url of the right length; anything else is a 400. The same endpoint
   * again keeps when it was turned on, and the last failure; a new one clears it.
   */
  subscribe(body: unknown, origin: string): void {
    if (!isObject(body)) throw new HttpError(400, "Send { endpoint, keys: { p256dh, auth } } from the push manager.");
    const { endpoint, keys } = body;
    if (typeof endpoint !== "string" || !endpoint.startsWith(`${PHONE_PUSH_ORIGIN}/`) || endpoint.length > 2000) {
      throw new HttpError(400, `The endpoint must be on Apple's push service, ${PHONE_PUSH_ORIGIN}/….`);
    }
    try {
      if (new URL(endpoint).origin !== PHONE_PUSH_ORIGIN) throw new Error();
    } catch {
      throw new HttpError(400, `The endpoint must be on Apple's push service, ${PHONE_PUSH_ORIGIN}/….`);
    }
    if (!isObject(keys)) throw new HttpError(400, "Send keys: { p256dh, auth }.");
    const p256dh = keyBytes(keys.p256dh);
    if (!p256dh || p256dh.length !== 65 || p256dh[0] !== 0x04) {
      throw new HttpError(400, "keys.p256dh must be a P-256 public key: 65 bytes, base64url.");
    }
    const auth = keyBytes(keys.auth);
    if (!auth || auth.length !== 16) throw new HttpError(400, "keys.auth must be 16 bytes, base64url.");
    if (!/^https:\/\/[^/]+$/.test(origin)) throw new HttpError(400, "A subscription comes from the hive's own https page.");

    const stored = this.read();
    const same = stored.subscription?.endpoint === endpoint;
    const subscription: StoredSubscription = {
      endpoint,
      p256dh: p256dh.toString("base64url"),
      auth: auth.toString("base64url"),
      origin,
      at: same && stored.subscription ? stored.subscription.at : this.now().toISOString(),
    };
    this.write({ vapid: stored.vapid ?? this.keys(), subscription, ended: null });
    if (!same) {
      this.lastFailure = null;
      this.log("An iPhone turned notifications on.");
    }
    this.changed();
  }

  /**
   * One push of the note. Its answer: 201 sent; 404 or 410 the subscription is gone, so it's cleared and `ended` says
   * when; 403 Apple refused the hive's key, never tried again; a network error, the timeout, 429 or a 5xx may pass, so
   * `retry` is set and, unless it's the last try, nothing is recorded; anything else is the last failure at once.
   */
  async send(note: PhoneNote, options: { lastTry?: boolean } = {}): Promise<PhoneSendResult> {
    const lastTry = options.lastTry ?? true;
    const { subscription } = this.read();
    if (!subscription) return { ok: false, retry: false, message: "No iPhone has turned notifications on yet." };
    const keys = this.keys();
    const body = encrypt(JSON.stringify(note), subscription.p256dh, subscription.auth);
    const timeoutMs = this.deps.timeoutMs ?? PHONE_SEND_TIMEOUT_MS;
    let response: Response;
    try {
      response = await (this.deps.fetch ?? fetch)(subscription.endpoint, {
        method: "POST",
        headers: {
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(TTL_S),
          Urgency: "high",
          Authorization: vapidAuth(subscription.endpoint, subscription.origin, keys, this.now().getTime()),
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const err = error as Error;
      const message = err.name === "TimeoutError" || err.name === "AbortError"
        ? `Apple's push service didn't answer within ${Math.round(timeoutMs / 1000)} s.`
        : `Apple's push service couldn't be reached: ${err.message}`;
      return this.failed(note, message, true, lastTry);
    }
    if (response.status === 201 || response.status === 200 || response.status === 202) {
      this.lastSentAt = this.now().toISOString();
      this.lastFailure = null;
      this.log(`iPhone notification sent: ${note.title}`);
      this.changed();
      return { ok: true };
    }
    const why = await this.reason(response);
    if (response.status === 404 || response.status === 410) {
      const stored = this.read();
      // A new subscription PUT meanwhile isn't the one that's gone.
      if (stored.subscription?.endpoint === subscription.endpoint) {
        this.write({ ...stored, subscription: null, ended: { at: this.now().toISOString(), message: why } });
        this.log(`iPhone notifications ended: ${why}`);
        this.changed();
      }
      return { ok: false, retry: false, message: why };
    }
    if (response.status === 403) return this.failed(note, `${why}. ${REFUSED_HINT}`, false, true);
    const passing = response.status === 429 || response.status >= 500;
    return this.failed(note, why, passing, lastTry || !passing);
  }

  /** Apple's status and its `reason`, in words. */
  private async reason(response: Response): Promise<string> {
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
    return `Apple's push service answered ${response.status}${reason ? `: ${reason}` : ""}`;
  }

  private failed(note: PhoneNote, message: string, retry: boolean, record: boolean): PhoneSendResult {
    if (record) {
      this.lastFailure = { at: this.now().toISOString(), message };
      this.log(`iPhone notification "${note.title}" didn't go out: ${message}`);
      this.changed();
    } else {
      this.log(`iPhone notification "${note.title}" didn't go out, and is tried again: ${message}`);
    }
    return { ok: false, retry, message };
  }
}
