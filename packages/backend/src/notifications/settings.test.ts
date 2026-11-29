// The notification switches and the page's origin as stored (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md,
// Settings, stored and served).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb } from "../db";
import {
  applyPatch, defaultNotificationSettings, dropForeignOrigin, readNotificationSettings, readPageOrigin,
  saveNotificationSettings, savePageOrigin,
} from "./settings";

describe("notification settings", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
  });
  afterEach(() => db.close());

  it("reads every switch on when the row is missing, Stay quiet included", () => {
    expect(readNotificationSettings(db)).toEqual({
      enabled: true,
      kinds: { questions: true, stuck: true, "your-turn": true, ready: true, "chat-questions": true },
      sound: true,
      quietInFront: true,
    });
  });

  it("merges a partial or damaged row over the defaults", () => {
    db.setSetting("notifications", { sound: false, kinds: { stuck: false, ready: "no" }, enabled: 1 });
    expect(readNotificationSettings(db)).toEqual({
      ...defaultNotificationSettings(),
      sound: false,
      kinds: { ...defaultNotificationSettings().kinds, stuck: false },
    });
  });

  it("applies a partial patch, kinds included, and keeps everything else", () => {
    const next = applyPatch(defaultNotificationSettings(), { quietInFront: false, kinds: { "your-turn": false } });
    expect(next).toEqual({
      ...defaultNotificationSettings(),
      quietInFront: false,
      kinds: { ...defaultNotificationSettings().kinds, "your-turn": false },
    });
    saveNotificationSettings(db, next);
    expect(readNotificationSettings(db)).toEqual(next);
    expect(applyPatch(next, {})).toEqual(next);
  });

  it("refuses a value that isn't a boolean, an unknown key, and a body that isn't an object, with 400", () => {
    const current = defaultNotificationSettings();
    const bad: unknown[] = [
      { enabled: "yes" }, { sound: 1 }, { quietInFront: null }, { kinds: { stuck: "off" } }, { kinds: { nope: true } },
      { kinds: [true] }, { volume: true }, null, "on", [], undefined,
    ];
    for (const patch of bad) {
      expect(() => applyPatch(current, patch)).toThrow(expect.objectContaining({ status: 400 }));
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
});
