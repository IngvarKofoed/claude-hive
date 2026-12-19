/**
 * The page's side of the iPhone's notifications (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md,
 * Turning notifications on, on the iPhone): the one state Settings' Your iPhone panel reads, the Turn on notifications
 * tap, and what the installed app does each time it starts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { PhoneSettings, PhoneSubscriptionBody } from "@hive/shared";
import { BACKEND } from "../api/backend";
import { api } from "../api/client";
import { useClient } from "./device";
import { isInstalledApp } from "./installedApp";
import { useNotifySettings } from "./notifySettings";

/** `elsewhere`: the page points at another backend, and the app's one subscription belongs to the backend that serves it. */
export type PhonePushState = "mac" | "elsewhere" | "in-safari" | "unsupported" | "worker-failed" | "denied" | "ask" | "on";

/** SHA-256 of an endpoint's UTF-8 bytes, base64url without padding: what the hive's `PhoneStatus.endpointHash` is. */
export async function hashEndpoint(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return toBase64Url(new Uint8Array(digest));
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The hive's public key, base64url, as the bytes `subscribe` wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Whether this browser can take web push at all: a service worker and a push manager. */
function canPush(): boolean {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof window !== "undefined" && "PushManager" in window;
}

function permission(): NotificationPermission {
  return typeof Notification === "undefined" ? "default" : Notification.permission;
}

/** Registers the worker and waits until it's active, which `pushManager.subscribe` needs. */
async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

function body(sub: PushSubscription): PhoneSubscriptionBody {
  return sub.toJSON() as PhoneSubscriptionBody;
}

/**
 * A subscription made with the hive's key. One made with another key (a new or restored hive.db) can't take the
 * hive's pushes and makes `subscribe` throw, so it's ended and made again.
 */
async function subscribeWithHiveKey(reg: ServiceWorkerRegistration, publicKey: string): Promise<PushSubscription> {
  const wanted = keyBytes(publicKey);
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    const have = existing.options.applicationServerKey;
    if (!have || sameBytes(new Uint8Array(have), wanted)) return existing;
    await existing.unsubscribe();
  }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
}

/**
 * What the installed app does each time it starts with permission granted. A subscription with another key is made
 * again and PUT. Otherwise it PUTs only while the hive holds no subscription or holds this one; a device that isn't the
 * hive's doesn't take over by itself. With no subscription at all, it subscribes only while the hive holds none.
 */
export async function syncSubscription(phone: PhoneSettings): Promise<void> {
  const reg = await registration();
  const wanted = keyBytes(phone.publicKey);
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    const have = existing.options.applicationServerKey;
    if (have && !sameBytes(new Uint8Array(have), wanted)) {
      await existing.unsubscribe();
      const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
      await api.putPhoneSubscription(body(fresh));
      return;
    }
    const held = phone.status.endpointHash;
    if (held === null || held === (await hashEndpoint(existing.endpoint))) await api.putPhoneSubscription(body(existing));
    return;
  }
  if (phone.status.endpointHash === null) {
    const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
    await api.putPhoneSubscription(body(fresh));
  }
}

type Local =
  | { stage: "in-safari" | "unsupported" | "denied" | "ready"; hash: string | null }
  | { stage: "worker-failed"; message: string };

async function readLocal(): Promise<Local> {
  if (!isInstalledApp()) return { stage: "in-safari", hash: null };
  if (!canPush()) return { stage: "unsupported", hash: null };
  let reg: ServiceWorkerRegistration;
  try {
    reg = await registration();
  } catch (err) {
    return { stage: "worker-failed", message: err instanceof Error ? err.message : String(err) };
  }
  if (permission() === "denied") return { stage: "denied", hash: null };
  const sub = await reg.pushManager.getSubscription().catch(() => null);
  return { stage: "ready", hash: sub ? await hashEndpoint(sub.endpoint) : null };
}

export interface PhonePush {
  /** `checking` only while the first local read runs. */
  state: PhonePushState | "checking";
  /** The worker's failure, for `worker-failed`. */
  workerMessage?: string;
  /** What Turn on notifications ran into, in words. */
  error: string | null;
  turningOn: boolean;
  turnOn: () => Promise<void>;
  /** Read the settings and this device's state again. */
  recheck: () => Promise<void>;
}

export function usePhonePush(): PhonePush {
  const { kind } = useClient();
  const { settings, reload, set } = useNotifySettings();
  const [local, setLocal] = useState<Local | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turningOn, setTurningOn] = useState(false);
  const held = settings?.phone.status.endpointHash ?? null;
  const publicKey = settings?.phone.publicKey ?? null;

  const read = useCallback(async () => {
    if (kind === "mac" || BACKEND.kind === "other") return;
    try {
      setLocal(await readLocal());
    } catch (err) {
      setLocal({ stage: "worker-failed", message: err instanceof Error ? err.message : String(err) });
    }
  }, [kind]);

  // Again whenever the hive's subscription changes, since the startup's PUT or another device's moves it.
  useEffect(() => {
    void read();
  }, [read, held, publicKey]);

  const turnOn = useCallback(async () => {
    if (!publicKey) return;
    setTurningOn(true);
    setError(null);
    try {
      const answer = await Notification.requestPermission();
      if (answer === "granted") {
        const reg = await registration();
        const sub = await subscribeWithHiveKey(reg, publicKey);
        set(await api.putPhoneSubscription(body(sub)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't turn the notifications on.");
    } finally {
      setTurningOn(false);
      await read();
    }
  }, [publicKey, set, read]);

  const recheck = useCallback(async () => {
    await reload();
    await read();
  }, [reload, read]);

  let state: PhonePush["state"];
  if (kind === "mac") state = "mac";
  else if (BACKEND.kind === "other") state = "elsewhere";
  else if (!local) state = "checking";
  else if (local.stage === "ready")
    state = permission() === "granted" && local.hash !== null && local.hash === held ? "on" : "ask";
  else state = local.stage;

  return {
    state,
    workerMessage: local?.stage === "worker-failed" ? local.message : undefined,
    error,
    turningOn,
    turnOn,
    recheck,
  };
}

/**
 * Renders nothing. In the installed app: keeps the subscription right each time the app starts with permission
 * granted, and opens the path a clicked notification's worker posts (`hive-open`) with the router.
 */
export function PhonePushStartup() {
  const { kind } = useClient();
  const { settings } = useNotifySettings();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const syncedKey = useRef<string | null>(null);
  const phone = settings?.phone ?? null;
  const publicKey = phone?.publicKey ?? null;
  const installed = kind === "device" && isInstalledApp();
  // The subscription belongs to the backend that serves the app, so a page pointing elsewhere never syncs it.
  const syncs = installed && BACKEND.kind === "own";

  // Once for each key the hive reports: a PUT's own settings.updated must not start another.
  useEffect(() => {
    if (!syncs || !phone || !publicKey || syncedKey.current === publicKey) return;
    if (!canPush() || permission() !== "granted") return;
    syncedKey.current = publicKey;
    void syncSubscription(phone).catch(() => {
      // The panel's Check again and Turn on notifications show what's wrong; the startup stays quiet.
    });
  }, [syncs, phone, publicKey]);

  useEffect(() => {
    if (!installed || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; path?: unknown } | null;
      if (data?.type === "hive-open" && typeof data.path === "string" && data.path.startsWith("/")) {
        void navigateRef.current(data.path);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [installed]);

  return null;
}
