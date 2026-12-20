import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { idleActive, onIdleChange, startIdle, stopIdle, useIdle, useIdleDetector } from "./idle";

class FakeDetector extends EventTarget {
  static all: FakeDetector[] = [];
  static grant: "granted" | "denied" = "granted";
  static requestPermission = vi.fn(async () => FakeDetector.grant);
  userState: "active" | "idle" | null = null;
  screenState: "locked" | "unlocked" | null = null;
  options: { threshold: number; signal?: AbortSignal } | null = null;
  constructor() {
    super();
    FakeDetector.all.push(this);
  }
  async start(options: { threshold: number; signal?: AbortSignal }) {
    this.options = options;
    this.userState = "active";
    this.screenState = "unlocked";
  }
  set(user: "active" | "idle", screen: "locked" | "unlocked") {
    this.userState = user;
    this.screenState = screen;
    this.dispatchEvent(new Event("change"));
  }
}

function permissions(state: string) {
  const status = Object.assign(new EventTarget(), { state });
  vi.stubGlobal("navigator", { ...navigator, permissions: { query: vi.fn(async () => status) } });
  return status;
}

beforeEach(() => {
  FakeDetector.all = [];
  FakeDetector.grant = "granted";
  vi.stubGlobal("IdleDetector", FakeDetector);
  (window as unknown as { IdleDetector: unknown }).IdleDetector = FakeDetector;
});
afterEach(() => {
  stopIdle();
  delete (window as unknown as { IdleDetector?: unknown }).IdleDetector;
  vi.unstubAllGlobals();
});

describe("the detector", () => {
  it("starts with the minutes as its threshold, never under 60 s", async () => {
    await startIdle(5);
    expect(FakeDetector.all[0]!.options!.threshold).toBe(300_000);
    await startIdle(1);
    expect(FakeDetector.all[1]!.options!.threshold).toBe(60_000);
  });

  it("restarts only when the threshold changes", async () => {
    await startIdle(3);
    await startIdle(3);
    expect(FakeDetector.all).toHaveLength(1);
    await startIdle(4);
    expect(FakeDetector.all).toHaveLength(2);
    expect(FakeDetector.all[0]!.options!.signal!.aborted).toBe(true);
  });

  it("starts nothing in a browser without IdleDetector", async () => {
    delete (window as unknown as { IdleDetector?: unknown }).IdleDetector;
    await startIdle(3);
    expect(FakeDetector.all).toHaveLength(0);
    expect(idleActive()).toBe(false);
  });

  it("is active only while the user is active and the screen unlocked, and reports each change", async () => {
    const heard = vi.fn();
    const off = onIdleChange(heard);
    expect(idleActive()).toBe(false);
    await startIdle(3);
    expect(idleActive()).toBe(true);
    heard.mockClear();
    FakeDetector.all[0]!.set("idle", "unlocked");
    expect(idleActive()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    FakeDetector.all[0]!.set("active", "locked");
    expect(idleActive()).toBe(false);
    FakeDetector.all[0]!.set("active", "unlocked");
    expect(idleActive()).toBe(true);
    off();
  });
});

describe("useIdleDetector", () => {
  it("starts when the permission is granted, and restarts when the minutes change", async () => {
    permissions("granted");
    const { rerender } = renderHook(({ m }) => useIdleDetector(m), { initialProps: { m: 3 } });
    await waitFor(() => expect(FakeDetector.all).toHaveLength(1));
    expect(FakeDetector.all[0]!.options!.threshold).toBe(180_000);
    rerender({ m: 10 });
    await waitFor(() => expect(FakeDetector.all).toHaveLength(2));
    expect(FakeDetector.all[1]!.options!.threshold).toBe(600_000);
  });

  it("starts nothing while the permission isn't granted", async () => {
    permissions("prompt");
    renderHook(() => useIdleDetector(3));
    await act(async () => {});
    expect(FakeDetector.all).toHaveLength(0);
  });
});

describe("useIdle", () => {
  it("reports the permission, and Allow asks and then starts the detector", async () => {
    permissions("prompt");
    const { result } = renderHook(() => useIdle());
    await waitFor(() => expect(result.current.permission).toBe("prompt"));
    expect(result.current.supported).toBe(true);
    await act(async () => result.current.allow());
    expect(FakeDetector.requestPermission).toHaveBeenCalled();
    expect(result.current.permission).toBe("granted");
    expect(FakeDetector.all).toHaveLength(1);
  });

  it("says denied when Chrome refuses", async () => {
    permissions("prompt");
    FakeDetector.grant = "denied";
    const { result } = renderHook(() => useIdle());
    await waitFor(() => expect(result.current.permission).toBe("prompt"));
    await act(async () => result.current.allow());
    expect(result.current.permission).toBe("denied");
    expect(FakeDetector.all).toHaveLength(0);
  });

  it("is unsupported without IdleDetector", () => {
    delete (window as unknown as { IdleDetector?: unknown }).IdleDetector;
    const { result } = renderHook(() => useIdle());
    expect(result.current).toMatchObject({ supported: false, permission: "unsupported" });
  });
});

describe("in the Mac app", () => {
  let activity: ((active: boolean) => void) | null;
  const off = vi.fn();
  const bridge = {
    setIdleMinutes: vi.fn(),
    onActivity: vi.fn((l: (active: boolean) => void) => {
      activity = l;
      return off;
    }),
  };
  beforeEach(() => {
    activity = null;
    bridge.setIdleMinutes.mockClear();
    off.mockClear();
    (window as unknown as { hiveDesktop: unknown }).hiveDesktop = bridge;
  });
  afterEach(() => {
    stopIdle();
    delete (window as unknown as { hiveDesktop?: unknown }).hiveDesktop;
  });

  it("gives macOS the minutes, never builds an IdleDetector, and follows the app's reports", async () => {
    const changes = vi.fn();
    const stop = onIdleChange(changes);
    await startIdle(5);
    await startIdle(5);
    expect(bridge.setIdleMinutes).toHaveBeenCalledTimes(1);
    expect(bridge.setIdleMinutes).toHaveBeenCalledWith(5);
    expect(FakeDetector.all).toHaveLength(0);
    expect(bridge.onActivity).toHaveBeenCalledTimes(1);
    expect(idleActive()).toBe(false);
    activity!(true);
    expect(idleActive()).toBe(true);
    activity!(false);
    expect(idleActive()).toBe(false);
    expect(changes).toHaveBeenCalledTimes(2);
    stop();
    await startIdle(7);
    expect(bridge.setIdleMinutes).toHaveBeenLastCalledWith(7);
  });

  it("stops listening on stopIdle", async () => {
    await startIdle(3);
    stopIdle();
    expect(off).toHaveBeenCalled();
  });

  it("reports the permission as app and starts at once", async () => {
    const { result } = renderHook(() => {
      useIdleDetector(4);
      return useIdle();
    });
    expect(result.current.permission).toBe("app");
    await waitFor(() => expect(bridge.setIdleMinutes).toHaveBeenCalledWith(4));
  });
});
