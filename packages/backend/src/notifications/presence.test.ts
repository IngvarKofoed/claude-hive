// Presence (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence): a tab counts only while its event
// stream is open. Where the hive counts as in front for Stay quiet:
// docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md, What counts as in front.
import { describe, expect, it } from "vitest";
import { FakeMacActivity } from "../testing";
import { Presence } from "./presence";

describe("presence", () => {
  it("ignores a report for a tab with no stream open", () => {
    const presence = new Presence(new FakeMacActivity());
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(false);
    presence.open("a");
    expect(presence.anyInFront()).toBe(false);
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(true);
  });

  it("keeps a tab with two streams until both close", () => {
    const presence = new Presence(new FakeMacActivity());
    presence.open("a");
    presence.open("a");
    presence.report("a", true);
    presence.close("a");
    expect(presence.anyInFront()).toBe(true);
    presence.close("a");
    expect(presence.anyInFront()).toBe(false);
    // Gone: a late report doesn't bring it back.
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(false);
  });

  it("stops counting a tab in front once its last stream closes", () => {
    const presence = new Presence(new FakeMacActivity());
    presence.open("a");
    presence.open("b");
    presence.report("a", true);
    presence.close("a");
    expect(presence.anyInFront()).toBe(false);
    presence.close("b");
    presence.close("b");
    expect(presence.anyInFront()).toBe(false);
  });

  it("clears a tab that reports it's no longer in front, while another tab can still be", () => {
    const presence = new Presence(new FakeMacActivity());
    presence.open("a");
    presence.open("b");
    presence.report("a", true);
    presence.report("b", true);
    presence.report("a", false);
    expect(presence.anyInFront()).toBe(true);
    presence.report("b", false);
    expect(presence.anyInFront()).toBe(false);
  });

  // The iPhone's app (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Presence).
  describe("devices", () => {
    it("never counts a device tab toward anyInFront: the Mac's page is a Mac tab", () => {
      const presence = new Presence(new FakeMacActivity());
      presence.open("phone", "device");
      presence.report("phone", true, true, 1000);
      expect(presence.anyInFront()).toBe(false);
      presence.open("mac");
      presence.report("mac", true);
      expect(presence.anyInFront()).toBe(true);
    });

    it("counts a device's app in front only with app: true, and never a Mac tab", () => {
      const presence = new Presence(new FakeMacActivity());
      presence.open("mac", "mac");
      presence.report("mac", true, true, 1000);
      expect(presence.appInFront(1000)).toBe(false);
      presence.open("safari", "device");
      presence.report("safari", true, false, 1000);
      expect(presence.appInFront(1000)).toBe(false);
      presence.open("app", "device");
      presence.report("app", true, true, 1000);
      expect(presence.appInFront(1000)).toBe(true);
      presence.report("app", false, true, 2000);
      expect(presence.appInFront(2000)).toBe(false);
    });

    it("stops counting the app 60 s after its last report, and a new report counts again", () => {
      const presence = new Presence(new FakeMacActivity());
      presence.open("app", "device");
      presence.report("app", true, true, 10_000);
      expect(presence.appInFront(10_000 + 59_999)).toBe(true);
      expect(presence.appInFront(10_000 + 60_000)).toBe(false);
      presence.report("app", true, true, 75_000);
      expect(presence.appInFront(130_000)).toBe(true);
    });

    it("forgets the app once its stream closes", () => {
      const presence = new Presence(new FakeMacActivity());
      presence.open("app", "device");
      presence.report("app", true, true, 1000);
      presence.close("app");
      expect(presence.appInFront(1000)).toBe(false);
    });
  });

  describe("whereInFront", () => {
    const LIMIT = 3 * 60_000;

    function withMacTab(value: FakeMacActivity["value"]) {
      const activity = new FakeMacActivity();
      activity.value = value;
      const presence = new Presence(activity);
      presence.open("mac", "mac");
      presence.report("mac", true);
      return { presence, activity };
    }

    it("counts the Mac with a Mac tab in front, idle under the limit and not locked", async () => {
      const { presence, activity } = withMacTab({ idleMs: LIMIT - 1, locked: false });
      expect(await presence.whereInFront("mac", LIMIT, 1000)).toEqual({ mac: true, iphone: false });
      expect(await presence.whereInFront("iphone", LIMIT, 1000)).toEqual({ mac: true, iphone: false });
      expect(activity.reads).toBe(2);
    });

    it("doesn't count the Mac idle at or over the limit, locked, or on a read that can't tell", async () => {
      for (const value of [
        { idleMs: LIMIT, locked: false }, { idleMs: LIMIT + 60_000, locked: false }, { idleMs: 0, locked: true }, null,
      ]) {
        const { presence } = withMacTab(value);
        expect(await presence.whereInFront("mac", LIMIT, 1000), JSON.stringify(value)).toEqual({ mac: false, iphone: false });
        expect(await presence.whereInFront("iphone", LIMIT, 1000), JSON.stringify(value)).toEqual({ mac: false, iphone: false });
      }
    });

    it("reads nothing without a Mac tab in front", async () => {
      const activity = new FakeMacActivity();
      const presence = new Presence(activity);
      expect(await presence.whereInFront("mac", LIMIT, 1000)).toEqual({ mac: false, iphone: false });
      presence.open("mac", "mac");
      presence.report("mac", false);
      presence.open("safari", "device");
      presence.report("safari", true, false, 1000);
      expect(await presence.whereInFront("iphone", LIMIT, 1000)).toEqual({ mac: false, iphone: false });
      expect(activity.reads).toBe(0);
    });

    it("counts an app report 40 s old for the iPhone's gate but not the Mac's, 30 s old for both, 60 s for neither", async () => {
      const activity = new FakeMacActivity();
      const presence = new Presence(activity);
      presence.open("app", "device");
      presence.report("app", true, true, 100_000);
      expect(await presence.whereInFront("iphone", LIMIT, 130_000)).toEqual({ mac: false, iphone: true });
      expect(await presence.whereInFront("mac", LIMIT, 130_000)).toEqual({ mac: false, iphone: true });
      expect(await presence.whereInFront("mac", LIMIT, 134_999)).toEqual({ mac: false, iphone: true });
      expect(await presence.whereInFront("mac", LIMIT, 135_000)).toEqual({ mac: false, iphone: false });
      expect(await presence.whereInFront("iphone", LIMIT, 140_000)).toEqual({ mac: false, iphone: true });
      expect(await presence.whereInFront("mac", LIMIT, 140_000)).toEqual({ mac: false, iphone: false });
      expect(await presence.whereInFront("iphone", LIMIT, 160_000)).toEqual({ mac: false, iphone: false });
      expect(await presence.whereInFront("mac", LIMIT, 160_000)).toEqual({ mac: false, iphone: false });
      expect(activity.reads).toBe(0);
    });

    it("never counts a device's Safari tab", async () => {
      const presence = new Presence(new FakeMacActivity());
      presence.open("safari", "device");
      presence.report("safari", true, false, 1000);
      expect(await presence.whereInFront("iphone", LIMIT, 1000)).toEqual({ mac: false, iphone: false });
      expect(await presence.whereInFront("mac", LIMIT, 1000)).toEqual({ mac: false, iphone: false });
    });

    it("counts both at once", async () => {
      const { presence } = withMacTab({ idleMs: 0, locked: false });
      presence.open("app", "device");
      presence.report("app", true, true, 1000);
      expect(await presence.whereInFront("mac", LIMIT, 1000)).toEqual({ mac: true, iphone: true });
      expect(await presence.whereInFront("iphone", LIMIT, 1000)).toEqual({ mac: true, iphone: true });
    });
  });
});
