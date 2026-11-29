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
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: true });
    window.dispatchEvent(new Event("focus"));
    expect(presence).toHaveBeenCalledTimes(1);
    front = false;
    window.dispatchEvent(new Event("blur"));
    expect(presence).toHaveBeenCalledTimes(2);
    expect(presence).toHaveBeenLastCalledWith({ tab: events.TAB_ID, inFront: false });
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
});
