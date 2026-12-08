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
  // The Mac's switches as `notifications`, the iPhone's as `phone`: either may be left out.
  r.patch("/settings", route((req) => notifier.patchSettings(body(req))));
  r.post("/settings/test", route(() => notifier.test()));
  // The iPhone (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, API and data): a test that opens
  // Settings in the app, and the one subscription, which only a device's page may register. Its Origin has passed the
  // guard, so it's the hive's own https page; without one, the Host the guard checked stands in.
  r.post("/settings/phone/test", route(() => notifier.testPhone()));
  r.put("/phone/subscription", route((req, res) => {
    if (clientOf(res).kind === "mac") {
      throw new HttpError(403, "Only the hive's app on your iPhone turns its notifications on.");
    }
    return notifier.subscribePhone(body(req), req.headers.origin ?? `https://${req.headers.host ?? ""}`);
  }));
  // Plays a macOS sound on the Mac (docs/specs/2026-11-30-notification-sounds-and-texts.md, Playing a sound).
  r.post("/settings/sound", route((req) => notifier.playSound(body(req))));
  // The Origin header has passed the guard: it's the hive's own page, on one of this run's ports. A Mac tab counts as the
  // hive in front on the Mac and saves the origin its notification links use; a device's tab counts as the hive in front
  // on the iPhone only while it runs as the installed app. Under Stay quiet either one holds back both devices
  // (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md).
  r.post("/presence", route((req, res) => {
    const { tab, inFront, app } = body(req);
    if (!isTabId(tab)) throw new HttpError(400, "Send the tab id the page put on its event stream.");
    if (typeof inFront !== "boolean") throw new HttpError(400, "inFront must be true or false.");
    if (app !== undefined && typeof app !== "boolean") throw new HttpError(400, "app must be true or false.");
    notifier.reportPresence(tab, inFront, app === true, req.headers.origin, clientOf(res).kind);
    return { ok: true };
  }));
}
