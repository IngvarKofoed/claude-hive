import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const idle = vi.hoisted(() => ({ active: true, listeners: new Set<() => void>() }));
vi.mock("../components/idle", () => ({
  idleActive: () => idle.active,
  onIdleChange: (listener: () => void) => {
    idle.listeners.add(listener);
    return () => idle.listeners.delete(listener);
  },
}));

class FakeSource {
  static all: FakeSource[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  constructor(public url: string) {
    FakeSource.all.push(this);
  }
}

let front = true;

async function load() {
  vi.resetModules();
  const client = await import("./client");
  const presence = vi.spyOn(client.api, "presence").mockResolvedValue(undefined);
  const events = await import("./events");
  return { events, presence };
}

beforeEach(() => {
  FakeSource.all = [];
  front = true;
  idle.active = true;
  idle.listeners.clear();
  localStorage.clear();
  vi.stubGlobal("EventSource", FakeSource);
  vi.spyOn(document, "hasFocus").mockImplementation(() => front);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const STUDIO = {
  label: "studio",
  name: "studio.tail4a2b.ts.net",
  origin: "https://studio.tail4a2b.ts.net:4327",
  base: "https://studio.tail4a2b.ts.net:4327/api",
  own: false,
};

/** A fresh module set with studio in the list after the page's own, each backend's presence spied. */
async function loadTwo() {
  vi.resetModules();
  const backend = await import("./backend");
  backend.BACKENDS.push(STUDIO);
  const client = await import("./client");
  const own = vi.spyOn(client.api, "presence").mockResolvedValue(undefined);
  const studio = vi.spyOn(client.apiFor(STUDIO), "presence").mockResolvedValue(undefined);
  const events = await import("./events");
  return { events, own, studio, backend };
}

describe("a stream per backend", () => {
  it("opens one EventSource per backend, each at its base with the same ?tab=, on its first listener", async () => {
    const { events } = await loadTwo();
    events.subscribe(() => {});
    events.subscribe(() => {});
    expect(FakeSource.all.map((s) => s.url)).toEqual([`/api/events?tab=${encodeURIComponent(events.TAB_ID)}`]);
    events.subscribe(() => {}, STUDIO);
    expect(FakeSource.all.map((s) => s.url)).toEqual([
      `/api/events?tab=${encodeURIComponent(events.TAB_ID)}`,
      `https://studio.tail4a2b.ts.net:4327/api/events?tab=${encodeURIComponent(events.TAB_ID)}`,
    ]);
  });

  it("gives a listener only its own backend's events, opens and errors", async () => {
    const { events } = await loadTwo();
    const own = vi.fn();
    const studio = vi.fn();
    const studioOpen = vi.fn();
    const studioDown = vi.fn();
    events.subscribe(own);
    events.subscribe(studio, STUDIO);
    events.onStreamOpen(studioOpen, STUDIO);
    events.onStreamDown(studioDown, STUDIO);
    const [ownSource, studioSource] = FakeSource.all as unknown as {
      onopen: () => void;
      onerror: () => void;
      onmessage: (m: { data: string }) => void;
    }[];
    studioSource!.onmessage({ data: JSON.stringify({ type: "card.deleted", cardId: "c1" }) });
    expect(studio).toHaveBeenCalledWith({ type: "card.deleted", cardId: "c1" });
    expect(own).not.toHaveBeenCalled();
    ownSource!.onopen();
    expect(studioOpen).not.toHaveBeenCalled();
    studioSource!.onopen();
    studioSource!.onerror();
    expect(studioOpen).toHaveBeenCalledTimes(1);
    expect(studioDown).toHaveBeenCalledTimes(1);
  });

  it("subscribeEvery hears every backend, with the backend", async () => {
    const { events, backend } = await loadTwo();
    const heard = vi.fn();
    const off = events.subscribeEvery(heard);
    events.emitEvent(STUDIO, { type: "card.deleted", cardId: "c2" });
    events.emitEvent(backend.ownBackend(), { type: "card.deleted", cardId: "c1" });
    expect(heard.mock.calls.map(([e, b]) => [(e as { cardId: string }).cardId, b.base])).toEqual([
      ["c2", STUDIO.base],
      ["c1", "/api"],
    ]);
    off();
    events.emitEvent(STUDIO, { type: "card.deleted", cardId: "c3" });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("posts presence to each backend as its stream opens, and every open one on a change", async () => {
    const { events, own, studio } = await loadTwo();
    events.subscribe(() => {});
    events.subscribe(() => {}, STUDIO);
    const [ownSource, studioSource] = FakeSource.all;
    ownSource!.onopen!();
    expect(own).toHaveBeenCalledTimes(1);
    expect(studio).not.toHaveBeenCalled();
    studioSource!.onopen!();
    expect(studio).toHaveBeenCalledTimes(1);
    expect(studio).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: true }, undefined);
    front = false;
    window.dispatchEvent(new Event("blur"));
    expect(own).toHaveBeenCalledTimes(2);
    expect(studio).toHaveBeenCalledTimes(2);
    expect(studio).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: false }, { keepalive: true });
  });
});

describe("event stream presence", () => {
  it("opens the stream with its tab id", async () => {
    const { events } = await load();
    events.subscribe(() => {});
    expect(FakeSource.all).toHaveLength(1);
    expect(FakeSource.all[0]!.url).toBe(`/api/events?tab=${encodeURIComponent(events.TAB_ID)}`);
  });

  it("posts presence on every open, and on a focus change only when the value changed", async () => {
    const { events, presence } = await load();
    events.subscribe(() => {});
    const source = FakeSource.all[0]!;
    source.onopen!();
    expect(presence).toHaveBeenCalledTimes(1);
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: true }, undefined);
    window.dispatchEvent(new Event("focus"));
    expect(presence).toHaveBeenCalledTimes(1);
    front = false;
    window.dispatchEvent(new Event("blur"));
    expect(presence).toHaveBeenCalledTimes(2);
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: false }, { keepalive: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(presence).toHaveBeenCalledTimes(2);
    source.onopen!();
    expect(presence).toHaveBeenCalledTimes(3);
  });

  it("swallows a failed post", async () => {
    const { events, presence } = await load();
    presence.mockRejectedValue(new Error("down"));
    events.subscribe(() => {});
    FakeSource.all[0]!.onopen!();
    await Promise.resolve();
    expect(presence).toHaveBeenCalled();
  });

  it("counts the installed app on a touch device as in front, with no idle detector", async () => {
    idle.active = false;
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q === "(display-mode: standalone)" || q === "(hover: none) and (pointer: coarse)",
    }));
    const { events, presence } = await load();
    events.subscribe(() => {});
    FakeSource.all[0]!.onopen!();
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: true }, undefined);
  });

  it("is not in front in a browser while the detector reads idle or locked, or without one", async () => {
    idle.active = false;
    const { events, presence } = await load();
    events.subscribe(() => {});
    FakeSource.all[0]!.onopen!();
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: false }, { keepalive: true });
  });

  it("an installed app that isn't on a touch device still needs the detector", async () => {
    idle.active = false;
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(display-mode: standalone)" }));
    const { events, presence } = await load();
    events.subscribe(() => {});
    FakeSource.all[0]!.onopen!();
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: false }, { keepalive: true });
  });

  it("posts at once when the idle detector changes, and carries the device id", async () => {
    localStorage.setItem("hive.pushDevice", JSON.stringify({ id: "dev-1", name: "Mac · Chrome" }));
    idle.active = false;
    const { events, presence } = await load();
    events.subscribe(() => {});
    FakeSource.all[0]!.onopen!();
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: false, device: "dev-1" }, { keepalive: true });
    idle.active = true;
    for (const l of idle.listeners) l();
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: true, device: "dev-1" }, undefined);
  });

  it("says it's in front again every 30 s, and stops when it goes hidden", async () => {
    vi.useFakeTimers();
    try {
      const { events, presence } = await load();
      events.subscribe(() => {});
      FakeSource.all[0]!.onopen!();
      expect(presence).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(30_000);
      expect(presence).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(30_000);
      expect(presence).toHaveBeenCalledTimes(3);
      front = false;
      window.dispatchEvent(new Event("blur"));
      expect(presence).toHaveBeenCalledTimes(4);
      vi.advanceTimersByTime(120_000);
      expect(presence).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends the report on going hidden with keepalive", async () => {
    const { events, presence } = await load();
    events.subscribe(() => {});
    FakeSource.all[0]!.onopen!();
    front = false;
    window.dispatchEvent(new Event("blur"));
    expect(presence.mock.calls.at(-1)).toEqual([{ tab: events.TAB_ID, inFront: false }, { keepalive: true }]);
  });
});
