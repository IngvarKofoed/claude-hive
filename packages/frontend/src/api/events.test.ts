import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  vi.stubGlobal("EventSource", FakeSource);
  vi.spyOn(document, "hasFocus").mockImplementation(() => front);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("event stream base", () => {
  it("opens at the other backend's /api/events?tab=, and says when it errors", async () => {
    vi.resetModules();
    vi.doMock("./backend", () => ({ API_BASE: "https://studio.tail4a2b.ts.net:4327/api", BACKEND: { kind: "other" } }));
    const client = await import("./client");
    vi.spyOn(client.api, "presence").mockResolvedValue(undefined);
    const events = await import("./events");
    const down = vi.fn();
    events.onStreamDown(down);
    expect(FakeSource.all[0]!.url).toBe(`https://studio.tail4a2b.ts.net:4327/api/events?tab=${encodeURIComponent(events.TAB_ID)}`);
    (FakeSource.all[0] as unknown as { onerror: () => void }).onerror();
    expect(down).toHaveBeenCalledTimes(1);
    vi.doUnmock("./backend");
    vi.resetModules();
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
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: true, app: false }, undefined);
    window.dispatchEvent(new Event("focus"));
    expect(presence).toHaveBeenCalledTimes(1);
    front = false;
    window.dispatchEvent(new Event("blur"));
    expect(presence).toHaveBeenCalledTimes(2);
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: false, app: false }, { keepalive: true });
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

  it("reports whether the page runs as the installed app", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(display-mode: standalone)" }));
    const { events, presence } = await load();
    events.subscribe(() => {});
    FakeSource.all[0]!.onopen!();
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: true, app: true }, undefined);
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
    expect(presence.mock.calls.at(-1)).toEqual([{ tab: events.TAB_ID, inFront: false, app: false }, { keepalive: true }]);
  });
});
