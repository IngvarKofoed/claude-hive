// Where a running app's link goes: on the Mac the process's own address, on a device the hive's proxy at the card's
// device port, or the line that says why there is none (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md,
// Try it apps from a device).
import type { AppProcess, ForYouApp } from "@hive/shared";
import type { ClientKind } from "./device";

type AppAddress =
  | Pick<AppProcess, "url" | "devicePort" | "deviceReason">
  | Extract<ForYouApp, { url: string }>;

/**
 * The link to open: `href`, or `reason` when a device can't open it; both null when there is nothing to say. `host` is
 * the card's backend's machine, where its apps run: the page's own host when left out or null.
 */
export function appLink(
  app: AppAddress,
  client: ClientKind,
  host?: string | null,
): { href: string | null; reason: string | null } {
  if (!app.url) return { href: null, reason: null };
  if (client !== "device") return { href: app.url, reason: null };
  if (app.devicePort === null || app.devicePort === undefined) return { href: null, reason: app.deviceReason ?? null };
  let path = "";
  try {
    const url = new URL(app.url);
    path = `${url.pathname === "/" ? "" : url.pathname}${url.search}${url.hash}`;
    if (url.pathname === "/" && (url.search || url.hash)) path = `/${url.search}${url.hash}`;
  } catch {
    path = "";
  }
  // Another backend's apps are on that machine.
  return { href: `https://${host ?? window.location.hostname}:${app.devicePort}${path}`, reason: null };
}
