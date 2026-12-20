import { afterEach, describe, expect, it, vi } from "vitest";
import { LAPTOP, MAC, STUDIO, installBackends } from "../components/backendFixtures";
import {
  BACKENDS_KEY,
  OLD_BACKEND_KEY,
  ORDER_KEY,
  canPointElsewhere,
  inConnectionOrder,
  machineLabel,
  onOrderSaved,
  orderBackends,
  readOrder,
  resolveBackends,
  saveBackends,
  saveOrder,
  tailnetName,
} from "./backend";

const page = (hostname: string, over: Partial<{ protocol: string; port: string }> = {}) => ({
  protocol: "https:",
  hostname,
  port: "4327",
  ...over,
});
const HOST = "mac.tail4a2b.ts.net";

const OWN = {
  label: "mac",
  name: HOST,
  origin: `https://${HOST}:4327`,
  base: "/api",
  own: true,
};
const other = (label: string, port = ":4327") => ({
  label,
  name: `${label}.tail4a2b.ts.net`,
  origin: `https://${label}.tail4a2b.ts.net${port}`,
  base: `https://${label}.tail4a2b.ts.net${port}/api`,
  own: false,
});

describe("canPointElsewhere", () => {
  it("is true only over https at a name", () => {
    expect(canPointElsewhere(page(HOST))).toBe(true);
    expect(canPointElsewhere(page(HOST, { protocol: "http:" }))).toBe(false);
    expect(canPointElsewhere(page("100.64.0.1"))).toBe(false);
    expect(canPointElsewhere(page("[fd7a::1]"))).toBe(false);
  });
});

describe("resolveBackends", () => {
  it("is the page's own alone, unlabelled, on plain http whatever is stored", () => {
    expect(resolveBackends(page("localhost", { protocol: "http:" }), ["studio.tail4a2b.ts.net"])).toEqual([
      { label: null, name: null, origin: "http://localhost:4327", base: "/api", own: true },
    ]);
  });

  it("is the page's own alone, unlabelled, at an IP address", () => {
    expect(resolveBackends(page("100.64.0.1"), ["studio"])).toEqual([
      { label: null, name: null, origin: "https://100.64.0.1:4327", base: "/api", own: true },
    ]);
    expect(resolveBackends(page("[fd7a:115c::1]"), ["studio"])).toHaveLength(1);
  });

  it("puts a Tailscale page's own first, labelled with its first label", () => {
    expect(resolveBackends(page(HOST), [])).toEqual([OWN]);
    expect(resolveBackends(page("MAC.tail4a2b.ts.net"), [])[0]!.label).toBe("mac");
  });

  it("then the stored names at https with the page's port, filtered, deduped and in order", () => {
    expect(
      resolveBackends(page(HOST), ["studio", "not a name!", "studio.other.ts.net", "laptop.tail4a2b.ts.net", "STUDIO", HOST, "mac"]),
    ).toEqual([OWN, other("studio"), other("laptop")]);
  });

  it("leaves the port off when the page has none", () => {
    expect(resolveBackends(page(HOST, { port: "" }), ["studio"])[1]).toEqual(other("studio", ""));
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

describe("the module's list", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("is the page's own alone, unlabelled at /api, on the test page whatever is stored", async () => {
    localStorage.setItem(BACKENDS_KEY, JSON.stringify(["studio.tail4a2b.ts.net"]));
    vi.resetModules();
    const mod = await import("./backend");
    expect(mod.BACKENDS).toEqual([{ label: null, name: null, origin: window.location.origin, base: "/api", own: true }]);
    expect(mod.ownBackend()).toBe(mod.BACKENDS[0]);
  });

  it("moves the last card's hive.backend into hive.backends once", async () => {
    const mod = await import("./backend");
    localStorage.setItem(OLD_BACKEND_KEY, "studio.tail4a2b.ts.net");
    expect(mod.readStoredNames()).toEqual(["studio.tail4a2b.ts.net"]);
    expect(localStorage.getItem(OLD_BACKEND_KEY)).toBeNull();
    expect(JSON.parse(localStorage.getItem(BACKENDS_KEY)!)).toEqual(["studio.tail4a2b.ts.net"]);
    localStorage.setItem(OLD_BACKEND_KEY, "laptop");
    expect(mod.readStoredNames()).toEqual(["studio.tail4a2b.ts.net"]);
  });

  it("reads an unreadable list as empty, and keeps only names", async () => {
    const mod = await import("./backend");
    localStorage.setItem(BACKENDS_KEY, "{not json");
    expect(mod.readStoredNames()).toEqual([]);
    localStorage.setItem(BACKENDS_KEY, JSON.stringify(["a", 3, "b"]));
    expect(mod.readStoredNames()).toEqual(["a", "b"]);
  });

  it("saveBackends stores the names and reloads at Home", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign } as unknown as Location);
    const mod = await import("./backend");
    mod.saveBackends(["studio.tail4a2b.ts.net", "laptop.tail4a2b.ts.net"]);
    expect(JSON.parse(localStorage.getItem(BACKENDS_KEY)!)).toEqual(["studio.tail4a2b.ts.net", "laptop.tail4a2b.ts.net"]);
    expect(assign).toHaveBeenCalledWith("/");
  });
});

describe("the display order", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const list = [MAC, STUDIO, LAPTOP];

  it("puts the stored names first in their order, then the rest in list order", () => {
    expect(orderBackends(list, [LAPTOP.name!, STUDIO.name!])).toEqual([LAPTOP, STUDIO, MAC]);
    expect(orderBackends(list, [STUDIO.name!])).toEqual([STUDIO, MAC, LAPTOP]);
  });

  it("skips names the list doesn't have, and repeats", () => {
    expect(orderBackends(list, ["gone.tail4a2b.ts.net", LAPTOP.name!, LAPTOP.name!])).toEqual([LAPTOP, MAC, STUDIO]);
  });

  it("keeps the list's order, the page's own first, with nothing stored", () => {
    expect(orderBackends(list, [])).toEqual(list);
  });

  it("saveOrder stores the names and tells its listeners; an unreadable order is none", () => {
    const heard = vi.fn();
    const off = onOrderSaved(heard);
    saveOrder([STUDIO.name!, MAC.name!]);
    off();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(readOrder()).toEqual([STUDIO.name!, MAC.name!]);
    localStorage.setItem(ORDER_KEY, "{not json");
    expect(readOrder()).toEqual([]);
  });

  it("inConnectionOrder puts entries back in the list's order, the page's own first, unknown ones last", () => {
    installBackends(list);
    const gone = { ...STUDIO, base: "https://gone.tail4a2b.ts.net:4327/api" };
    const entries = [{ backend: LAPTOP }, { backend: gone }, { backend: STUDIO }, { backend: { ...MAC } }];
    expect(inConnectionOrder(entries).map((e) => e.backend.base)).toEqual([MAC.base, STUDIO.base, LAPTOP.base, gone.base]);
  });

  it("saveBackends on Remove drops the removed hive from the order, keeping the page's own", () => {
    installBackends(list);
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign: vi.fn() } as unknown as Location);
    localStorage.setItem(ORDER_KEY, JSON.stringify([LAPTOP.name, MAC.name, STUDIO.name]));
    saveBackends([STUDIO.name!]);
    expect(readOrder()).toEqual([MAC.name, STUDIO.name]);
  });

  it("saveBackends writes no order when none was kept, so Add puts the new hive last", () => {
    installBackends(list);
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign: vi.fn() } as unknown as Location);
    saveBackends([STUDIO.name!, LAPTOP.name!, "new.tail4a2b.ts.net"]);
    expect(localStorage.getItem(ORDER_KEY)).toBeNull();
  });
});
