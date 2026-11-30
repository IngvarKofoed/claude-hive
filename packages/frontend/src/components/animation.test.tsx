import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANIMATION_KEY, readAnimation, storeAnimation, useAnimation, useReducedMotion } from "./animation";

const REDUCED = "(prefers-reduced-motion: reduce)";

/** A matchMedia whose reduced-motion query the test switches, firing its change listeners. */
function fakeMotion(reduced: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const query = {
    matches: reduced,
    media: REDUCED,
    addEventListener: (_type: string, l: (event: MediaQueryListEvent) => void) => listeners.add(l),
    removeEventListener: (_type: string, l: (event: MediaQueryListEvent) => void) => listeners.delete(l),
  };
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: vi.fn(() => query) });
  return {
    listeners,
    set(next: boolean) {
      query.matches = next;
      act(() => listeners.forEach((l) => l({ matches: next, media: REDUCED } as MediaQueryListEvent)));
    },
  };
}

function noSystem() {
  delete (window as { matchMedia?: unknown }).matchMedia;
}

function storageEvent(key: string | null) {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
}

/** Forget a choice storage refused in an earlier test: a write storage takes clears it. */
function forgetRefused() {
  storeAnimation(true);
  localStorage.clear();
}

/** A storage that refuses every read and write, as with blocked site data. */
function blockStorage() {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
}

beforeEach(() => {
  forgetRefused();
  noSystem();
});
afterEach(() => {
  vi.restoreAllMocks();
  noSystem();
});

describe("readAnimation and storeAnimation", () => {
  it("reads on for a missing key, an unknown value and a storage that throws", () => {
    expect(readAnimation()).toBe(true);
    localStorage.setItem(ANIMATION_KEY, "maybe");
    expect(readAnimation()).toBe(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readAnimation()).toBe(true);
  });

  it("reads off only for off", () => {
    localStorage.setItem(ANIMATION_KEY, "off");
    expect(readAnimation()).toBe(false);
    localStorage.setItem(ANIMATION_KEY, "on");
    expect(readAnimation()).toBe(true);
  });

  it("writes on or off, and swallows a storage that refuses", () => {
    storeAnimation(false);
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("off");
    storeAnimation(true);
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("on");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(() => storeAnimation(false)).not.toThrow();
  });

  it("keeps a choice storage refused for the rest of the visit, until a write storage takes", () => {
    blockStorage();
    storeAnimation(false);
    expect(readAnimation()).toBe(false);
    storeAnimation(true);
    expect(readAnimation()).toBe(true);
    storeAnimation(false);
    vi.restoreAllMocks();
    // Storage works again: the stored value counts once a write has gone through.
    localStorage.setItem(ANIMATION_KEY, "on");
    expect(readAnimation()).toBe(false);
    storeAnimation(true);
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("on");
    expect(readAnimation()).toBe(true);
    localStorage.setItem(ANIMATION_KEY, "off");
    expect(readAnimation()).toBe(false);
  });
});

describe("useAnimation", () => {
  function Probe() {
    const [on, setOn] = useAnimation();
    return (
      <div>
        <p data-testid="on">{on ? "on" : "off"}</p>
        <button onClick={() => setOn(!on)}>flip</button>
      </div>
    );
  }

  it("starts from the stored value", () => {
    localStorage.setItem(ANIMATION_KEY, "off");
    render(<Probe />);
    expect(screen.getByTestId("on")).toHaveTextContent("off");
  });

  it("stores the setter's value, and holds it for the visit when storage refuses", async () => {
    render(<Probe />);
    await userEvent.click(screen.getByText("flip"));
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("off");
    expect(screen.getByTestId("on")).toHaveTextContent("off");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await userEvent.click(screen.getByText("flip"));
    expect(screen.getByTestId("on")).toHaveTextContent("on");
  });

  it("keeps a choice storage refused on one page for the next page's hook (Settings, then Home)", async () => {
    blockStorage();
    const settings = render(<Probe />);
    await userEvent.click(screen.getByText("flip"));
    expect(screen.getByTestId("on")).toHaveTextContent("off");
    settings.unmount();
    render(<Probe />);
    expect(screen.getByTestId("on")).toHaveTextContent("off");
  });

  it("follows storage events for its key and for a cleared storage, not for other keys", () => {
    render(<Probe />);
    localStorage.setItem(ANIMATION_KEY, "off");
    storageEvent("hive.theme");
    expect(screen.getByTestId("on")).toHaveTextContent("on");
    storageEvent(ANIMATION_KEY);
    expect(screen.getByTestId("on")).toHaveTextContent("off");
    localStorage.clear();
    storageEvent(null);
    expect(screen.getByTestId("on")).toHaveTextContent("on");
  });

  it("stops listening when unmounted", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useAnimation());
    unmount();
    expect(remove).toHaveBeenCalledWith("storage", expect.any(Function));
  });
});

describe("useReducedMotion", () => {
  it("is false without matchMedia", () => {
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
  });

  it("starts from the query and follows its change events", () => {
    const motion = fakeMotion(true);
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(true);
    motion.set(false);
    expect(result.current).toBe(false);
    motion.set(true);
    expect(result.current).toBe(true);
  });

  it("removes its listener on unmount", () => {
    const motion = fakeMotion(false);
    const { unmount } = renderHook(() => useReducedMotion());
    expect(motion.listeners.size).toBe(1);
    unmount();
    expect(motion.listeners.size).toBe(0);
  });
});
