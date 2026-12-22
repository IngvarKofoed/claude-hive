// Settings, the shared key, the devices and presence (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md).
// The event stream's `?tab=` lives with /events in api.ts.
import type { Router } from "express";
import type { Notifier } from "../notifications";
import { HttpError } from "../hive";
import { DEVICE_ID_LIMIT } from "../notifications/settings";
import { body, route } from "./route";

/** The longest note id /shown takes. */
const NOTE_ID_LIMIT = 200;
/** The longest message /shown takes. */
const MESSAGE_LIMIT = 500;

/** A tab id the page picked with crypto.randomUUID(); anything else that's short and plain is accepted too. */
export const isTabId = (tab: unknown): tab is string => typeof tab === "string" && tab.length > 0 && tab.length <= 100;

export function settingsRoutes(r: Router, notifier: Notifier): void {
  r.get("/settings", route(() => notifier.settings()));
  // The whole shared set: kept only when it's newer than the held one, answered either way.
  r.put("/settings", route((req) => notifier.putSettings(body(req))));
  // The key pair every backend shares, which the page carries between them. Its private part goes to any page that
  // passes the guard, which already has the machine's full access (ARCHITECTURE.md, Risk 7).
  r.get("/push/key", route(() => notifier.key()));
  r.put("/push/key", route((req) => notifier.putKey(body(req))));
  // A device registers its subscription. Its Origin has passed the guard, so it's a hive's own page; without one, the
  // Host the guard checked stands in. The Mac's localhost page is plain http, which the device check refuses. The Mac
  // app registers here too, with { id?, name, kind: "app" }: no subscription, so neither check applies.
  r.put("/push/devices", route((req) =>
    notifier.registerDevice(body(req), req.headers.origin ?? `https://${req.headers.host ?? ""}`)));
  r.delete("/push/devices/:id", route((req) => notifier.removeDevice(String(req.params.id))));
  // The device's Projects filter, for its badge's count (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md).
  r.put("/push/devices/:id/hidden", route((req) => notifier.setHidden(String(req.params.id), body(req))));
  r.post("/push/devices/:id/test", route((req) => notifier.testDevice(String(req.params.id))));
  // The Mac app's page says what became of a note (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md).
  r.post("/push/devices/:id/shown", route((req) => {
    const { note, ok, message } = body(req);
    if (typeof note !== "string" || note.length === 0 || note.length > NOTE_ID_LIMIT) {
      throw new HttpError(400, `note must be the note's id, 1 to ${NOTE_ID_LIMIT} characters.`);
    }
    if (typeof ok !== "boolean") throw new HttpError(400, "ok must be true or false.");
    if (message !== undefined && (typeof message !== "string" || message.length > MESSAGE_LIMIT)) {
      throw new HttpError(400, `message must be text of at most ${MESSAGE_LIMIT} characters.`);
    }
    return notifier.shown(String(req.params.id), { note, ok, ...(message !== undefined ? { message } : {}) });
  }));
  // The page says whether it's in front, and which device it is once it has an id.
  r.post("/presence", route((req) => {
    const { tab, inFront, device } = body(req);
    if (!isTabId(tab)) throw new HttpError(400, "Send the tab id the page put on its event stream.");
    if (typeof inFront !== "boolean") throw new HttpError(400, "inFront must be true or false.");
    if (device !== undefined && (typeof device !== "string" || device.length === 0 || device.length > DEVICE_ID_LIMIT)) {
      throw new HttpError(400, `device must be the page's device id, 1 to ${DEVICE_ID_LIMIT} characters.`);
    }
    notifier.reportPresence(tab, inFront, device ?? null);
    return { ok: true };
  }));
}
