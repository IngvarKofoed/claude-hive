import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { defaultSharedSettings, type DeviceStatus, type PushKeyPair, type SettingsResponse } from "@hive/shared";
import { saveOrder } from "../api/backend";
import { HttpError, api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { stopIdle } from "./idle";
import { NotifySettingsProvider } from "./notifySettings";
import { PENDING_REMOVALS_KEY, PUSH_DEVICE_KEY, PushStartup, forgetThisDevice, thisDevice, usePush } from "./push";

const client = vi.hoisted(() => ({ kind: "device" as "mac" | "device" }));
vi.mock("./device", () => ({ useClient: () => client }));
// The real stream module, with reportPresence watched: the Mac app reports under its new id before its first test.
vi.mock("../api/events", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api/events")>();
  return { ...real, reportPresence: vi.fn(real.reportPresence) };
});
import { reportPresence } from "../api/events";

const OLD = "AQID";
const NEW = "BAUG";
const SINCE = "2026-12-01T00:00:00.000Z";

const device = (id: string, name: string, ended: DeviceStatus["ended"] = null): DeviceStatus => ({
  id,
  name,
  opens: "home",
  kind: "push",
  service: "apple",
  since: SINCE,
  ended,
  lastSentAt: null,
  lastFailure: null,
});
const respond = (
  key: { publicKey: string; since: string | null },
  devices: DeviceStatus[] = [],
  removed: string[] = [],
): SettingsResponse => ({ shared: { ...defaultSharedSettings(), removed }, devices, key, label: null });
const pair = (publicKey: string, since: string | null): PushKeyPair => ({ publicKey, since, privateJwk: { d: "x" } });

interface Env {
  touch?: boolean;
  installed?: boolean;
  ua?: string;
  platform?: string;
  permission?: NotificationPermission;
  /** A subscription made with this key, or none. */
  subscribedWith?: string | null;
}

let sub: { endpoint: string; options: { applicationServerKey: ArrayBuffer }; toJSON: () => unknown; unsubscribe: ReturnType<typeof vi.fn> } | null;
let subscribe: Mock<(options: unknown) => Promise<unknown>>;

function bytes(key: string): ArrayBuffer {
  return Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)).buffer;
}
function makeSub(key: string) {
  return {
    endpoint: "https://web.push.apple.com/abc",
    options: { applicationServerKey: bytes(key) },
    toJSON: () => ({ endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "P", auth: "A" } }),
    unsubscribe: vi.fn(async () => {
      sub = null;
      return true;
    }),
  };
}

function env(e: Env = {}) {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  const ua = e.ua ?? (e.touch ? iphone : "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130.0 Safari/537.36");
  vi.stubGlobal("navigator", {
    userAgent: ua,
    userAgentData: e.platform ? { platform: e.platform, brands: [{ brand: "Google Chrome" }] } : undefined,
    standalone: e.installed === true,
    serviceWorker: {
      register: vi.fn(async () => ({})),
      ready: Promise.resolve({
        pushManager: { getSubscription: async () => sub, subscribe: (o: unknown) => subscribe(o) },
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }),
    },
  });
  vi.stubGlobal("PushManager", class {});
  (window as unknown as { PushManager: unknown }).PushManager = class {};
  vi.stubGlobal("Notification", { permission: e.permission ?? "granted", requestPermission: vi.fn(async () => "granted") });
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: (q === "(display-mode: standalone)" && e.installed === true) || (q.includes("pointer: coarse") && e.touch === true),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  sub = e.subscribedWith === null ? null : makeSub(e.subscribedWith ?? NEW);
  subscribe = vi.fn(async (options: unknown) => {
    sub = makeSub(btoa(String.fromCharCode(...(options as { applicationServerKey: Uint8Array }).applicationServerKey)));
    return sub;
  });
}

const wrap = ({ children }: { children: ReactNode }) => (
  <MemoryRouter>
    <NotifySettingsProvider>{children}</NotifySettingsProvider>
  </MemoryRouter>
);
const mount = () =>
  render(
    <MemoryRouter>
      <NotifySettingsProvider>
        <PushStartup />
      </NotifySettingsProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  client.kind = "device";
  localStorage.clear();
  sub = null;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window as unknown as { PushManager?: unknown }).PushManager;
});

describe("the key sync", () => {
  it("moves the since-holder's key to the backend without one: GET from the holder, PUT to the other", async () => {
    env({ permission: "default" });
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: OLD, since: null }));
    fx.api(STUDIO).settings.mockResolvedValue(respond({ publicKey: NEW, since: SINCE }));
    const get = fx.api(STUDIO).pushKey.mockResolvedValue(pair(NEW, SINCE));
    const put = vi.spyOn(api, "putPushKey").mockResolvedValue({ publicKey: NEW, since: SINCE });
    mount();
    await waitFor(() => expect(put).toHaveBeenCalledWith(pair(NEW, SINCE)));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("gives the same key its since when the other backend lacks it", async () => {
    env({ permission: "default" });
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: NEW, since: null }));
    fx.api(STUDIO).settings.mockResolvedValue(respond({ publicKey: NEW, since: SINCE }));
    fx.api(STUDIO).pushKey.mockResolvedValue(pair(NEW, SINCE));
    const put = vi.spyOn(api, "putPushKey").mockResolvedValue({ publicKey: NEW, since: SINCE });
    mount();
    await waitFor(() => expect(put).toHaveBeenCalled());
  });

  it("fetches nothing with one backend", async () => {
    env({ permission: "default" });
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: OLD, since: null }));
    const get = vi.spyOn(api, "pushKey");
    const put = vi.spyOn(api, "putPushKey");
    mount();
    await act(async () => {});
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("does only the key sync on the localhost page", async () => {
    client.kind = "mac";
    env();
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: OLD, since: null }));
    fx.api(STUDIO).settings.mockResolvedValue(respond({ publicKey: NEW, since: SINCE }));
    fx.api(STUDIO).pushKey.mockResolvedValue(pair(NEW, SINCE));
    const put = vi.spyOn(api, "putPushKey").mockResolvedValue({ publicKey: NEW, since: SINCE });
    const reg = vi.spyOn(api, "putPushDevice");
    mount();
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(reg).not.toHaveBeenCalled();
  });
});

// The Mac's own localhost page counts for Stay quiet in Chrome like any page: its idle detector runs there too.
describe("the idle detector on the localhost page", () => {
  it("starts once idle detection is granted, though the page registers no device", async () => {
    client.kind = "mac";
    env();
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: NEW, since: SINCE }));
    const reg = vi.spyOn(api, "putPushDevice");
    const started: number[] = [];
    class Detector extends EventTarget {
      userState = "active";
      screenState = "unlocked";
      static requestPermission = async () => "granted";
      async start(options: { threshold: number }) {
        started.push(options.threshold);
      }
    }
    vi.stubGlobal("IdleDetector", Detector);
    (window as unknown as { IdleDetector: unknown }).IdleDetector = Detector;
    const status = Object.assign(new EventTarget(), { state: "granted" });
    vi.stubGlobal("navigator", { ...navigator, permissions: { query: vi.fn(async () => status) } });
    try {
      mount();
      await waitFor(() => expect(started).toEqual([180_000]));
      expect(reg).not.toHaveBeenCalled();
    } finally {
      stopIdle();
      delete (window as unknown as { IdleDetector?: unknown }).IdleDetector;
    }
  });
});

describe("registering the device", () => {
  it("PUTs the upgraded iPhone without an id to its own backend first, then with the returned id, keeping the held name", async () => {
    env({ touch: true, installed: true });
    const fx = installBackends([MAC, STUDIO]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key, [device("d1", "iPhone")]));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    const own = vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "d1", settings: respond(key, [device("d1", "iPhone")]) });
    const other = fx.api(STUDIO).putPushDevice.mockResolvedValue({ id: "d1", settings: respond(key, [device("d1", "iPhone")]) });
    mount();
    await waitFor(() => expect(other).toHaveBeenCalled());
    expect(own.mock.calls[0]![0]).not.toHaveProperty("id");
    expect(own.mock.invocationCallOrder[0]).toBeLessThan(other.mock.invocationCallOrder[0]!);
    expect(other.mock.calls[0]![0]).toMatchObject({ id: "d1", name: "iPhone", opens: "home", key: NEW, endpoint: "https://web.push.apple.com/abc" });
    expect(thisDevice()).toEqual({ id: "d1", name: "iPhone" });
  });

  it("still PUTs to its own backend first when another hive is drawn first", async () => {
    // docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, The order: push registration keeps the page's own
    // first, whatever order Settings → Hives draws the hives in.
    env({ touch: true, installed: true });
    const fx = installBackends([MAC, STUDIO]);
    saveOrder([STUDIO.name!, MAC.name!]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    const own = vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "d1", settings: respond(key, [device("d1", "iPhone")]) });
    const other = fx.api(STUDIO).putPushDevice.mockResolvedValue({ id: "d1", settings: respond(key, [device("d1", "iPhone")]) });
    mount();
    await waitFor(() => expect(other).toHaveBeenCalled());
    expect(own.mock.calls[0]![0]).not.toHaveProperty("id");
    expect(own.mock.invocationCallOrder[0]).toBeLessThan(other.mock.invocationCallOrder[0]!);
    expect(other.mock.calls[0]![0]).toMatchObject({ id: "d1" });
  });

  it("numbers a new device's name against every backend's devices: iPhone 2", async () => {
    env({ touch: true, installed: true });
    const fx = installBackends([MAC, STUDIO]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key, [device("x", "iPhone")]));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key, [device("y", "iPhone 2")]));
    const own = vi.spyOn(api, "putPushDevice").mockImplementation(async (b) => ({ id: "new", settings: respond(key, [device("new", b.name)]) }));
    fx.api(STUDIO).putPushDevice.mockImplementation(async (b) => ({ id: "new", settings: respond(key, [device("new", b.name)]) }));
    mount();
    await waitFor(() => expect(own).toHaveBeenCalled());
    expect(own.mock.calls[0]![0].name).toBe("iPhone 3");
    await waitFor(() => expect(thisDevice()?.name).toBe("iPhone 3"));
  });

  it("names Chrome on macOS 'Mac · Chrome', opening a card", async () => {
    env({ platform: "macOS" });
    installBackends([MAC]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    const own = vi.spyOn(api, "putPushDevice").mockImplementation(async (b) => ({ id: "m1", settings: respond(key, [device("m1", b.name)]) }));
    mount();
    await waitFor(() => expect(own).toHaveBeenCalled());
    expect(own.mock.calls[0]![0]).toMatchObject({ name: "Mac · Chrome", opens: "card" });
    await waitFor(() => expect(thisDevice()).toEqual({ id: "m1", name: "Mac · Chrome" }));
  });

  it("sends the stored name and id to every backend", async () => {
    env({ platform: "macOS" });
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "m1", name: "Mac · Chrome 2" }));
    const fx = installBackends([MAC, STUDIO]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    const answer = { id: "m1", settings: respond(key) };
    const own = vi.spyOn(api, "putPushDevice").mockResolvedValue(answer);
    const other = fx.api(STUDIO).putPushDevice.mockResolvedValue(answer);
    mount();
    await waitFor(() => expect(other).toHaveBeenCalled());
    for (const put of [own, other]) expect(put.mock.calls[0]![0]).toMatchObject({ id: "m1", name: "Mac · Chrome 2" });
  });

  it("runs the key sync again on a 409, and registers once more", async () => {
    env({ platform: "macOS" });
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "m1", name: "Mac · Chrome" }));
    installBackends([MAC]);
    const key = { publicKey: NEW, since: SINCE };
    const read = vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    const put = vi
      .spyOn(api, "putPushDevice")
      .mockRejectedValueOnce(new HttpError("key", 409))
      .mockResolvedValue({ id: "m1", settings: respond(key) });
    mount();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(read.mock.calls.length).toBeGreaterThan(1);
  });

  it("still registers with the other backends when one answers 409", async () => {
    env({ platform: "macOS" });
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "m1", name: "Mac · Chrome" }));
    const fx = installBackends([MAC, STUDIO]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    vi.spyOn(api, "putPushDevice").mockRejectedValue(new HttpError("key", 409));
    const other = fx.api(STUDIO).putPushDevice.mockResolvedValue({ id: "m1", settings: respond(key) });
    mount();
    await waitFor(() => expect(other).toHaveBeenCalled());
    expect(other.mock.calls[0]![0]).toMatchObject({ id: "m1" });
  });

  it("asks no other backend for an id when the own one fails before giving one", async () => {
    env({ platform: "macOS" });
    const fx = installBackends([MAC, STUDIO]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    const own = vi.spyOn(api, "putPushDevice").mockRejectedValue(new HttpError("down", 500));
    const other = fx.api(STUDIO).putPushDevice.mockResolvedValue({ id: "s1", settings: respond(key) });
    mount();
    await waitFor(() => expect(own).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(other).not.toHaveBeenCalled();
    expect(thisDevice()).toBeNull();
  });

  it("unsubscribes and forgets this device when its id is in removed", async () => {
    env({ platform: "macOS" });
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "gone", name: "Mac · Chrome" }));
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: NEW, since: SINCE }, [], ["gone"]));
    const put = vi.spyOn(api, "putPushDevice");
    const current = sub!;
    mount();
    await waitFor(() => expect(current.unsubscribe).toHaveBeenCalled());
    expect(localStorage.getItem(PUSH_DEVICE_KEY)).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  it("subscribes again with the shared key when the subscription was made with another", async () => {
    env({ platform: "macOS", subscribedWith: OLD });
    installBackends([MAC]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    const old = sub!;
    const put = vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "m1", settings: respond(key) });
    mount();
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalled();
  });

  it("keeps a subscription whose key the browser doesn't expose, and PUTs it as it is", async () => {
    env({ platform: "macOS" });
    (sub!.options as { applicationServerKey: ArrayBuffer | null }).applicationServerKey = null;
    installBackends([MAC]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    const kept = sub!;
    const put = vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "m1", settings: respond(key) });
    mount();
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0]![0]).toMatchObject({ endpoint: "https://web.push.apple.com/abc", key: NEW });
    expect(kept.unsubscribe).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("does nothing without permission", async () => {
    env({ platform: "macOS", permission: "default" });
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: NEW, since: SINCE }));
    const put = vi.spyOn(api, "putPushDevice");
    mount();
    await act(async () => {});
    expect(put).not.toHaveBeenCalled();
  });
});

describe("pending removals", () => {
  it("are sent on every load until the backend answers 2xx or 404", async () => {
    env({ platform: "macOS", permission: "default" });
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: NEW, since: SINCE }));
    const origin = "https://laptop.tail4a2b.ts.net:4327";
    localStorage.setItem(PENDING_REMOVALS_KEY, JSON.stringify([{ origin, device: "d9" }]));
    const answers = [new Response("", { status: 500 }), new Response(JSON.stringify({ error: "x" }), { status: 404 })];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => ((void init, url.includes("/push/devices/") ? answers.shift()! : new Response("{}"))));
    vi.stubGlobal("fetch", fetchMock);
    const calls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes("/push/devices/d9"));

    mount();
    await waitFor(() => expect(calls()).toHaveLength(1));
    expect(String(calls()[0]![0])).toBe(`${origin}/api/push/devices/d9`);
    expect(calls()[0]![1]).toMatchObject({ method: "DELETE" });
    await act(async () => {});
    expect(JSON.parse(localStorage.getItem(PENDING_REMOVALS_KEY)!)).toEqual([{ origin, device: "d9" }]);

    cleanup();
    mount();
    await waitFor(() => expect(calls()).toHaveLength(2));
    await waitFor(() => expect(localStorage.getItem(PENDING_REMOVALS_KEY)).toBeNull());
  });
});

describe("usePush", () => {
  it("is mac on the localhost page, and in-safari in a Safari tab on a phone", async () => {
    client.kind = "mac";
    env();
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond({ publicKey: NEW, since: SINCE }));
    expect(renderHook(() => usePush(), { wrapper: wrap }).result.current.state).toBe("mac");
    cleanup();
    client.kind = "device";
    env({ touch: true, installed: false });
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("in-safari"));
  });

  it("is on once the own backend holds this device, not ended, and ask before", async () => {
    env({ touch: true, installed: true });
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "d1", name: "iPhone" }));
    installBackends([MAC]);
    const key = { publicKey: NEW, since: SINCE };
    const read = vi.spyOn(api, "settings").mockResolvedValue(respond(key, [device("d1", "iPhone", { at: SINCE, message: "gone" })]));
    vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "d1", settings: respond(key) });
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("ask"));
    expect(result.current).toMatchObject({ browser: "app", deviceId: "d1" });
    read.mockResolvedValue(respond(key, [device("d1", "iPhone")]));
    await act(async () => result.current.recheck());
    await waitFor(() => expect(result.current.state).toBe("on"));
  });

  it("is on when another backend holds this device and the page's own is down", async () => {
    env({ touch: true, installed: true });
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "d1", name: "iPhone" }));
    const fx = installBackends([MAC, STUDIO]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockRejectedValue(new TypeError("Failed to fetch"));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key, [device("d1", "iPhone")]));
    fx.api(STUDIO).putPushDevice.mockResolvedValue({ id: "d1", settings: respond(key, [device("d1", "iPhone")]) });
    fx.setReach(MAC, "unreachable");
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("on"));
  });

  it("turnOn asks, subscribes with the shared key and PUTs the device", async () => {
    env({ platform: "macOS", permission: "default", subscribedWith: null });
    installBackends([MAC]);
    const key = { publicKey: NEW, since: SINCE };
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    const put = vi.spyOn(api, "putPushDevice").mockImplementation(async (b) => ({ id: "m1", settings: respond(key, [device("m1", b.name)]) }));
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("ask"));
    await act(async () => result.current.turnOn());
    expect(subscribe).toHaveBeenCalled();
    expect(put).toHaveBeenCalledWith(expect.objectContaining({ name: "Mac · Chrome", key: NEW }));
    await waitFor(() => expect(result.current.deviceId).toBe("m1"));
  });
});

describe("forgetThisDevice", () => {
  it("unsubscribes and removes the stored device, and never throws", async () => {
    env({ platform: "macOS" });
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "a", name: "n" }));
    const current = sub!;
    await forgetThisDevice();
    expect(current.unsubscribe).toHaveBeenCalled();
    expect(thisDevice()).toBeNull();
    vi.stubGlobal("navigator", {});
    await expect(forgetThisDevice()).resolves.toBeUndefined();
  });
});

describe("the Mac app", () => {
  const key = { publicKey: NEW, since: SINCE };
  const appDevice = (id: string, name: string) => ({ ...device(id, name), kind: "app" as const, service: null });

  beforeEach(() => {
    env({ permission: "default", subscribedWith: null });
    (window as unknown as { hiveDesktop: unknown }).hiveDesktop = {
      notify: vi.fn(),
      setBadge: vi.fn(),
      setIdleMinutes: vi.fn(),
      onActivity: vi.fn(() => () => {}),
      onOpen: vi.fn(() => () => {}),
    };
  });
  afterEach(() => {
    delete (window as unknown as { hiveDesktop?: unknown }).hiveDesktop;
  });

  it("is desktop, ask until a backend holds the device and on after, even on the localhost page", async () => {
    client.kind = "mac";
    installBackends([MAC]);
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "a1", name: "Mac app" }));
    let held = false;
    vi.spyOn(api, "settings").mockImplementation(async () => respond(key, held ? [appDevice("a1", "Mac app")] : []));
    vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "a1", settings: respond(key) });
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("ask"));
    expect(result.current.browser).toBe("desktop");
    held = true;
    await act(async () => result.current.recheck());
    await waitFor(() => expect(result.current.state).toBe("on"));
  });

  it("turnOn PUTs the app body to the own backend, then the others with the id, then tests on the own", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    const own = vi.spyOn(api, "putPushDevice").mockImplementation(async (b) => ({ id: "a1", settings: respond(key, [appDevice("a1", b.name)]) }));
    const other = fx.api(STUDIO).putPushDevice.mockResolvedValue({ id: "a1", settings: respond(key) });
    const test = vi.spyOn(api, "testDevice").mockResolvedValue({ ok: true });
    const subscribeKeys = vi.spyOn(api, "putPushKey");
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("ask"));
    await act(async () => result.current.turnOn());
    expect(own).toHaveBeenCalledWith({ name: "Mac app", kind: "app" });
    expect(other).toHaveBeenCalledWith({ id: "a1", name: "Mac app", kind: "app" });
    expect(test).toHaveBeenCalledWith("a1");
    // The backend sends to the app only over a stream that reported under its id, so that comes before the test.
    expect(vi.mocked(reportPresence).mock.invocationCallOrder[0]).toBeLessThan(test.mock.invocationCallOrder[0]!);
    expect(subscribe).not.toHaveBeenCalled();
    expect(subscribeKeys).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it("turnOn still asks the own backend first when another hive is drawn first, and a refusal there stops nothing on it", async () => {
    // A hive from before the Mac app refuses `kind: "app"`; drawn first, it must not be asked first.
    const fx = installBackends([MAC, STUDIO]);
    saveOrder([STUDIO.name!, MAC.name!]);
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    const own = vi.spyOn(api, "putPushDevice").mockImplementation(async (b) => ({ id: "a1", settings: respond(key, [appDevice("a1", b.name)]) }));
    const other = fx.api(STUDIO).putPushDevice.mockRejectedValue(new HttpError("Give a push subscription.", 400));
    const test = vi.spyOn(api, "testDevice").mockResolvedValue({ ok: true });
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("ask"));
    await act(async () => result.current.turnOn());
    expect(own).toHaveBeenCalledWith({ name: "Mac app", kind: "app" });
    expect(own.mock.invocationCallOrder[0]).toBeLessThan(other.mock.invocationCallOrder[0]!);
    expect(thisDevice()?.id).toBe("a1");
    expect(test).toHaveBeenCalledWith("a1");
  });

  it("says to answer macOS's prompt when the test fails", async () => {
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "a1", settings: respond(key, [appDevice("a1", "Mac app")]) });
    vi.spyOn(api, "testDevice").mockResolvedValue({ ok: false, message: "The Mac app didn't answer within 10 s." });
    const { result } = renderHook(() => usePush(), { wrapper: wrap });
    await waitFor(() => expect(result.current.state).toBe("ask"));
    await act(async () => result.current.turnOn());
    expect(result.current.error).toBe("Answer macOS's prompt, then press Send a test notification.");
  });

  it("forgets the id on a 410", async () => {
    installBackends([MAC]);
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "a1", name: "Mac app" }));
    vi.spyOn(api, "settings").mockResolvedValue(respond(key));
    vi.spyOn(api, "putPushDevice").mockRejectedValue(new HttpError("gone", 410));
    mount();
    await waitFor(() => expect(thisDevice()).toBeNull());
  });

  it("PushStartup registers the held id again with every reachable backend, and subscribes to nothing", async () => {
    const fx = installBackends([MAC, STUDIO]);
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "a1", name: "Mac app" }));
    vi.spyOn(api, "settings").mockResolvedValue(respond(key, [appDevice("a1", "Mac app")]));
    fx.api(STUDIO).settings.mockResolvedValue(respond(key));
    const own = vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "a1", settings: respond(key) });
    const other = fx.api(STUDIO).putPushDevice.mockResolvedValue({ id: "a1", settings: respond(key) });
    mount();
    await waitFor(() => expect(other).toHaveBeenCalledWith({ id: "a1", name: "Mac app", kind: "app" }));
    expect(own).toHaveBeenCalledWith({ id: "a1", name: "Mac app", kind: "app" });
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("PushStartup forgets a removed id and makes no new device, nor one without a held id", async () => {
    installBackends([MAC]);
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: "a1", name: "Mac app" }));
    vi.spyOn(api, "settings").mockResolvedValue(respond(key, [], ["a1"]));
    const put = vi.spyOn(api, "putPushDevice").mockResolvedValue({ id: "a2", settings: respond(key) });
    mount();
    await waitFor(() => expect(thisDevice()).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(put).not.toHaveBeenCalled();
    expect(thisDevice()).toBeNull();
  });
});
