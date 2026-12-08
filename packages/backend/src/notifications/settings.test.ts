// The notification settings and the page's origin as stored (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md,
// Settings, stored and served; the sound and texts: docs/specs/2026-11-30-notification-sounds-and-texts.md).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb } from "../db";
import { DEFAULT_NOTIFY_TEXTS } from "@hive/shared";
import {
  applyPatch, applyPhonePatch, applyQuietPatch, defaultNotificationSettings, defaultPhoneNotificationSettings,
  defaultStayQuiet, dropForeignOrigin, effectiveSound, readNotificationSettings, readPageOrigin,
  readPhoneNotificationSettings, readStayQuiet, saveNotificationSettings, savePageOrigin, savePhoneNotificationSettings,
  saveStayQuiet,
} from "./settings";

const SOUNDS = ["Basso", "Glass", "Hero"];

describe("notification settings", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
  });
  afterEach(() => db.close());

  it("reads every switch on when the row is missing, with macOS default and today's texts", () => {
    expect(readNotificationSettings(db)).toEqual({
      enabled: true,
      kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
      sound: "default",
      texts: { title: "{project}", subtitle: "{card}", message: "{what}" },
    });
    expect(readNotificationSettings(db).texts).toEqual(DEFAULT_NOTIFY_TEXTS);
  });

  it("merges a partial or damaged row over the defaults", () => {
    db.setSetting("notifications", { sound: false, kinds: { stuck: false, ready: "no" }, enabled: 1 });
    expect(readNotificationSettings(db)).toEqual({
      ...defaultNotificationSettings(),
      sound: "none",
      kinds: { ...defaultNotificationSettings().kinds, stuck: false },
    });
  });

  it("reads a stored row without usage-limit as on, and a stored false as off", () => {
    db.setSetting("notifications", { kinds: { stuck: false } });
    expect(readNotificationSettings(db).kinds["usage-limit"]).toBe(true);
    db.setSetting("notifications", { kinds: { "usage-limit": false } });
    expect(readNotificationSettings(db).kinds["usage-limit"]).toBe(false);
  });

  it("reads the old Sound switch as None when off and macOS default when on, with no migration", () => {
    db.setSetting("notifications", { sound: false });
    expect(readNotificationSettings(db).sound).toBe("none");
    db.setSetting("notifications", { sound: true });
    expect(readNotificationSettings(db).sound).toBe("default");
    expect(readNotificationSettings(db).texts).toEqual(DEFAULT_NOTIFY_TEXTS);
    for (const odd of [1, null, "", ["Glass"], { name: "Glass" }]) {
      db.setSetting("notifications", { sound: odd });
      expect(readNotificationSettings(db).sound).toBe("default");
    }
  });

  it("reads a stored name as stored, even when it isn't among the sounds", () => {
    db.setSetting("notifications", { sound: "Glass" });
    expect(readNotificationSettings(db).sound).toBe("Glass");
    expect(effectiveSound("Glass", [])).toBe("default");
    expect(effectiveSound("Glass", SOUNDS)).toBe("Glass");
    expect(effectiveSound("none", [])).toBe("none");
    expect(effectiveSound("default", [])).toBe("default");
  });

  it("reads each text that isn't a string as its default, one by one, and keeps an empty one", () => {
    db.setSetting("notifications", { texts: { title: 5, subtitle: "", message: "{kind}: {what}" } });
    expect(readNotificationSettings(db).texts).toEqual({ title: "{project}", subtitle: "", message: "{kind}: {what}" });
    db.setSetting("notifications", { texts: "Hi" });
    expect(readNotificationSettings(db).texts).toEqual(DEFAULT_NOTIFY_TEXTS);
  });

  it("applies a partial patch, kinds included, and keeps everything else", () => {
    const next = applyPatch(defaultNotificationSettings(), { enabled: false, kinds: { "your-turn": false } }, SOUNDS);
    expect(next).toEqual({
      ...defaultNotificationSettings(),
      enabled: false,
      kinds: { ...defaultNotificationSettings().kinds, "your-turn": false },
    });
    saveNotificationSettings(db, next);
    expect(readNotificationSettings(db)).toEqual(next);
    expect(applyPatch(next, {}, SOUNDS)).toEqual(next);
  });

  it("accepts None, macOS default and a listed sound", () => {
    const current = defaultNotificationSettings();
    expect(applyPatch(current, { sound: "none" }, SOUNDS).sound).toBe("none");
    expect(applyPatch(current, { sound: "default" }, []).sound).toBe("default");
    expect(applyPatch(current, { sound: "Glass" }, SOUNDS).sound).toBe("Glass");
  });

  it("merges a partial texts patch over the current texts, an empty one and 500 characters included", () => {
    const current = { ...defaultNotificationSettings(), texts: { title: "{project} · {lane}", subtitle: "{card}", message: "{what}" } };
    const next = applyPatch(current, { texts: { subtitle: "", message: "m".repeat(500) } }, SOUNDS);
    expect(next.texts).toEqual({ title: "{project} · {lane}", subtitle: "", message: "m".repeat(500) });
    expect(current.texts.subtitle).toBe("{card}");
  });

  it("refuses a wrong value, an unknown key, and a body that isn't an object, with 400", () => {
    const current = defaultNotificationSettings();
    const bad: unknown[] = [
      { enabled: "yes" }, { sound: 1 }, { sound: true }, { sound: "loud" }, { sound: "" }, { quietInFront: false },
      { kinds: { stuck: "off" } }, { kinds: { nope: true } }, { kinds: [true] }, { volume: true },
      { texts: { heading: "x" } }, { texts: { title: 5 } }, { texts: { message: "m".repeat(501) } }, { texts: "x" },
      { texts: ["x"] }, { texts: { title: null } }, { enabled: false, sound: "loud" }, null, "on", [], undefined,
    ];
    for (const patch of bad) {
      expect(() => applyPatch(current, patch, SOUNDS)).toThrow(expect.objectContaining({ status: 400 }));
    }
  });

  it("saves the page's origin only when it's a hive origin that changed", () => {
    expect(readPageOrigin(db)).toBeNull();
    expect(savePageOrigin(db, "http://127.0.0.1:5173")).toBe(true);
    expect(savePageOrigin(db, "http://127.0.0.1:5173")).toBe(false);
    expect(savePageOrigin(db, undefined)).toBe(false);
    expect(savePageOrigin(db, "https://evil.example")).toBe(false);
    expect(savePageOrigin(db, "http://localhost:4317")).toBe(true);
    expect(readPageOrigin(db)).toBe("http://localhost:4317");
  });

  it("keeps a saved origin on one of this run's ports, and drops one on another port", () => {
    savePageOrigin(db, "http://127.0.0.1:5173");
    dropForeignOrigin(db, [4317, 5173]);
    expect(readPageOrigin(db)).toBe("http://127.0.0.1:5173");
    dropForeignOrigin(db, [5210, 5211]);
    expect(readPageOrigin(db)).toBeNull();
    expect(db.getSetting("pageOrigin")).toBeUndefined();
    db.setSetting("pageOrigin", 42);
    dropForeignOrigin(db, [4317]);
    expect(db.getSetting("pageOrigin")).toBeUndefined();
  });

  // The iPhone's switches (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Settings).
  describe("the iPhone's switches", () => {
    it("reads every switch on when the row is missing, and has no sound or texts", () => {
      expect(readPhoneNotificationSettings(db)).toEqual({
        enabled: true,
        kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
      });
    });

    it("merges a partial or damaged row over the defaults, apart from the Mac's", () => {
      db.setSetting("phoneNotifications", { enabled: "no", kinds: { questions: false, ready: 1 } });
      expect(readPhoneNotificationSettings(db)).toEqual({
        ...defaultPhoneNotificationSettings(),
        kinds: { ...defaultPhoneNotificationSettings().kinds, questions: false },
      });
      expect(readNotificationSettings(db)).toEqual(defaultNotificationSettings());
      db.setSetting("phoneNotifications", "broken");
      expect(readPhoneNotificationSettings(db)).toEqual(defaultPhoneNotificationSettings());
    });

    it("applies a partial patch and saves it", () => {
      const next = applyPhonePatch(defaultPhoneNotificationSettings(), { enabled: false, kinds: { questions: false } });
      expect(next).toEqual({
        ...defaultPhoneNotificationSettings(),
        enabled: false,
        kinds: { ...defaultPhoneNotificationSettings().kinds, questions: false },
      });
      savePhoneNotificationSettings(db, next);
      expect(readPhoneNotificationSettings(db)).toEqual(next);
      expect(applyPhonePatch(next, {})).toEqual(next);
    });

    it("refuses an unknown key, a wrong type, the Mac-only settings and a body that isn't an object, with 400", () => {
      const current = defaultPhoneNotificationSettings();
      const bad: unknown[] = [
        { enabled: "yes" }, { quietInFront: 1 }, { quietInFront: false }, { kinds: { questions: "off" } }, { kinds: { nope: true } },
        { kinds: [true] }, { sound: "Glass" }, { texts: { title: "x" } }, { volume: true }, null, "on", [], undefined,
      ];
      for (const patch of bad) {
        expect(() => applyPhonePatch(current, patch), JSON.stringify(patch)).toThrow(expect.objectContaining({ status: 400 }));
      }
    });
  });

  // The old Stay quiet switches (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, The setting).
  it("ignores an old row's quietInFront on both devices, and drops it at the next save", () => {
    db.setSetting("notifications", { quietInFront: false, enabled: false });
    db.setSetting("phoneNotifications", { quietInFront: false, enabled: false });
    expect(readNotificationSettings(db)).toEqual({ ...defaultNotificationSettings(), enabled: false });
    expect(readPhoneNotificationSettings(db)).toEqual({ ...defaultPhoneNotificationSettings(), enabled: false });
    expect(readStayQuiet(db)).toEqual({ on: true, idleMinutes: 3 });
    saveNotificationSettings(db, applyPatch(readNotificationSettings(db), { enabled: true }, SOUNDS));
    savePhoneNotificationSettings(db, applyPhonePatch(readPhoneNotificationSettings(db), { enabled: true }));
    expect(db.getSetting<Record<string, unknown>>("notifications")).not.toHaveProperty("quietInFront");
    expect(db.getSetting<Record<string, unknown>>("phoneNotifications")).not.toHaveProperty("quietInFront");
  });

  describe("Stay quiet", () => {
    it("reads on, at 3 minutes, when the row is missing", () => {
      expect(readStayQuiet(db)).toEqual({ on: true, idleMinutes: 3 });
      expect(defaultStayQuiet()).toEqual({ on: true, idleMinutes: 3 });
    });

    it("reads a stored setting", () => {
      db.setSetting("stayQuiet", { on: false, idleMinutes: 10 });
      expect(readStayQuiet(db)).toEqual({ on: false, idleMinutes: 10 });
      db.setSetting("stayQuiet", { idleMinutes: 1 });
      expect(readStayQuiet(db)).toEqual({ on: true, idleMinutes: 1 });
      db.setSetting("stayQuiet", { idleMinutes: 60 });
      expect(readStayQuiet(db)).toEqual({ on: true, idleMinutes: 60 });
    });

    it("reads a wrong type, or minutes that aren't whole from 1 to 60, as the default", () => {
      for (const stored of [
        "broken", null, [], { on: "no" }, { idleMinutes: 0 }, { idleMinutes: 61 }, { idleMinutes: 2.5 },
        { idleMinutes: "3" }, { idleMinutes: -1 }, { on: 1, idleMinutes: null },
      ]) {
        db.setSetting("stayQuiet", stored);
        expect(readStayQuiet(db), JSON.stringify(stored)).toEqual({ on: true, idleMinutes: 3 });
      }
      db.setSetting("stayQuiet", { on: false, idleMinutes: 0 });
      expect(readStayQuiet(db)).toEqual({ on: false, idleMinutes: 3 });
    });

    it("applies any subset and saves it", () => {
      const current = defaultStayQuiet();
      expect(applyQuietPatch(current, { on: false })).toEqual({ on: false, idleMinutes: 3 });
      expect(applyQuietPatch(current, { idleMinutes: 5 })).toEqual({ on: true, idleMinutes: 5 });
      expect(applyQuietPatch(current, { on: false, idleMinutes: 60 })).toEqual({ on: false, idleMinutes: 60 });
      expect(applyQuietPatch(current, {})).toEqual(current);
      expect(current).toEqual({ on: true, idleMinutes: 3 });
      saveStayQuiet(db, { on: false, idleMinutes: 1 });
      expect(readStayQuiet(db)).toEqual({ on: false, idleMinutes: 1 });
    });

    it("refuses a body that isn't an object, a wrong value and an unknown key, with 400", () => {
      const current = defaultStayQuiet();
      const bad: unknown[] = [
        null, "on", [], undefined, 3, { on: "yes" }, { on: null }, { idleMinutes: 0 }, { idleMinutes: 61 },
        { idleMinutes: 2.5 }, { idleMinutes: "3" }, { idleMinutes: null }, { quietInFront: true }, { enabled: true },
        { on: true, idleMinutes: 0 },
      ];
      for (const patch of bad) {
        expect(() => applyQuietPatch(current, patch), JSON.stringify(patch)).toThrow(expect.objectContaining({ status: 400 }));
      }
      expect(() => applyQuietPatch(current, { idleMinutes: 0 })).toThrow("quiet.idleMinutes must be a whole number from 1 to 60.");
      expect(() => applyQuietPatch(current, { nap: true })).toThrow("There's no Stay quiet setting called nap.");
      expect(() => applyQuietPatch(current, "x")).toThrow("Send { quiet } with the Stay quiet settings to change.");
    });
  });
});
