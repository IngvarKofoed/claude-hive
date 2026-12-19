import { describe, expect, it } from "vitest";
import { hostOs, ownLabel } from "./machine";

describe("the backend's own machine", () => {
  it("reads darwin as macOS and anything else as linux", () => {
    expect(hostOs("darwin")).toBe("macos");
    expect(hostOs("linux")).toBe("linux");
    expect(hostOs("freebsd")).toBe("linux");
  });

  it("takes the first label of the Tailscale name, lowercased", () => {
    expect(ownLabel("PC.tail4a2b.ts.net")).toBe("pc");
    expect(ownLabel("mac.tail4a2b.ts.net")).toBe("mac");
    expect(ownLabel(null)).toBeNull();
    expect(ownLabel("")).toBeNull();
  });
});
