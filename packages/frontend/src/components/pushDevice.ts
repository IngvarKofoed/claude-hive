/**
 * This device's identity and kind, in a module with no imports of the page's state, so `api/events.ts` can read it
 * without a cycle through the settings. `components/push.ts` re-exports `thisDevice`.
 */
import { isInstalledApp } from "./installedApp";
import { TOUCH_QUERY } from "./phone";

/** localStorage: this device's `{ id, name }`, once a backend has given it an id. */
export const PUSH_DEVICE_KEY = "hive.pushDevice";

/** This device's id and name from `hive.pushDevice`, or null before it has one. */
export function thisDevice(): { id: string; name: string } | null {
  try {
    const raw = localStorage.getItem(PUSH_DEVICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: unknown; name?: unknown } | null;
    if (parsed && typeof parsed.id === "string" && parsed.id && typeof parsed.name === "string") {
      return { id: parsed.id, name: parsed.name };
    }
  } catch {
    // Unreadable: the device has no id yet.
  }
  return null;
}

/** A touch device: a phone or a tablet. */
export function isTouchDevice(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(TOUCH_QUERY).matches;
}

/** The installed app on a touch device: the iPhone's or iPad's home-screen app. */
export function isTouchApp(): boolean {
  return isInstalledApp() && isTouchDevice();
}
