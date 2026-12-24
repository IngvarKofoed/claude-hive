import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MachineLoad } from "@hive/shared";
import type { Backend } from "../api/backend";

const usage = vi.hoisted(() => ({ list: [] as { backend: Backend; usage: unknown; reach: string }[] }));
vi.mock("./usage", () => ({ useEveryUsage: () => usage.list }));

import { api, HttpError } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { isFull, isStale, LOAD_POLL_MS, LOAD_UNSUPPORTED_RECHECK_MS, mergeReading, useMachineLoad, type StaleInput } from "./useMachineLoad";

const T0 = Date.parse("2026-12-23T10:00:00Z");
const load = (cpu: number | null, mem: number | null, over: Partial<MachineLoad> = {}): MachineLoad => ({
  cpuPercent: cpu,
  memPercent: mem,
  memTotalBytes: 32 * 1024 ** 3,
  readAt: new Date(T0).toISOString(),
  error: null,
  ...over,
});

describe("mergeReading", () => {
  it("takes a full answer and keeps the last good one for a null answer", () => {
    const a = load(10, 20);
    const b = load(30, 40);
    expect(mergeReading(a, b)).toBe(b);
    expect(mergeReading(a, load(null, null))).toBe(a);
    expect(mergeReading(a, load(5, null))).toBe(a);
    expect(mergeReading(null, load(null, null))).toBeNull();
    expect(isFull(load(1, 1))).toBe(true);
  });
});

describe("isStale", () => {
  const base: StaleInput = { unreachable: false, failed: false, lastSuccessAt: T0, error: null, reading: load(1, 1), now: T0 + 1000 };
  it("is fresh for a recent good read", () => expect(isStale(base)).toBe(false));
  it("is fresh before the first answer", () => expect(isStale({ ...base, lastSuccessAt: null, reading: null })).toBe(false));
  it("is stale when unreachable, failed or carrying an error", () => {
    expect(isStale({ ...base, unreachable: true })).toBe(true);
    expect(isStale({ ...base, failed: true })).toBe(true);
    expect(isStale({ ...base, error: "vm_stat timed out." })).toBe(true);
  });
  it("is stale after 15 s without a success, or with a read older than 15 s", () => {
    expect(isStale({ ...base, now: T0 + 15_001 })).toBe(true);
    expect(isStale({ ...base, now: T0 + 15_000 })).toBe(false);
    expect(isStale({ ...base, lastSuccessAt: T0 + 20_000, now: T0 + 20_500 })).toBe(true);
  });
});

describe("useMachineLoad", () => {
  let spy: ReturnType<typeof vi.spyOn>;
  let visibility = "visible";
  let bridgeListener: ((shown: boolean) => void) | null;

  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    installBackends([MAC, STUDIO]);
    usage.list = [{ backend: MAC, usage: {}, reach: "ok" }];
    spy = vi.spyOn(api, "load").mockImplementation(async () => load(42, 71, { readAt: new Date(Date.now()).toISOString() }));
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
    bridgeListener = null;
    delete (window as { hiveDesktop?: unknown }).hiveDesktop;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as { hiveDesktop?: unknown }).hiveDesktop;
  });

  const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const setVisible = (v: "visible" | "hidden") =>
    act(() => {
      visibility = v;
      document.dispatchEvent(new Event("visibilitychange"));
    });

  it("polls at once and every 5 s", async () => {
    const { result } = renderHook(() => useMachineLoad());
    await tick(0);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current.reading?.cpuPercent).toBe(42);
    expect(result.current.stale).toBe(false);
    await tick(LOAD_POLL_MS);
    expect(spy).toHaveBeenCalledTimes(2);
    await tick(LOAD_POLL_MS);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("shows dashes, not stale, before the first answer", () => {
    spy.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useMachineLoad());
    expect(result.current.reading).toBeNull();
    expect(result.current.stale).toBe(false);
    expect(result.current.hidden).toBe(false);
  });

  it("stops while the tab is hidden and polls once at once on coming back", async () => {
    renderHook(() => useMachineLoad());
    await tick(0);
    await setVisible("hidden");
    await tick(30_000);
    expect(spy).toHaveBeenCalledTimes(1);
    await setVisible("visible");
    await tick(0);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("stops while the Mac app's window is hidden, and polls at once when it is shown", async () => {
    (window as { hiveDesktop?: unknown }).hiveDesktop = {
      onWindowShown: (l: (shown: boolean) => void) => {
        bridgeListener = l;
        return () => {};
      },
    };
    renderHook(() => useMachineLoad());
    await tick(0);
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => bridgeListener!(false));
    await tick(30_000);
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => bridgeListener!(true));
    await tick(0);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("stops while the hive is unreachable and shows grey numbers", async () => {
    const { result, rerender } = renderHook(() => useMachineLoad());
    await tick(0);
    usage.list = [{ backend: MAC, usage: {}, reach: "unreachable" }];
    rerender();
    await tick(30_000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current.stale).toBe(true);
    expect(result.current.unreachable).toBe(true);
    expect(result.current.reading?.memPercent).toBe(71);
    usage.list = [{ backend: MAC, usage: {}, reach: "ok" }];
    rerender();
    await tick(0);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(result.current.stale).toBe(false);
  });

  it("follows the meter's backend and keeps each one's last numbers", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const studio = fx.api(STUDIO).load.mockResolvedValue(load(5, 6));
    const { result, rerender } = renderHook(() => useMachineLoad());
    await tick(0);
    expect(result.current.reading?.cpuPercent).toBe(42);
    usage.list = [{ backend: STUDIO, usage: {}, reach: "ok" }];
    studio.mockReturnValue(new Promise(() => {}));
    rerender();
    await tick(0);
    expect(studio).toHaveBeenCalledTimes(1);
    expect(result.current.backend.base).toBe(STUDIO.base);
    expect(result.current.reading).toBeNull();
    usage.list = [{ backend: MAC, usage: {}, reach: "ok" }];
    rerender();
    expect(result.current.reading?.cpuPercent).toBe(42);
  });

  it("keeps the last good reading for a null answer", async () => {
    const { result } = renderHook(() => useMachineLoad());
    await tick(0);
    spy.mockResolvedValue(load(null, null));
    await tick(LOAD_POLL_MS);
    expect(result.current.reading?.cpuPercent).toBe(42);
  });

  it("hides for a hive that answers 404", async () => {
    spy.mockRejectedValue(new HttpError("Not found", 404));
    const { result } = renderHook(() => useMachineLoad());
    await tick(0);
    expect(result.current.hidden).toBe(true);
    await tick(30_000);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("asks a 404 hive again every minute, and shows the readout once it answers", async () => {
    spy.mockRejectedValue(new HttpError("Not found", 404));
    const { result } = renderHook(() => useMachineLoad());
    await tick(0);
    await tick(LOAD_UNSUPPORTED_RECHECK_MS);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(result.current.hidden).toBe(true);
    spy.mockImplementation(async () => load(42, 71, { readAt: new Date(Date.now()).toISOString() }));
    await tick(LOAD_UNSUPPORTED_RECHECK_MS);
    expect(result.current.hidden).toBe(false);
    expect(result.current.reading?.cpuPercent).toBe(42);
    const calls = spy.mock.calls.length;
    await tick(LOAD_POLL_MS);
    expect(spy.mock.calls.length).toBe(calls + 1);
  });

  it("takes the window as shown with an old Mac app's bridge that has no onWindowShown", async () => {
    (window as { hiveDesktop?: unknown }).hiveDesktop = { setBadge: () => {}, onActivity: () => () => {} };
    const { result } = renderHook(() => useMachineLoad());
    await tick(0);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current.reading?.cpuPercent).toBe(42);
  });

  it("goes stale on an answer's error, a failed poll, and an old readAt", async () => {
    const { result } = renderHook(() => useMachineLoad());
    await tick(0);
    spy.mockResolvedValue(load(42, 71, { error: "vm_stat timed out." }));
    await tick(LOAD_POLL_MS);
    expect(result.current.stale).toBe(true);
    expect(result.current.error).toBe("vm_stat timed out.");
    spy.mockResolvedValue(load(42, 71, { readAt: new Date(Date.now() - 60_000).toISOString() }));
    await tick(LOAD_POLL_MS);
    expect(result.current.stale).toBe(true);
    spy.mockResolvedValue(load(43, 72, { readAt: new Date(Date.now()).toISOString() }));
    await tick(LOAD_POLL_MS);
    expect(result.current.stale).toBe(false);
    spy.mockRejectedValue(new Error("network"));
    await tick(LOAD_POLL_MS);
    expect(result.current.stale).toBe(true);
    expect(result.current.reading?.cpuPercent).toBe(43);
  });
});
