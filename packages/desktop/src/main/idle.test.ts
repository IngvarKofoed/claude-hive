import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleWatcher } from "./idle.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  let state = "active";
  const listeners = new Map<string, () => void>();
  const powerMonitor = {
    getSystemIdleState: vi.fn(() => state),
    on: (e: string, l: () => void) => void listeners.set(e, l),
  };
  const send = vi.fn();
  const w = createIdleWatcher({ powerMonitor, send });
  return { w, powerMonitor, send, listeners, set: (s: string) => (state = s) };
}

describe("idle", () => {
  it("reads every 5 s with minutes*60 and sends only on change", () => {
    const { w, powerMonitor, send, set } = setup();
    w.start();
    w.setMinutes(2);
    expect(powerMonitor.getSystemIdleState).toHaveBeenLastCalledWith(120);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith(true);
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenCalledTimes(1);
    set("idle");
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenLastCalledWith(false);
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("answers every threshold the page sends with where you stand, so a reloaded page hears it at once", () => {
    const { w, send } = setup();
    w.start();
    w.setMinutes(3);
    w.setMinutes(3);
    expect(send.mock.calls).toEqual([[true], [true]]);
  });
  it("uses 3 minutes before a threshold is set", () => {
    const { w, powerMonitor } = setup();
    w.start();
    vi.advanceTimersByTime(5000);
    expect(powerMonitor.getSystemIdleState).toHaveBeenCalledWith(180);
  });
  it("reads on lock and unlock", () => {
    const { w, listeners, send, set } = setup();
    w.start();
    set("locked");
    listeners.get("lock-screen")!();
    expect(send).toHaveBeenLastCalledWith(false);
    set("active");
    listeners.get("unlock-screen")!();
    expect(send).toHaveBeenLastCalledWith(true);
  });
});
