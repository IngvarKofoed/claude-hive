// Where a running app's link goes: on the Mac the process's own address, on a device the hive's proxy at the card's
// device port, or the line that says why there is none (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md,
// Try it apps from a device).
import type { AppProcess, ForYouApp } from "@hive/shared";
import { BACKEND } from "../api/backend";
import type { ClientKind } from "./device";

type AppAddress =
  | Pick<AppProcess, "url" | "devicePort" | "deviceReason">
  | Extract<ForYouApp, { url: string }>;

/** The link to open: `href`, or `reason` when a device can't open it; both null when there is nothing to say. */
export function appLink(app: AppAddress, client: ClientKind): { href: string | null; reason: string | null } {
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
  // While the page points at another backend, its apps are on that machine.
  const host = BACKEND.kind === "other" ? BACKEND.name : window.location.hostname;
  return { href: `https://${host}:${app.devicePort}${path}`, reason: null };
}
