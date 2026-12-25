// The shared set, the key and the devices as stored, and the upgrade from the rows before them
// (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, The shared settings; Devices).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { allOnSwitches, DEFAULT_NOTIFY_TEXTS, defaultSharedSettings, deviceSwitches, type SharedNotifySettings } from "@hive/shared";
import { HiveDb } from "../db";
import {
  checkShared, keepShared, NOTIFY_SETTINGS, PUSH_DEVICES, readDevices, readKey, readShared, upgradeNotifications, writeDevices,
  type StoredDevice,
} from "./settings";

const VAPID = { publicKey: "BPUB", privateJwk: { kty: "EC", crv: "P-256", x: "x", y: "y", d: "d" } };
const SUBSCRIPTION = {
  endpoint: "https://web.push.apple.com/abc", p256dh: "P256", auth: "AUTH", origin: "https://mac.tail.ts.net:4317",
  at: "2026-12-05T10:00:00.000Z",
};
const NOW = new Date("2026-12-19T12:00:00.000Z");

/** Every row and the project columns, as they are now. */
function snapshot(db: HiveDb): unknown {
  const raw = (db as unknown as { db: { prepare(sql: string): { all(): unknown[] } } }).db;
  return {
    settings: raw.prepare("SELECT key, value FROM settings WHERE key IN ('phonePush','notifications','phoneNotifications','stayQuiet','pageOrigin') ORDER BY key").all(),
    projects: raw.prepare("SELECT id, notify, notify_phone FROM projects ORDER BY id").all(),
  };
}

function seedOld(db: HiveDb): void {
  db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue" });
  db.insertProject({ id: "q", name: "mill", path: "/mill", trustWarning: false, color: "green" });
  const raw = (db as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } }).db;
  raw.prepare("UPDATE projects SET notify_phone = 0, notify = 0 WHERE id = 'q'").run();
  db.setSetting("phonePush", { vapid: VAPID, subscription: SUBSCRIPTION, ended: null });
  db.setSetting("notifications", {
    enabled: false, kinds: { questions: false }, sound: "Glass",
    texts: { title: "{project} · {lane}", subtitle: "{card}", message: "{what}" },
  });
  db.setSetting("phoneNotifications", { enabled: true, kinds: { stuck: false } });
  db.setSetting("stayQuiet", { on: true, idleMinutes: 5 });
  db.setSetting("pageOrigin", "http://localhost:4317");
}

describe("the upgrade", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
  });
  afterEach(() => db.close());

  it("moves the iPhone, its key, its switches and Stay quiet into the new rows, and writes no old row", () => {
    seedOld(db);
    const before = snapshot(db);
    upgradeNotifications(db, NOW, () => "iphone-1");

    expect(readKey(db)).toEqual({ ...VAPID, since: SUBSCRIPTION.at });
    expect(readDevices(db)).toEqual([{
      kind: "push", id: "iphone-1", name: "iPhone", opens: "home", endpoint: SUBSCRIPTION.endpoint, p256dh: "P256", auth: "AUTH",
      service: "apple", origin: SUBSCRIPTION.origin, since: SUBSCRIPTION.at, ended: null, hidden: [],
    }]);
    const set = readShared(db);
    expect(set.savedAt).toBeNull();
    expect(set.texts).toEqual({ title: "{project} · {lane}", subtitle: "{card}", message: "{what}" });
    expect(set.quiet).toEqual({ on: true, idleMinutes: 5 });
    expect(set.devices["iphone-1"]).toEqual({ ...allOnSwitches(), kinds: { ...allOnSwitches().kinds, stuck: false } });
    expect(set.removed).toEqual([]);
    // The Mac's own switches and its sound aren't carried over: Chrome on the Mac is a new device.
    expect(Object.keys(set.devices)).toEqual(["iphone-1"]);
    expect(db.getProject("q")!.notifyOff).toEqual(["iphone-1"]);
    expect(db.getProject("p")!.notifyOff).toEqual([]);
    expect(snapshot(db)).toEqual(before);
  });

  it("runs once: a second run changes nothing", () => {
    seedOld(db);
    upgradeNotifications(db, NOW, () => "iphone-1");
    const raw = (db as unknown as { db: { prepare(sql: string): { all(): unknown[] } } }).db;
    const rows = () => raw.prepare("SELECT key, value FROM settings ORDER BY key").all();
    const after = { rows: rows(), q: db.getProject("q") };
    upgradeNotifications(db, NOW, () => "iphone-2");
    expect({ rows: rows(), q: db.getProject("q") }).toEqual(after);
  });

  it("gives a database with no phonePush the defaults, and no key or device", () => {
    upgradeNotifications(db, NOW, () => "never");
    expect(readKey(db)).toBeNull();
    expect(readDevices(db)).toEqual([]);
    expect(readShared(db)).toEqual(defaultSharedSettings());
    expect(db.getSetting(NOTIFY_SETTINGS)).toBeDefined();
  });

  it("keeps a key with no subscription, with since null, and makes no device", () => {
    db.setSetting("phonePush", { vapid: VAPID, subscription: null, ended: { at: "2026-12-01T00:00:00.000Z", message: "gone" } });
    upgradeNotifications(db, NOW, () => "never");
    expect(readKey(db)).toEqual({ ...VAPID, since: null });
    expect(readDevices(db)).toEqual([]);
  });
});

describe("the shared set", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
  });
  afterEach(() => db.close());

  const set = (patch: Partial<SharedNotifySettings>): SharedNotifySettings => ({ ...defaultSharedSettings(), ...patch });
  const device = (id: string): StoredDevice => ({
    kind: "push", id, name: id, opens: "card", endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: "P", auth: "A",
    service: "google", origin: "https://mac.tail.ts.net:4317", since: "2026-12-19T00:00:00.000Z", ended: null, hidden: [],
  });

  it("reads the defaults without a row, and a damaged row field by field", () => {
    expect(readShared(db)).toEqual(defaultSharedSettings());
    db.setSetting(NOTIFY_SETTINGS, {
      savedAt: 5, texts: { title: "T", subtitle: 1 }, quiet: { on: false, idleMinutes: 99 },
      devices: { a: { enabled: false, kinds: { stuck: false, ready: "no" } }, b: "x" }, removed: ["z", 3],
    });
    expect(readShared(db)).toEqual({
      savedAt: null,
      texts: { ...DEFAULT_NOTIFY_TEXTS, title: "T" },
      quiet: { on: false, idleMinutes: 3 },
      devices: { a: { enabled: false, kinds: { ...allOnSwitches().kinds, stuck: false }, badge: true } },
      removed: ["z"],
    });
  });

  it("keeps a newer set only: an older or equal one is ignored, and null is the oldest", () => {
    expect(keepShared(db, set({ savedAt: null }))).toBeNull();
    expect(keepShared(db, set({ savedAt: "2026-12-19T10:00:00.000Z", texts: { ...DEFAULT_NOTIFY_TEXTS, title: "A" } })))
      .toEqual({ dropped: [], projects: [] });
    expect(keepShared(db, set({ savedAt: "2026-12-19T09:00:00.000Z", texts: { ...DEFAULT_NOTIFY_TEXTS, title: "B" } }))).toBeNull();
    expect(keepShared(db, set({ savedAt: "2026-12-19T10:00:00.000Z", texts: { ...DEFAULT_NOTIFY_TEXTS, title: "C" } }))).toBeNull();
    expect(keepShared(db, set({ savedAt: null, texts: { ...DEFAULT_NOTIFY_TEXTS, title: "D" } }))).toBeNull();
    expect(readShared(db).texts.title).toBe("A");
  });

  it("drops a removed device and its id from every project's notify_off when it keeps the set", () => {
    db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue" });
    db.setProjectNotifyOff("p", ["gone", "kept"]);
    writeDevices(db, [device("gone"), device("kept")]);
    expect(keepShared(db, set({ savedAt: "2026-12-19T10:00:00.000Z", removed: ["gone"] })))
      .toEqual({ dropped: ["gone"], projects: ["p"] });
    expect(readDevices(db).map((d) => d.id)).toEqual(["kept"]);
    expect(db.getProject("p")!.notifyOff).toEqual(["kept"]);
  });

  it("reads a row without kind as a Web Push device, and the Mac app's row back with no endpoint, keys or origin", () => {
    db.setSetting(PUSH_DEVICES, [
      {
        id: "old", name: "iPhone", opens: "home", endpoint: "https://web.push.apple.com/x", p256dh: "P", auth: "A",
        service: "apple", origin: "https://mac.tail.ts.net:4317", since: "2026-12-01T00:00:00.000Z", ended: null,
      },
      { kind: "app", id: "mac", name: "Mac app", opens: "home", since: "2026-12-20T00:00:00.000Z", endpoint: "ignored" },
      { kind: "fax", id: "fax", name: "Fax" },
      { kind: "push", id: "broken", name: "No endpoint" },
    ]);
    expect(readDevices(db)).toEqual([
      {
        kind: "push", id: "old", name: "iPhone", opens: "home", endpoint: "https://web.push.apple.com/x", p256dh: "P",
        auth: "A", service: "apple", origin: "https://mac.tail.ts.net:4317", since: "2026-12-01T00:00:00.000Z", ended: null,
        hidden: [],
      },
      // The app always opens the card, and keeps nothing a subscription would.
      { kind: "app", id: "mac", name: "Mac app", opens: "card", since: "2026-12-20T00:00:00.000Z" },
    ]);
    const app: StoredDevice = { kind: "app", id: "mac2", name: "Mac app 2", opens: "card", since: "2026-12-20T01:00:00.000Z" };
    writeDevices(db, [app]);
    expect(readDevices(db)).toEqual([app]);
  });

  it("checks a PUT body field by field, with today's words", () => {
    const good = { ...defaultSharedSettings(), savedAt: "2026-12-19T10:00:00.000Z" };
    expect(checkShared(good)).toEqual(good);
    const refused: [unknown, string][] = [
      [null, "Send the whole set"],
      [{ ...good, extra: 1 }, "There's no notification setting called extra."],
      [{ ...good, savedAt: "soon" }, "savedAt must be an ISO time or null."],
      [{ ...good, texts: { ...good.texts, title: "x".repeat(501) } }, "texts.title is longer than 500 characters."],
      [{ ...good, texts: { ...good.texts, body: "" } }, "There's no notification text called body."],
      [{ ...good, texts: { title: "", subtitle: "" } }, "texts.message is missing."],
      [{ ...good, quiet: { on: true, idleMinutes: 0 } }, "quiet.idleMinutes must be a whole number from 1 to 60."],
      [{ ...good, quiet: { on: true, idleMinutes: 2.5 } }, "quiet.idleMinutes must be a whole number from 1 to 60."],
      [{ ...good, quiet: { on: "yes", idleMinutes: 3 } }, "quiet.on must be true or false."],
      [{ ...good, devices: { d: { enabled: true, kinds: { loud: "yes" } } } }, "devices.d.kinds.loud must be true or false."],
      [{ ...good, devices: { d: { enabled: true, kinds: { stuck: "no" } } } }, "devices.d.kinds.stuck must be true or false."],
      [{ ...good, devices: { d: { enabled: 1 } } }, "devices.d.enabled must be true or false."],
      [{ ...good, devices: { d: { enabled: true, badge: "off" } } }, "devices.d.badge must be true or false."],
      [{ ...good, removed: "d" }, "removed must be a list of device ids"],
      [{ ...good, removed: [""] }, "removed must be a list of device ids"],
    ];
    for (const [body, words] of refused) {
      expect(() => checkShared(body)).toThrow(expect.objectContaining({ status: 400, message: expect.stringContaining(words) }));
    }
  });

  it("reads a device's missing kinds as on, and keeps the newest 50 removed ids", () => {
    const removed = Array.from({ length: 60 }, (_, i) => `d${i}`);
    const checked = checkShared({ ...defaultSharedSettings(), devices: { d: { enabled: false } }, removed });
    expect(checked.devices.d).toEqual({ enabled: false, kinds: allOnSwitches().kinds, badge: true });
    expect(checked.removed).toEqual(removed.slice(10));
  });

  // docs/specs/2026-12-25-notification-when-a-card-lands-on-main.md, Unknown kinds are kept, not refused
  it("keeps a kind it doesn't know when its value is a boolean, through storage too, and reads Landed on main as on", () => {
    const checked = checkShared({ ...defaultSharedSettings(), devices: { d: { enabled: true, kinds: { stuck: false, newer: false } } } });
    expect(checked.devices.d!.kinds).toEqual({ ...allOnSwitches().kinds, stuck: false, newer: false });
    expect(checked.devices.d!.kinds.landed).toBe(true);
    db.setSetting(NOTIFY_SETTINGS, checked);
    expect(readShared(db).devices.d!.kinds).toEqual({ ...allOnSwitches().kinds, stuck: false, newer: false });
    expect(deviceSwitches(readShared(db), "nobody").kinds.landed).toBe(true);
  });

  // docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md
  it("keeps a device's Badge switch, and reads it as on in an older set", () => {
    const checked = checkShared({ ...defaultSharedSettings(), devices: { d: { enabled: true, badge: false } } });
    expect(checked.devices.d!.badge).toBe(false);
    db.setSetting(NOTIFY_SETTINGS, { ...checked, devices: { d: { enabled: true, badge: false }, old: { enabled: true } } });
    expect(readShared(db).devices.d!.badge).toBe(false);
    expect(readShared(db).devices.old!.badge).toBe(true);
  });

  it("reads a Web Push row's hidden projects, and an older row's as none", () => {
    db.setSetting(PUSH_DEVICES, [
      {
        id: "a", name: "iPhone", opens: "home", endpoint: "https://web.push.apple.com/a", p256dh: "P", auth: "A",
        service: "apple", origin: "https://mac.tail.ts.net:4317", since: "2026-12-01T00:00:00.000Z", ended: null,
        hidden: ["p1", 7, "p2"],
      },
      {
        id: "b", name: "iPhone 2", opens: "home", endpoint: "https://web.push.apple.com/b", p256dh: "P", auth: "A",
        service: "apple", origin: "https://mac.tail.ts.net:4317", since: "2026-12-01T00:00:00.000Z", ended: null,
      },
    ]);
    expect(readDevices(db).map((d) => d.kind === "push" && d.hidden)).toEqual([["p1", "p2"], []]);
  });
});
