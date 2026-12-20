import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

const OWN = { label: "mac", name: "mac.t.ts.net", origin: "https://mac.t.ts.net", base: "/api", own: true };
const STUDIO = { label: "studio", name: "studio.t.ts.net", origin: "https://studio.t.ts.net", base: "https://studio.t.ts.net/api", own: false };

let health: Mock<(signal?: AbortSignal) => Promise<unknown>>;
let listeners: Map<string, ((e: unknown) => void)[]>;

async function load() {
  vi.resetModules();
  listeners = new Map();
  vi.doMock("../api/backend", () => ({ BACKENDS: [OWN, STUDIO], ownBackend: () => OWN }));
  vi.doMock("../api/client", () => ({ apiFor: () => ({ health: (s?: AbortSignal) => health(s) }) }));
  vi.doMock("../api/events", () => ({
    subscribe: (l: (e: unknown) => void, b: { base: string }) => {
      listeners.set(b.base, [...(listeners.get(b.base) ?? []), l]);
      return () => {};
    },
  }));
  const mod = await import("./hiveUpdates");
  const reload = vi.fn();
  mod.setReloadForTest(reload);
  return { mod, reload };
}

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  health = vi.fn<(signal?: AbortSignal) => Promise<unknown>>().mockResolvedValue({ startedAt: "t0" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("../api/backend");
  vi.doUnmock("../api/client");
  vi.doUnmock("../api/events");
  vi.resetModules();
});

describe("hiveUpdates", () => {
  it("is set by a hive.updating event, polls health every 2 s and stays set while startedAt is unchanged", async () => {
    const { mod } = await load();
    const hook = renderHook(() => mod.useEveryUpdating());
    mod.startHiveUpdates();
    act(() => listeners.get(STUDIO.base)![0]!({ type: "hive.updating", startedAt: "t0" }));
    expect(hook.result.current.map((e) => e.backend.base)).toEqual([STUDIO.base]);
    await tick(2000);
    await tick(2000);
    expect(health).toHaveBeenCalledTimes(2);
    expect(hook.result.current).toHaveLength(1);
    health.mockRejectedValue(new Error("down"));
    await tick(2000);
    expect(hook.result.current).toHaveLength(1);
  });

  it("clears on a new startedAt, and reloads only for the page's own hive", async () => {
    const { mod, reload } = await load();
    const own = renderHook(() => mod.useHiveUpdating(OWN));
    const studio = renderHook(() => mod.useHiveUpdating(STUDIO));
    act(() => mod.markUpdating(STUDIO, "t0"));
    health.mockResolvedValue({ startedAt: "t1" });
    await tick(2000);
    expect(studio.result.current).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    act(() => mod.markUpdating(OWN, "t0"));
    expect(own.result.current).toBe(true);
    await tick(2000);
    expect(own.result.current).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("clears anyway after five minutes, with no reload", async () => {
    const { mod, reload } = await load();
    const hook = renderHook(() => mod.useHiveUpdating(OWN));
    act(() => mod.markUpdating(OWN, "t0"));
    health.mockRejectedValue(new Error("down"));
    await tick(mod.UPDATE_WAIT_MS - 1);
    expect(hook.result.current).toBe(true);
    await tick(1);
    expect(hook.result.current).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
