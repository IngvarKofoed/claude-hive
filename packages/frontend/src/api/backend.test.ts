import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKEND_KEY, canPointElsewhere, machineLabel, resolveBackend, tailnetName } from "./backend";

const page = (hostname: string, over: Partial<{ protocol: string; port: string }> = {}) => ({
  protocol: "https:",
  hostname,
  port: "4327",
  ...over,
});
const HOST = "mac.tail4a2b.ts.net";

describe("canPointElsewhere", () => {
  it("is true only over https at a name", () => {
    expect(canPointElsewhere(page(HOST))).toBe(true);
    expect(canPointElsewhere(page(HOST, { protocol: "http:" }))).toBe(false);
    expect(canPointElsewhere(page("100.64.0.1"))).toBe(false);
    expect(canPointElsewhere(page("[fd7a::1]"))).toBe(false);
  });
});

describe("resolveBackend", () => {
  it("is own over http, whatever is stored", () => {
    expect(resolveBackend(page("localhost", { protocol: "http:", port: "4327" }), "studio.tail4a2b.ts.net")).toEqual({ kind: "own" });
  });

  it("is own at an IPv4 or IPv6 host", () => {
    expect(resolveBackend(page("100.64.0.1"), "studio.tail4a2b.ts.net")).toEqual({ kind: "own" });
    expect(resolveBackend(page("[fd7a:115c::1]"), "studio.tail4a2b.ts.net")).toEqual({ kind: "own" });
  });

  it("is own with nothing stored, with an unreadable value, and with another tailnet's name", () => {
    expect(resolveBackend(page(HOST), null)).toEqual({ kind: "own" });
    expect(resolveBackend(page(HOST), "")).toEqual({ kind: "own" });
    expect(resolveBackend(page(HOST), "not a name!")).toEqual({ kind: "own" });
    expect(resolveBackend(page(HOST), "studio.other.ts.net")).toEqual({ kind: "own" });
  });

  it("is own when the stored name is the page's own host", () => {
    expect(resolveBackend(page(HOST), HOST)).toEqual({ kind: "own" });
    expect(resolveBackend(page(HOST), "MAC")).toEqual({ kind: "own" });
  });

  it("is the other name at https with the page's port", () => {
    expect(resolveBackend(page(HOST), "studio.tail4a2b.ts.net")).toEqual({
      kind: "other",
      name: "studio.tail4a2b.ts.net",
      origin: "https://studio.tail4a2b.ts.net:4327",
    });
  });

  it("leaves the port off when the page has none", () => {
    expect(resolveBackend(page(HOST, { port: "" }), "studio")).toEqual({
      kind: "other",
      name: "studio.tail4a2b.ts.net",
      origin: "https://studio.tail4a2b.ts.net",
    });
  });
});

describe("tailnetName", () => {
  const reason = "Give a machine on this tailnet: studio, or studio.tail4a2b.ts.net.";

  it("completes a bare label with the page's suffix", () => {
    expect(tailnetName("studio", HOST)).toEqual({ name: "studio.tail4a2b.ts.net" });
  });

  it("trims and lowercases", () => {
    expect(tailnetName("  Studio.Tail4A2B.ts.net \n", HOST)).toEqual({ name: "studio.tail4a2b.ts.net" });
  });

  it("takes the host out of a pasted URL, dropping the port and path", () => {
    expect(tailnetName("https://studio.tail4a2b.ts.net:4327/board?x=1#y", HOST)).toEqual({ name: "studio.tail4a2b.ts.net" });
    expect(tailnetName("https://studio/board", HOST)).toEqual({ name: "studio.tail4a2b.ts.net" });
  });

  it("refuses another tailnet, several labels and nothing, with the reason naming studio.<suffix>", () => {
    expect(tailnetName("studio.other.ts.net", HOST)).toEqual({ reason });
    expect(tailnetName("a.b.tail4a2b.ts.net", HOST)).toEqual({ reason });
    expect(tailnetName("", HOST)).toEqual({ reason });
    expect(tailnetName("not a name", HOST)).toEqual({ reason });
  });

  it("refuses a bare label when the page's host has no suffix to check it against", () => {
    expect(tailnetName("studio", "localhost")).toEqual({ reason: "Give a machine on this tailnet: studio." });
  });
});

describe("machineLabel", () => {
  it("is the first label", () => expect(machineLabel("studio.tail4a2b.ts.net")).toBe("studio"));
});

describe("the module's constants", () => {
  afterEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it("is own, at /api, on the test page", async () => {
    const mod = await import("./backend");
    expect(mod.BACKEND).toEqual({ kind: "own" });
    expect(mod.API_BASE).toBe("/api");
  });

  it("switchBackend stores or removes the key and reloads at Home", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign } as unknown as Location);
    const mod = await import("./backend");
    mod.switchBackend("studio.tail4a2b.ts.net");
    expect(localStorage.getItem(BACKEND_KEY)).toBe("studio.tail4a2b.ts.net");
    expect(assign).toHaveBeenCalledWith("/");
    mod.switchBackend(null);
    expect(localStorage.getItem(BACKEND_KEY)).toBeNull();
    expect(assign).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
});
