import { afterEach, describe, expect, it } from "vitest";
import { appLink } from "./appLink";

describe("appLink", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("is the process's own address on the Mac", () => {
    expect(appLink({ url: "http://localhost:5213/x?a=1", devicePort: 6213, deviceReason: null }, "mac")).toEqual({
      href: "http://localhost:5213/x?a=1",
      reason: null,
    });
  });

  it("is the hive's proxy at the device port on a device, keeping the path and query", () => {
    const out = appLink({ url: "http://localhost:5213/x?a=1", devicePort: 6213, deviceReason: null }, "device");
    expect(out).toEqual({ href: `https://${window.location.hostname}:6213/x?a=1`, reason: null });
    expect(appLink({ url: "http://localhost:5213", devicePort: 6213, deviceReason: null }, "device").href).toBe(
      `https://${window.location.hostname}:6213`,
    );
  });

  it("is the reason when a device has no port, and nothing when there is no reason", () => {
    const reason = "Can't open from other devices: port 6213 is taken on the Mac.";
    expect(appLink({ url: "http://localhost:5213", devicePort: null, deviceReason: reason }, "device")).toEqual({
      href: null,
      reason,
    });
    expect(appLink({ url: "http://localhost:5213", devicePort: null, deviceReason: null }, "device")).toEqual({
      href: null,
      reason: null,
    });
  });

  it("is nothing without an address", () => {
    expect(appLink({ url: null, devicePort: null, deviceReason: null }, "mac")).toEqual({ href: null, reason: null });
  });

  it("uses the card's backend's host at the card's device port", () => {
    expect(
      appLink({ url: "http://localhost:5213/x?a=1", devicePort: 6213, deviceReason: null }, "device", "studio.tail4a2b.ts.net"),
    ).toEqual({ href: "https://studio.tail4a2b.ts.net:6213/x?a=1", reason: null });
    expect(appLink({ url: "http://localhost:5213", devicePort: 6213, deviceReason: null }, "device", null).href).toBe(
      `https://${window.location.hostname}:6213`,
    );
  });
});
