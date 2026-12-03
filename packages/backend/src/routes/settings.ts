// Settings and presence (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Settings, stored and served;
// Presence). The event stream's `?tab=` lives with /events in api.ts.
import type { Router } from "express";
import type { Notifier } from "../notifications";
import { HttpError } from "../hive";
import { clientOf } from "../security";
import { body, route } from "./route";

/** A tab id the page picked with crypto.randomUUID(); anything else that's short and plain is accepted too. */
export const isTabId = (tab: unknown): tab is string => typeof tab === "string" && tab.length > 0 && tab.length <= 100;

export function settingsRoutes(r: Router, notifier: Notifier): void {
  r.get("/settings", route(() => notifier.settings()));
  r.patch("/settings", route((req) => notifier.patchSettings(body(req).notifications)));
  r.post("/settings/test", route(() => notifier.test()));
  // Plays a macOS sound on the Mac (docs/specs/2026-11-30-notification-sounds-and-texts.md, Playing a sound).
  r.post("/settings/sound", route((req) => notifier.playSound(body(req))));
  // The Origin header has passed the guard: it's the hive's own page, on one of this run's ports. Only the Mac's page
  // counts for Stay quiet and for notification links: a device's report is answered and changes nothing
  // (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md).
  r.post("/presence", route((req, res) => {
    const { tab, inFront } = body(req);
    if (!isTabId(tab)) throw new HttpError(400, "Send the tab id the page put on its event stream.");
    if (typeof inFront !== "boolean") throw new HttpError(400, "inFront must be true or false.");
    if (clientOf(res).kind === "mac") notifier.reportPresence(tab, inFront, req.headers.origin);
    return { ok: true };
  }));
}
