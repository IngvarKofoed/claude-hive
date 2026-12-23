import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSharedSettings, type SettingsResponse } from "@hive/shared";
import type { Backend } from "../api/backend";
import { MAC, STUDIO } from "./backendFixtures";

interface Fake {
  touch: boolean;
  pushState: string;
  deviceId: string | null;
  badge: boolean;
  enabled: boolean;
  backends: { backend: Backend; answered: boolean; reach: "ok" | "unreachable" | "checking" }[];
  counts: Record<string, number>;
  /** Each hive's waiting project chats, on Home beside its cards. */
  chats?: Record<string, number>;
  settings: Record<string, SettingsResponse | null>;
  reach: Record<string, "ok" | "unreachable">;
  hidden: Record<string, string[]>;
}
const fake = vi.hoisted(() => ({}) as Fake);
const hidden = vi.hoisted(() => vi.fn());

vi.mock("./pushDevice", () => ({ isTouchApp: () => fake.touch }));
vi.mock("./push", () => ({ usePush: () => ({ state: fake.pushState, deviceId: fake.deviceId }) }));
vi.mock("./forYou", () => ({
  useForYou: () => ({
    backends: fake.backends,
    entries: fake.backends.flatMap((b) => [
      ...Array.from({ length: fake.counts[b.backend.base] ?? 0 }, () => ({ kind: "card", item: {}, backend: b.backend })),
      ...Array.from({ length: fake.chats?.[b.backend.base] ?? 0 }, () => ({ kind: "chat", chat: {}, backend: b.backend })),
    ]),
  }),
}));
vi.mock("./notifySettings", async () => {
  const shared = await import("@hive/shared");
  return {
    useSharedNotifySettings: () => ({
      shared: {
        ...shared.defaultSharedSettings(),
        devices: fake.deviceId
          ? { [fake.deviceId]: { enabled: fake.enabled, kinds: shared.deviceSwitches(shared.defaultSharedSettings(), "x").kinds, badge: fake.badge } }
          : {},
      },
      perBackend: fake.backends.map((b) => ({
        backend: b.backend,
        settings: fake.settings[b.backend.base] ?? null,
        reach: fake.reach[b.backend.base] ?? "ok",
        reload: async () => {},
      })),
      save: async () => {},
    }),
  };
});
vi.mock("./projectFilterContext", () => ({
  useProjectFilter: () => ({
    groups: fake.backends.map((b) => ({
      backend: b.backend,
      projects: [{ id: `${b.backend.label}-1` }, { id: `${b.backend.label}-2` }],
    })),
    isShown: (id: string) => !Object.values(fake.hidden).flat().includes(id),
  }),
}));
vi.mock("../api/client", () => ({ apiFor: (backend: Backend) => ({ setHiddenProjects: (id: string, h: string[]) => hidden(backend.label, id, h) }) }));

import { AppBadgeStartup } from "./appBadge";

const response = (label: string | null, devices: string[] = ["me"]): SettingsResponse => ({
  shared: defaultSharedSettings(),
  devices: devices.map((id) => ({ id }) as SettingsResponse["devices"][number]),
  key: { publicKey: "k", since: null },
  label,
});

let store: Map<string, string>;
let setAppBadge: ReturnType<typeof vi.fn>;
let clearAppBadge: ReturnType<typeof vi.fn>;

const mounted = () => render(<AppBadgeStartup />);
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const stored = () => (store.has("/badge") ? JSON.parse(store.get("/badge")!) : null);

beforeEach(() => {
  Object.assign(fake, {
    touch: true,
    pushState: "on",
    deviceId: "me",
    badge: true,
    enabled: true,
    backends: [{ backend: MAC, answered: true, reach: "ok" }],
    counts: { [MAC.base]: 3 },
    chats: {},
    settings: { [MAC.base]: response(null) },
    reach: {},
    hidden: {},
  });
  hidden.mockReset();
  hidden.mockResolvedValue({ ok: true });
  store = new Map();
  setAppBadge = vi.fn(async () => {});
  clearAppBadge = vi.fn(async () => {});
  Object.assign(navigator, { setAppBadge, clearAppBadge });
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async (k: string) => (store.has(k) ? new Response(store.get(k)!) : undefined),
      put: async (k: string, r: Response) => void store.set(k, await r.text()),
    }),
    delete: async () => {
      store.clear();
      return true;
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (navigator as { setAppBadge?: unknown }).setAppBadge;
  delete (navigator as { clearAppBadge?: unknown }).clearAppBadge;
});

describe("when it does nothing", () => {
  it("outside the touch app", async () => {
    fake.touch = false;
    mounted();
    await flush();
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(hidden).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });
  it("when push isn't on", async () => {
    fake.pushState = "ask";
    mounted();
    await flush();
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(clearAppBadge).not.toHaveBeenCalled();
    expect(hidden).not.toHaveBeenCalled();
  });
  it("without setAppBadge", async () => {
    delete (navigator as { setAppBadge?: unknown }).setAppBadge;
    mounted();
    await flush();
    expect(hidden).not.toHaveBeenCalled();
  });
});

describe("the badge", () => {
  it("is Home's count, with the map under the hive's own label, \"own\" without one", async () => {
    mounted();
    await flush();
    expect(setAppBadge).toHaveBeenLastCalledWith(3);
    expect(stored()).toEqual({ own: 3 });
  });

  it("counts a hive's waiting project chats with its cards", async () => {
    fake.chats = { [MAC.base]: 2 };
    mounted();
    await flush();
    expect(setAppBadge).toHaveBeenLastCalledWith(5);
    expect(stored()).toEqual({ own: 5 });
  });

  it("keys by the settings' label, not the page's", async () => {
    fake.settings[MAC.base] = response("studio-mac");
    mounted();
    await flush();
    expect(stored()).toEqual({ "studio-mac": 3 });
  });

  it("clears at 0", async () => {
    fake.counts[MAC.base] = 0;
    mounted();
    await flush();
    expect(clearAppBadge).toHaveBeenCalled();
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(stored()).toEqual({ own: 0 });
  });

  it("is cleared, with the map deleted, while Badge is off", async () => {
    store.set("/badge", JSON.stringify({ own: 9 }));
    fake.badge = false;
    mounted();
    await flush();
    expect(clearAppBadge).toHaveBeenCalled();
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it("keeps a still-loading hive's stored entry in the sum, and drops an unreachable one", async () => {
    store.set("/badge", JSON.stringify({ own: 1, studio: 4 }));
    fake.backends = [
      { backend: MAC, answered: true, reach: "ok" },
      { backend: STUDIO, answered: false, reach: "checking" },
    ];
    fake.settings[STUDIO.base] = response("studio");
    const view = mounted();
    await flush();
    expect(setAppBadge).toHaveBeenLastCalledWith(7);
    expect(stored()).toEqual({ own: 3, studio: 4 });

    fake.backends = [
      { backend: MAC, answered: true, reach: "ok" },
      { backend: STUDIO, answered: false, reach: "unreachable" },
    ];
    view.rerender(<AppBadgeStartup />);
    await flush();
    expect(setAppBadge).toHaveBeenLastCalledWith(3);
    expect(stored()).toEqual({ own: 3 });
  });

  it("drops the entry of a hive no longer in the list, once every listed hive's settings have loaded", async () => {
    store.set("/badge", JSON.stringify({ own: 1, gone: 4, studio: 2 }));
    fake.backends = [
      { backend: MAC, answered: true, reach: "ok" },
      { backend: STUDIO, answered: false, reach: "checking" },
    ];
    fake.settings[STUDIO.base] = null;
    const view = mounted();
    await flush();
    // Studio's label isn't known yet, so nothing can be told apart from a removed hive.
    expect(stored()).toEqual({ own: 3, gone: 4, studio: 2 });
    expect(setAppBadge).toHaveBeenLastCalledWith(9);

    fake.settings[STUDIO.base] = response("studio");
    view.rerender(<AppBadgeStartup />);
    await flush();
    expect(stored()).toEqual({ own: 3, studio: 2 });
    expect(setAppBadge).toHaveBeenLastCalledWith(5);
  });

  it("leaves everything untouched until a hive has answered", async () => {
    store.set("/badge", JSON.stringify({ own: 5 }));
    fake.backends = [{ backend: MAC, answered: false, reach: "checking" }];
    mounted();
    await flush();
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(stored()).toEqual({ own: 5 });
  });
});

describe("the filter report", () => {
  beforeEach(() => {
    fake.backends = [
      { backend: MAC, answered: true, reach: "ok" },
      { backend: STUDIO, answered: true, reach: "ok" },
    ];
    fake.settings = { [MAC.base]: response(null), [STUDIO.base]: response("studio") };
  });

  it("sends each hive only its own hidden ids, and again when the filter changes", async () => {
    fake.hidden = { [STUDIO.base]: ["studio-2"] };
    const view = mounted();
    await flush();
    expect(hidden).toHaveBeenCalledWith("mac", "me", []);
    expect(hidden).toHaveBeenCalledWith("studio", "me", ["studio-2"]);
    expect(hidden).toHaveBeenCalledTimes(2);
    fake.hidden = { [STUDIO.base]: ["studio-2"], [MAC.base]: ["mac-1"] };
    view.rerender(<AppBadgeStartup />);
    await flush();
    expect(hidden).toHaveBeenCalledTimes(3);
    expect(hidden).toHaveBeenLastCalledWith("mac", "me", ["mac-1"]);
  });

  it("waits for the device to be registered on a hive, then sends", async () => {
    fake.settings[STUDIO.base] = response("studio", []);
    const view = mounted();
    await flush();
    expect(hidden).toHaveBeenCalledTimes(1);
    fake.settings[STUDIO.base] = response("studio", ["me"]);
    view.rerender(<AppBadgeStartup />);
    await flush();
    expect(hidden).toHaveBeenCalledTimes(2);
    expect(hidden).toHaveBeenLastCalledWith("studio", "me", []);
  });

  it("sends again when a hive is reachable again", async () => {
    const view = mounted();
    await flush();
    expect(hidden).toHaveBeenCalledTimes(2);
    fake.reach[STUDIO.base] = "unreachable";
    view.rerender(<AppBadgeStartup />);
    await flush();
    fake.reach[STUDIO.base] = "ok";
    view.rerender(<AppBadgeStartup />);
    await flush();
    expect(hidden).toHaveBeenCalledTimes(3);
    expect(hidden).toHaveBeenLastCalledWith("studio", "me", []);
  });

  it("retries a failed send on the next trigger", async () => {
    hidden.mockRejectedValueOnce(new Error("down"));
    const view = mounted();
    await flush();
    expect(hidden).toHaveBeenCalledTimes(2);
    fake.hidden = { [MAC.base]: ["mac-2"] };
    view.rerender(<AppBadgeStartup />);
    await flush();
    // The first hive's send failed, so it goes again with the new filter; the second's didn't change.
    expect(hidden).toHaveBeenCalledTimes(3);
    expect(hidden).toHaveBeenLastCalledWith("mac", "me", ["mac-2"]);
  });
});
