// The page's own worker (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md, Registering it).
import { canPointElsewhere, type PageLocation } from "../api/backend";

/**
 * Registers /sw.js on every load at a Tailscale name, whatever the notification settings, so the worker keeps a copy of
 * the page and the app opens with its backend down. Nothing waits on it: a failure (a certificate the device doesn't
 * trust, a private window) is swallowed.
 */
export function registerPageWorker(
  page: Pick<PageLocation, "protocol" | "hostname"> = window.location,
  container: Pick<ServiceWorkerContainer, "register"> | undefined = navigator.serviceWorker,
): void {
  if (!container || !canPointElsewhere(page)) return;
  void Promise.resolve(container.register("/sw.js")).catch(() => {});
}
