/**
 * The page's side of Web Push from every backend (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md,
 * On the page): this device's one subscription, registered with every backend in the page's list, the key sync that
 * brings every backend to one key, and the state Settings' This device reads.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  winningKey,
  type AppDeviceBody,
  type DeviceOpens,
  type PushDeviceBody,
  type PushKey,
  type SettingsResponse,
} from "@hive/shared";
import { BACKENDS, inConnectionOrder, type Backend } from "../api/backend";
import { HttpError, apiFor } from "../api/client";
import { onStreamOpen, reportPresence } from "../api/events";
import { useClient } from "./device";
import { isDesktopApp } from "./desktop";
import { useIdleDetector } from "./idle";
import { isInstalledApp } from "./installedApp";
import { useSharedNotifySettings, type BackendNotifySettings } from "./notifySettings";
import { PUSH_DEVICE_KEY, isTouchApp, isTouchDevice, thisDevice } from "./pushDevice";

export { PUSH_DEVICE_KEY, isTouchApp, isTouchDevice, thisDevice };

/** localStorage: `[{ origin, device }]`, DELETEs Settings → Hives's Remove couldn't get through, retried on every load. */
export const PENDING_REMOVALS_KEY = "hive.pushPendingRemovals";

/**
 * What stops this device, or that it's on:
 * - `mac`: the Mac's own localhost page, which can't take Web Push; notifications on this Mac come through Chrome at the
 *   Tailscale address.
 * - `in-safari`: a touch device in Safari, not the installed app.
 * - `unsupported`: no service worker or push manager, or a browser whose push service the hive doesn't take (Safari on
 *   the Mac, Firefox, Edge).
 * - `worker-failed`: the service worker didn't start (`workerMessage` says why).
 * - `denied`: the browser or iOS refused notifications.
 * - `ask`: Turn on notifications would work.
 * - `on`: permission granted, a subscription, a device id, and any backend that answered holds the device, not ended.
 * - `checking`: only while the first local read runs.
 */
export type PushState = "mac" | "in-safari" | "unsupported" | "worker-failed" | "denied" | "ask" | "on" | "checking";

/**
 * `app`: the installed app on a touch device (the iPhone's or iPad's). `chrome`: Chrome, in a tab or installed.
 * `desktop`: the Mac app, found by its bridge and not by the user agent, which says Chrome.
 */
export type PushBrowser = "chrome" | "app" | "desktop" | "other";

export interface Push {
  state: PushState;
  browser: PushBrowser;
  /** The worker's failure, for `worker-failed`. */
  workerMessage?: string;
  /** What Turn on notifications ran into, in words. */
  error: string | null;
  turningOn: boolean;
  /** Asks permission, subscribes with the shared key, and PUTs the device to every reachable backend. */
  turnOn: () => Promise<void>;
  /** Reads every backend's settings and this device's state again. */
  recheck: () => Promise<void>;
  /** This device's id, once a backend has given it one; null before. */
  deviceId: string | null;
}

// ---- This device -------------------------------------------------------------------------------------------------

const deviceListeners = new Set<() => void>();

function storeDevice(device: { id: string; name: string }) {
  try {
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify(device));
  } catch {
    // Storage refuses: the device registers again as a new one on the next load.
  }
  for (const listener of [...deviceListeners]) listener();
}

/**
 * Unsubscribes this device's push subscription and forgets its id and name: Your devices' Remove on this very device,
 * and PushStartup when its id is in the shared set's `removed`. Never throws.
 */
export async function forgetThisDevice(): Promise<void> {
  try {
    if (!isDesktopApp() && canPush()) {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js").catch(() => undefined);
      const sub = await reg?.pushManager.getSubscription();
      await sub?.unsubscribe();
    }
  } catch {
    // Nothing to end.
  }
  try {
    localStorage.removeItem(PUSH_DEVICE_KEY);
  } catch {
    // Nothing to forget.
  }
  for (const listener of [...deviceListeners]) listener();
}

function useDeviceId(): string | null {
  const [id, setId] = useState(() => thisDevice()?.id ?? null);
  useEffect(() => {
    const read = () => setId(thisDevice()?.id ?? null);
    deviceListeners.add(read);
    read();
    return () => {
      deviceListeners.delete(read);
    };
  }, []);
  return id;
}

// ---- The browser -------------------------------------------------------------------------------------------------

interface UaData {
  platform?: string;
  brands?: { brand: string }[];
}

function uaData(): UaData | undefined {
  return (navigator as Navigator & { userAgentData?: UaData }).userAgentData;
}

function detectBrowser(): PushBrowser {
  if (isDesktopApp()) return "desktop";
  if (isTouchApp()) return "app";
  const brands = uaData()?.brands;
  if (brands?.some((b) => b.brand === "Google Chrome")) return "chrome";
  const ua = navigator.userAgent;
  if (/Chrome\//.test(ua) && !/Edg\//.test(ua) && !/OPR\//.test(ua)) return "chrome";
  return "other";
}

function osName(): string {
  const platform = uaData()?.platform ?? "";
  const ua = navigator.userAgent;
  const text = `${platform} ${ua}`;
  if (/Android/i.test(text)) return "Android";
  if (/CrOS|Chrome OS|ChromeOS/i.test(text)) return "ChromeOS";
  if (/Windows|Win32/i.test(text)) return "Windows";
  if (/Macintosh|Mac OS|macOS|MacIntel/i.test(text)) return "Mac";
  if (/Linux/i.test(text)) return "Linux";
  return platform || "Computer";
}

function baseName(): string {
  if (isDesktopApp()) return "Mac app";
  if (isTouchApp()) return /iPad/i.test(navigator.userAgent) ? "iPad" : "iPhone";
  return `${osName()} · Chrome`;
}

/** The base name numbered against names already held: "iPhone", then "iPhone 2", "iPhone 3". */
function numbered(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

function canPush(): boolean {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof window !== "undefined" && "PushManager" in window;
}

function permission(): NotificationPermission {
  return typeof Notification === "undefined" ? "default" : Notification.permission;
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

/** Registers the worker and waits until it's active, which `pushManager.subscribe` needs. */
async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

// ---- Key sync and registration -----------------------------------------------------------------------------------

/** A backend and what the page knows of its settings. */
interface Entry {
  backend: Backend;
  settings: SettingsResponse | null;
}

/** Whether a backend can be asked: not known unreachable, and answered the first read. */
function usable(entry: BackendNotifySettings): boolean {
  return entry.reach !== "unreachable" && entry.settings !== null;
}

function keysOf(entries: Entry[]): Map<string, PushKey> {
  const keys = new Map<string, PushKey>();
  for (const e of entries) if (e.settings) keys.set(e.backend.base, e.settings.key);
  return keys;
}

/**
 * Brings every backend to the winning key: each one holding another, or the same without its `since`, gets the pair
 * from a backend holding the winner. Only with more than one backend. Answers the keys as they stand afterwards.
 */
async function syncKeys(entries: Entry[]): Promise<Map<string, PushKey>> {
  const keys = keysOf(entries);
  if (BACKENDS.length < 2 || entries.length < 2) return keys;
  const winner = winningKey([...keys.values()]);
  if (!winner) return keys;
  const holder = entries.find(
    (e) => e.settings && e.settings.key.publicKey === winner.publicKey && e.settings.key.since === winner.since,
  );
  if (!holder) return keys;
  let pair: Awaited<ReturnType<ReturnType<typeof apiFor>["pushKey"]>> | null = null;
  for (const entry of entries) {
    const held = keys.get(entry.backend.base);
    if (!held || entry === holder) continue;
    const behind = held.publicKey !== winner.publicKey || (held.since === null && winner.since !== null);
    if (!behind) continue;
    try {
      pair ??= await apiFor(holder.backend).pushKey();
      keys.set(entry.backend.base, await apiFor(entry.backend).putPushKey(pair));
    } catch {
      // That backend stays as it was; the next stream open or load tries again.
    }
  }
  return keys;
}

type RegisterResult = "done" | "removed" | "conflict" | "none";

/**
 * Subscribes with the shared key when the worker holds none (only with `subscribe`), and PUTs the subscription and the
 * device's name to every entry, the page's own first, which answers the id the page has none of.
 */
async function registerDevice(entries: Entry[], keys: Map<string, PushKey>, subscribe: boolean): Promise<RegisterResult> {
  const winner = winningKey([...keys.values()]);
  if (!winner) return "none";
  const reg = await registration();
  let device = thisDevice();
  if (device && entries.some((e) => e.settings?.shared.removed.includes(device!.id))) {
    await forgetThisDevice();
    if (!subscribe) return "removed";
    device = null;
  }
  const wanted = keyBytes(winner.publicKey);
  let sub = await reg.pushManager.getSubscription();
  let renew = false;
  if (sub) {
    // A browser that doesn't expose the key the subscription was made with keeps it, as before this card: making it
    // again on every load would churn the endpoint, and a backend that's down meanwhile would keep the dead one.
    const have = sub.options.applicationServerKey;
    if (have && !sameBytes(new Uint8Array(have), wanted)) {
      await sub.unsubscribe();
      sub = null;
      renew = true;
    }
  }
  if (!sub) {
    if (!subscribe && !renew) return "none";
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  }
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const opens: DeviceOpens = isTouchApp() ? "home" : "card";
  let name = device?.name ?? null;
  let result: RegisterResult = "none";
  let conflict = false;
  for (const entry of entries) {
    const body: PushDeviceBody = {
      ...(device ? { id: device.id } : {}),
      name: name ?? numbered(baseName(), heldNames(entries)),
      opens,
      key: winner.publicKey,
      endpoint: json.endpoint,
      keys: json.keys,
    };
    try {
      const answer = await apiFor(entry.backend).putPushDevice(body);
      result = "done";
      if (!device) {
        // The backend may hold this endpoint under a name already (a migrated iPhone): that name stays.
        name = answer.settings.devices.find((d) => d.id === answer.id)?.name ?? body.name;
        device = { id: answer.id, name };
        storeDevice(device);
      }
    } catch (err) {
      if (err instanceof HttpError && err.status === 410) {
        await forgetThisDevice();
        return "removed";
      }
      // Another key on that backend: the others still get the device, and the caller syncs the keys and runs again.
      if (err instanceof HttpError && err.status === 409) conflict = true;
      // Without an id yet, no other backend is asked: each would make an id of its own for the same device.
      if (!device) break;
    }
  }
  return conflict ? "conflict" : result;
}

/**
 * The Mac app's device: PUTs `{ id?, name, kind: "app" }` to every entry, the page's own first, with no key and no
 * subscription. The first answer gives the id, and no other backend is asked before there is one. Only Turn on
 * (`create`) makes a new device: PushStartup re-registers the one it holds, and stops once it's removed.
 */
async function registerDesktop(entries: Entry[], create: boolean): Promise<RegisterResult> {
  let device = thisDevice();
  if (device && entries.some((e) => e.settings?.shared.removed.includes(device!.id))) {
    await forgetThisDevice();
    if (!create) return "removed";
    device = null;
  }
  if (!device && !create) return "none";
  let name = device?.name ?? null;
  let result: RegisterResult = "none";
  for (const entry of entries) {
    const body: AppDeviceBody = {
      ...(device ? { id: device.id } : {}),
      name: name ?? numbered(baseName(), heldNames(entries)),
      kind: "app",
    };
    try {
      const answer = await apiFor(entry.backend).putPushDevice(body);
      result = "done";
      if (!device) {
        name = answer.settings.devices.find((d) => d.id === answer.id)?.name ?? body.name;
        device = { id: answer.id, name };
        storeDevice(device);
      }
    } catch (err) {
      if (err instanceof HttpError && err.status === 410) {
        await forgetThisDevice();
        return "removed";
      }
      if (!device) break;
    }
  }
  return result;
}

function heldNames(entries: Entry[]): Set<string> {
  const names = new Set<string>();
  const mine = thisDevice()?.id;
  for (const e of entries) for (const d of e.settings?.devices ?? []) if (d.id !== mine) names.add(d.name);
  return names;
}

/** The `{ origin, device }` removals waiting in storage. */
function pendingRemovals(): { origin: string; device: string }[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PENDING_REMOVALS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is { origin: string; device: string } =>
        !!p && typeof (p as { origin?: unknown }).origin === "string" && typeof (p as { device?: unknown }).device === "string",
    );
  } catch {
    return [];
  }
}

function savePending(list: { origin: string; device: string }[]) {
  try {
    if (list.length) localStorage.setItem(PENDING_REMOVALS_KEY, JSON.stringify(list));
    else localStorage.removeItem(PENDING_REMOVALS_KEY);
  } catch {
    // Storage refuses: nothing to retry.
  }
}

/** Sends each pending DELETE; a 2xx or a 404 drops the entry, anything else keeps it. */
async function sendPendingRemovals(): Promise<void> {
  for (const item of pendingRemovals()) {
    let host = item.origin;
    try {
      host = new URL(item.origin).hostname;
    } catch {
      // An origin that doesn't parse stays pending and fails below.
    }
    const backend: Backend = {
      label: host.split(".")[0] ?? null,
      name: host,
      origin: item.origin,
      base: `${item.origin}/api`,
      own: false,
    };
    let drop = false;
    try {
      await apiFor(backend).deleteDevice(item.device, { timeoutMs: 3000 });
      drop = true;
    } catch (err) {
      drop = err instanceof HttpError && err.status === 404;
    }
    if (drop) {
      savePending(pendingRemovals().filter((p) => !(p.origin === item.origin && p.device === item.device)));
    }
  }
}

// ---- Hooks -------------------------------------------------------------------------------------------------------

interface Local {
  stage: "in-safari" | "unsupported" | "denied" | "ready" | "worker-failed";
  message?: string;
  subscribed: boolean;
}

async function readLocal(): Promise<Local> {
  const browser = detectBrowser();
  // The Mac app has no worker and no permission of its own to read: macOS asks at the first notification.
  if (browser === "desktop") return { stage: "ready", subscribed: true };
  if (isTouchDevice() && !isInstalledApp() && browser !== "chrome") return { stage: "in-safari", subscribed: false };
  if (browser === "other" || !canPush()) return { stage: "unsupported", subscribed: false };
  let reg: ServiceWorkerRegistration;
  try {
    reg = await registration();
  } catch (err) {
    return { stage: "worker-failed", message: err instanceof Error ? err.message : String(err), subscribed: false };
  }
  if (permission() === "denied") return { stage: "denied", subscribed: false };
  const sub = await reg.pushManager.getSubscription().catch(() => null);
  return { stage: "ready", subscribed: sub !== null };
}

/**
 * The backends that can be asked, in the connection order with the page's own first: `perBackend` comes in the display
 * order (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md), and registration must start at the page's own.
 */
function toEntries(list: BackendNotifySettings[]): Entry[] {
  return inConnectionOrder(list.filter(usable)).map((e) => ({ backend: e.backend, settings: e.settings }));
}

export function usePush(): Push {
  const { kind } = useClient();
  const { perBackend } = useSharedNotifySettings();
  const deviceId = useDeviceId();
  const [local, setLocal] = useState<Local | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turningOn, setTurningOn] = useState(false);
  const perRef = useRef(perBackend);
  perRef.current = perBackend;
  const browser = detectBrowser();

  const read = useCallback(async () => {
    if (kind === "mac" && !isDesktopApp()) return;
    try {
      setLocal(await readLocal());
    } catch (err) {
      setLocal({ stage: "worker-failed", message: err instanceof Error ? err.message : String(err), subscribed: false });
    }
  }, [kind]);

  useEffect(() => {
    void read();
  }, [read]);

  const turnOn = useCallback(async () => {
    setTurningOn(true);
    setError(null);
    try {
      if (isDesktopApp()) {
        const entries = toEntries(perRef.current);
        if (entries.length === 0) throw new Error("No hive answered. Try again.");
        await registerDesktop(entries, true);
        await Promise.all(perRef.current.map((e) => e.reload()));
        const id = thisDevice()?.id;
        if (id) {
          // The backend sends the app's note only over a stream that reported under its id.
          await reportPresence();
          // The first notification is what makes macOS ask: a test that fails here says to answer it.
          const result = await apiFor(BACKENDS[0]!).testDevice(id).catch(() => ({ ok: false as const, message: "" }));
          if (!result.ok) setError("Answer macOS's prompt, then press Send a test notification.");
        }
        return;
      }
      const answer = await Notification.requestPermission();
      if (answer === "granted") {
        const entries = toEntries(perRef.current);
        if (entries.length === 0) throw new Error("No hive answered. Try again.");
        const keys = await syncKeys(entries);
        let result = await registerDevice(entries, keys, true);
        if (result === "conflict") {
          await Promise.all(perRef.current.map((e) => e.reload()));
          const again = toEntries(perRef.current);
          result = await registerDevice(again, await syncKeys(again), true);
        }
        await Promise.all(perRef.current.map((e) => e.reload()));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't turn the notifications on.");
    } finally {
      setTurningOn(false);
      await read();
    }
  }, [read]);

  const recheck = useCallback(async () => {
    await Promise.all(perRef.current.map((e) => e.reload()));
    await read();
  }, [read]);

  // Any backend that answered and holds the device counts, so the page's own being down doesn't read as off.
  const held =
    deviceId !== null &&
    perBackend.some((e) => e.settings?.devices.some((d) => d.id === deviceId && d.ended === null));
  let state: PushState;
  if (kind === "mac" && browser !== "desktop") state = "mac";
  else if (!local) state = "checking";
  else if (local.stage === "ready")
    state = browser === "desktop" ? (held ? "on" : "ask") : permission() === "granted" && local.subscribed && held ? "on" : "ask";
  else state = local.stage;

  return {
    state,
    browser,
    workerMessage: local?.stage === "worker-failed" ? local.message : undefined,
    error,
    turningOn,
    turnOn,
    recheck,
    deviceId,
  };
}

/**
 * Renders nothing. On every page: the key sync, then this device's registration with every reachable backend, the
 * pending removals, and the worker's `hive-open` message on any page with a device id.
 */
export function PushStartup(): null {
  const { kind } = useClient();
  const { perBackend } = useSharedNotifySettings();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const perRef = useRef(perBackend);
  perRef.current = perBackend;
  const deviceId = useDeviceId();
  useIdleDetector(useSharedNotifySettings().shared?.quiet.idleMinutes ?? 3);

  // What decides whether to run again: whether the backends have answered, their keys, and whether they hold this device.
  const id = thisDevice()?.id ?? null;
  const signature = JSON.stringify(
    perBackend.map((e) => [
      e.backend.base,
      e.reach === "unreachable",
      e.settings === null ? e.loaded !== false : true,
      e.settings?.key ?? null,
      id !== null && (e.settings?.shared.removed.includes(id) ?? false),
      e.settings?.devices.find((d) => d.id === id)?.ended ? "ended" : e.settings?.devices.some((d) => d.id === id) ? "held" : "none",
    ]),
  );

  const running = useRef(false);
  const again = useRef<Map<string, SettingsResponse> | null>(null);
  const run = useCallback(
    async (fresh: Map<string, SettingsResponse>) => {
      if (running.current) {
        again.current = new Map([...(again.current ?? []), ...fresh]);
        return;
      }
      running.current = true;
      try {
        for (let round = 0; round < 2; round++) {
          // The page's own first, whatever order the hives are drawn in.
          const list = inConnectionOrder(perRef.current.filter((e) => e.reach !== "unreachable"));
          // Wait for every reachable backend's first read.
          if (list.some((e) => e.settings === null && e.loaded === false && !fresh.has(e.backend.base))) return;
          const entries: Entry[] = list
            .map((e) => ({ backend: e.backend, settings: fresh.get(e.backend.base) ?? e.settings }))
            .filter((e) => e.settings !== null);
          if (entries.length === 0) return;
          if (isDesktopApp()) {
            // No key and no subscription: the app's device is registered again with every backend that answers, so one
            // added later holds it too.
            await registerDesktop(entries, false).catch(() => {});
            return;
          }
          const keys = await syncKeys(entries);
          if (kind === "mac" || !canPush() || permission() !== "granted") return;
          let result: RegisterResult;
          try {
            result = await registerDevice(entries, keys, false);
          } catch {
            return;
          }
          if (result !== "conflict") return;
          // The backend holds another key: read them all again and run the sync once more.
          fresh = new Map(
            (await Promise.all(entries.map(async (e) => [e.backend.base, await apiFor(e.backend).settings().catch(() => null)] as const)))
              .filter((x): x is readonly [string, SettingsResponse] => x[1] !== null),
          );
          await Promise.all(perRef.current.map((e) => e.reload()));
        }
      } finally {
        running.current = false;
        const next = again.current;
        again.current = null;
        if (next) void run(next);
      }
    },
    [kind],
  );

  useEffect(() => {
    void run(new Map());
    // `run` reads the latest settings through the ref; the signature says when they matter.
  }, [signature, run]);

  // A backend's stream opening: its settings are read again first, since it may have restarted or changed its key.
  useEffect(() => {
    const offs = BACKENDS.map((backend) =>
      onStreamOpen(() => {
        void (async () => {
          const fresh = new Map<string, SettingsResponse>();
          try {
            fresh.set(backend.base, await apiFor(backend).settings());
          } catch {
            // The slice's own reload will say.
          }
          await run(fresh);
        })();
      }, backend),
    );
    return () => {
      for (const off of offs) off();
    };
  }, [run]);

  useEffect(() => {
    if (kind === "mac") return;
    void sendPendingRemovals();
  }, [kind]);

  useEffect(() => {
    if (deviceId === null || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; path?: unknown } | null;
      if (data?.type === "hive-open" && typeof data.path === "string" && data.path.startsWith("/")) {
        void navigateRef.current(data.path);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [deviceId]);

  return null;
}
