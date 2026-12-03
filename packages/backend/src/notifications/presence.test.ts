// Presence (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence): a tab counts only while its event
// stream is open.
import { describe, expect, it } from "vitest";
import { Presence } from "./presence";

describe("presence", () => {
  it("ignores a report for a tab with no stream open", () => {
    const presence = new Presence();
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(false);
    presence.open("a");
    expect(presence.anyInFront()).toBe(false);
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(true);
  });

  it("keeps a tab with two streams until both close", () => {
    const presence = new Presence();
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
    const presence = new Presence();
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
    const presence = new Presence();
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
    it("never counts a device tab toward anyInFront, so a device never silences the Mac", () => {
      const presence = new Presence();
      presence.open("phone", "device");
      presence.report("phone", true, true, 1000);
      expect(presence.anyInFront()).toBe(false);
      presence.open("mac");
      presence.report("mac", true);
      expect(presence.anyInFront()).toBe(true);
    });

    it("counts a device's app in front only with app: true, and never a Mac tab", () => {
      const presence = new Presence();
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
      const presence = new Presence();
      presence.open("app", "device");
      presence.report("app", true, true, 10_000);
      expect(presence.appInFront(10_000 + 59_999)).toBe(true);
      expect(presence.appInFront(10_000 + 60_000)).toBe(false);
      presence.report("app", true, true, 75_000);
      expect(presence.appInFront(130_000)).toBe(true);
    });

    it("forgets the app once its stream closes", () => {
      const presence = new Presence();
      presence.open("app", "device");
      presence.report("app", true, true, 1000);
      presence.close("app");
      expect(presence.appInFront(1000)).toBe(false);
    });
  });
});
