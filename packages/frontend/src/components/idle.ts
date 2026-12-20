/**
 * Chrome's idle detection for Stay quiet (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Stay quiet
 * and presence): while the `idle-detection` permission is granted, an `IdleDetector` with the shared minutes as its
 * threshold says whether you're using the computer and it isn't locked.
 */
import { useCallback, useEffect, useState } from "react";
import type { HiveDesktopBridge } from "@hive/shared";

// Read from the window, not from `./desktop`: that module reaches the page's state and the event stream, which
// import this one.
const desktopBridge = (): HiveDesktopBridge | null =>
  typeof window !== "undefined" && window.hiveDesktop ? window.hiveDesktop : null;

/**
 * The `idle-detection` permission, or `unsupported` for a browser without `IdleDetector`. `app` is the Mac app, which
 * reads idle time and screen lock from macOS itself and asks nothing.
 */
export type IdlePermission = "granted" | "denied" | "prompt" | "unsupported" | "app";

export interface Idle {
  /** The browser has `IdleDetector`. */
  supported: boolean;
  permission: IdlePermission;
  /** Stay quiet's Allow: `IdleDetector.requestPermission()`, then the detector starts when granted. */
  allow: () => Promise<void>;
}

/** The detector's shape, which TypeScript's DOM library doesn't have yet. */
interface Detector extends EventTarget {
  userState: "active" | "idle" | null;
  screenState: "locked" | "unlocked" | null;
  start(options: { threshold: number; signal?: AbortSignal }): Promise<void>;
}
interface DetectorClass {
  new (): Detector;
  requestPermission(): Promise<"granted" | "denied">;
}

/** The shortest threshold the browser takes. */
export const IDLE_MIN_MS = 60_000;

const detectorClass = (): DetectorClass | null =>
  typeof window !== "undefined" && "IdleDetector" in window
    ? ((window as unknown as { IdleDetector: DetectorClass }).IdleDetector)
    : null;

let detector: Detector | null = null;
let controller: AbortController | null = null;
let thresholdMs = 0;
const listeners = new Set<() => void>();

function changed() {
  for (const listener of [...listeners]) listener();
}

/** The Mac app's last `active` from macOS, null before its first report; and the one subscription to it. */
let appActive: boolean | null = null;
let appOff: (() => void) | null = null;
let appMinutes = 0;

/** Called each time the detector starts, stops or reads a new state, so the page can report presence at once. */
export function onIdleChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The threshold the field's minutes give: never under the browser's minimum. */
export function idleThreshold(minutes: number): number {
  return Math.max(IDLE_MIN_MS, minutes * 60_000);
}

/** Starts the detector with the minutes' threshold, or restarts it when the threshold changed. Never throws. */
export async function startIdle(minutes: number): Promise<void> {
  const bridge = desktopBridge();
  if (bridge) {
    // The app's main process watches macOS; the minutes go to it, and its reports are the page's idle state. Listening
    // comes first, since the main process answers the minutes with where you stand.
    appOff ??= bridge.onActivity((active) => {
      appActive = active;
      changed();
    });
    if (appMinutes !== minutes) {
      appMinutes = minutes;
      bridge.setIdleMinutes(minutes);
    }
    return;
  }
  const Class = detectorClass();
  if (!Class) return;
  const wanted = idleThreshold(minutes);
  if (detector && thresholdMs === wanted) return;
  stopIdle();
  const mine = new Class();
  const abort = new AbortController();
  detector = mine;
  controller = abort;
  thresholdMs = wanted;
  mine.addEventListener("change", () => {
    if (detector === mine) changed();
  });
  try {
    await mine.start({ threshold: wanted, signal: abort.signal });
  } catch {
    // Refused or aborted: the page then never counts as in front (unless it's the installed app).
    if (detector === mine) {
      detector = null;
      controller = null;
      thresholdMs = 0;
      changed();
    }
    return;
  }
  if (detector === mine) changed();
}

/** Stops the detector. */
export function stopIdle(): void {
  if (appOff) {
    appOff();
    appOff = null;
    appActive = null;
    appMinutes = 0;
    changed();
    return;
  }
  const had = detector !== null;
  controller?.abort();
  detector = null;
  controller = null;
  thresholdMs = 0;
  if (had) changed();
}

/** The detector is running and reads the user active and the screen unlocked. False without one. */
export function idleActive(): boolean {
  // In the app, before macOS's first report the page counts as away: a notification held back wrongly is lost for good.
  if (desktopBridge()) return appActive === true;
  return detector !== null && detector.userState === "active" && detector.screenState === "unlocked";
}

async function readPermission(): Promise<{ state: IdlePermission; status: PermissionStatus | null }> {
  if (desktopBridge()) return { state: "app", status: null };
  if (!detectorClass()) return { state: "unsupported", status: null };
  try {
    const status = await navigator.permissions.query({ name: "idle-detection" as PermissionName });
    return { state: status.state as IdlePermission, status };
  } catch {
    return { state: "prompt", status: null };
  }
}

/** The `idle-detection` permission, kept current. */
function usePermission(): [IdlePermission, (state: IdlePermission) => void] {
  const [permission, setPermission] = useState<IdlePermission>(
    desktopBridge() ? "app" : detectorClass() ? "prompt" : "unsupported",
  );
  useEffect(() => {
    let live = true;
    let status: PermissionStatus | null = null;
    const onChange = () => status && live && setPermission(status.state as IdlePermission);
    void readPermission().then((read) => {
      if (!live) return;
      status = read.status;
      setPermission(read.state);
      status?.addEventListener("change", onChange);
    });
    return () => {
      live = false;
      status?.removeEventListener("change", onChange);
    };
  }, []);
  return [permission, setPermission];
}

/** The shared minutes as PushStartup last gave them, which Allow starts the detector with. */
let sharedMinutes = 3;

/** The detector follows the shared minutes while the permission is granted; stops otherwise. */
function useDetector(permission: IdlePermission, minutes: number) {
  sharedMinutes = minutes;
  useEffect(() => {
    if (permission === "granted" || permission === "app") void startIdle(minutes);
    else stopIdle();
  }, [permission, minutes]);
}

/**
 * Runs the detector on every page, from PushStartup, which gives it the shared Stay quiet minutes: started when the
 * permission is granted, restarted when the minutes change. (Its own module takes no part in the settings, so the
 * presence code in `api/events.ts` can import it.)
 */
export function useIdleDetector(minutes: number): void {
  const [permission] = usePermission();
  useDetector(permission, minutes);
}

export function useIdle(): Idle {
  const [permission, setPermission] = usePermission();
  const allow = useCallback(async () => {
    const Class = detectorClass();
    if (!Class) return;
    try {
      const answer = await Class.requestPermission();
      setPermission(answer === "granted" ? "granted" : "denied");
      if (answer === "granted") await startIdle(sharedMinutes);
    } catch {
      setPermission("denied");
    }
  }, [setPermission]);
  return { supported: permission !== "unsupported", permission, allow };
}
