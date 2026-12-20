// Presence (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence): a tab counts only while its event
// stream is open. Where the hive counts as in front for Stay quiet, with the page deciding whether it's in front:
// docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Stay quiet and presence.
import { describe, expect, it } from "vitest";
import { APP_REPORT_FRESH_MS, CROSS_DEVICE_FRESH_MS, Presence } from "./presence";

const T = 1_000_000;

describe("presence", () => {
  it("ignores a report for a tab with no stream open", () => {
    const presence = new Presence();
    presence.report("a", true, "mac", T);
    expect(presence.whereInFront("mac", T)).toBeUndefined();
    presence.open("a");
    expect(presence.whereInFront("mac", T)).toBeUndefined();
    presence.report("a", true, "mac", T);
    expect(presence.whereInFront("mac", T)).toEqual({ device: "mac" });
  });

  it("keeps a tab with two streams until both close, and a late report doesn't bring it back", () => {
    const presence = new Presence();
    presence.open("a");
    presence.open("a");
    presence.report("a", true, "mac", T);
    presence.close("a");
    expect(presence.whereInFront("mac", T)).toEqual({ device: "mac" });
    presence.close("a");
    expect(presence.whereInFront("mac", T)).toBeUndefined();
    presence.report("a", true, "mac", T);
    expect(presence.whereInFront("mac", T)).toBeUndefined();
  });

  it("counts its own device's report for 60 s: at 59 s and not at 61 s", () => {
    const presence = new Presence();
    presence.open("a");
    presence.report("a", true, "iphone", T);
    expect(presence.whereInFront("iphone", T + 59_000)).toEqual({ device: "iphone" });
    expect(presence.whereInFront("iphone", T + 61_000)).toBeUndefined();
    expect(APP_REPORT_FRESH_MS).toBe(60_000);
  });

  it("counts it for another device for 35 s: at 34 s and not at 36 s", () => {
    const presence = new Presence();
    presence.open("a");
    presence.report("a", true, "iphone", T);
    expect(presence.whereInFront("mac", T + 34_000)).toEqual({ device: "iphone" });
    expect(presence.whereInFront("mac", T + 36_000)).toBeUndefined();
    expect(CROSS_DEVICE_FRESH_MS).toBe(35_000);
  });

  it("counts a report with no device for every device for 35 s", () => {
    const presence = new Presence();
    presence.open("a");
    presence.report("a", true, null, T);
    expect(presence.whereInFront("mac", T + 34_999)).toEqual({ device: null });
    expect(presence.whereInFront("iphone", T + 34_999)).toEqual({ device: null });
    expect(presence.whereInFront("mac", T + 35_000)).toBeUndefined();
  });

  it("doesn't count a tab out of front, and a tab whose stream closed never counts", () => {
    const presence = new Presence();
    presence.open("a");
    presence.open("b");
    presence.report("a", false, "mac", T);
    expect(presence.whereInFront("mac", T)).toBeUndefined();
    presence.report("b", true, "mac", T);
    presence.close("b");
    expect(presence.whereInFront("mac", T)).toBeUndefined();
  });

  it("tells its report listeners the device once its state is stored, only for a device from a tab with a stream", () => {
    const presence = new Presence();
    const heard: [string, { device: string | null } | undefined][] = [];
    const stop = presence.onReport((device) => heard.push([device, presence.whereInFront(device, T)]));
    presence.report("a", true, "mac", T);
    presence.open("a");
    presence.report("a", false, null, T);
    expect(heard).toEqual([]);
    presence.report("a", true, "mac", T);
    expect(heard).toEqual([["mac", { device: "mac" }]]);
    stop();
    presence.report("a", false, "mac", T);
    expect(heard).toHaveLength(1);
  });

  it("knows whether a tab that last named the device has a stream open", () => {
    const presence = new Presence();
    expect(presence.hasStream("mac")).toBe(false);
    presence.open("a");
    expect(presence.hasStream("mac")).toBe(false);
    presence.report("a", false, "mac", T);
    expect(presence.hasStream("mac")).toBe(true);
    presence.open("a");
    presence.close("a");
    expect(presence.hasStream("mac")).toBe(true);
    presence.close("a");
    expect(presence.hasStream("mac")).toBe(false);
  });
});
