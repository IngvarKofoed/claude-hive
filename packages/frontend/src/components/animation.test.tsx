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
  storeAnimation("empty");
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
  it("reads empty for a missing key, the old switch's on, an unknown value and a storage that throws", () => {
    expect(readAnimation()).toBe("empty");
    localStorage.setItem(ANIMATION_KEY, "on");
    expect(readAnimation()).toBe("empty");
    localStorage.setItem(ANIMATION_KEY, "maybe");
    expect(readAnimation()).toBe("empty");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readAnimation()).toBe("empty");
  });

  it("reads off, empty and always as themselves", () => {
    localStorage.setItem(ANIMATION_KEY, "off");
    expect(readAnimation()).toBe("off");
    localStorage.setItem(ANIMATION_KEY, "always");
    expect(readAnimation()).toBe("always");
    localStorage.setItem(ANIMATION_KEY, "empty");
    expect(readAnimation()).toBe("empty");
  });

  it("writes each choice under its own name, and swallows a storage that refuses", () => {
    storeAnimation("off");
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("off");
    storeAnimation("always");
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("always");
    storeAnimation("empty");
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("empty");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(() => storeAnimation("off")).not.toThrow();
  });

  it("keeps a choice storage refused for the rest of the visit, until a write storage takes", () => {
    blockStorage();
    storeAnimation("always");
    expect(readAnimation()).toBe("always");
    storeAnimation("off");
    expect(readAnimation()).toBe("off");
    storeAnimation("always");
    vi.restoreAllMocks();
    // Storage works again: the stored value counts once a write has gone through.
    localStorage.setItem(ANIMATION_KEY, "off");
    expect(readAnimation()).toBe("always");
    storeAnimation("empty");
    expect(localStorage.getItem(ANIMATION_KEY)).toBe("empty");
    expect(readAnimation()).toBe("empty");
    localStorage.setItem(ANIMATION_KEY, "off");
    expect(readAnimation()).toBe("off");
  });
});

describe("useAnimation", () => {
  function Probe() {
    const [choice, setChoice] = useAnimation();
    return (
      <div>
        <p data-testid="choice">{choice}</p>
        <button onClick={() => setChoice("off")}>off</button>
        <button onClick={() => setChoice("empty")}>empty</button>
        <button onClick={() => setChoice("always")}>always</button>
      </div>
    );
  }

  it("starts from the stored choice", () => {
    localStorage.setItem(ANIMATION_KEY, "off");
    const { unmount } = render(<Probe />);
    expect(screen.getByTestId("choice")).toHaveTextContent("off");
    unmount();
    localStorage.setItem(ANIMATION_KEY, "always");
    render(<Probe />);
    expect(screen.getByTestId("choice")).toHaveTextContent("always");
  });

  it("stores and shows each of the three values, and holds one for the visit when storage refuses", async () => {
    render(<Probe />);
    expect(screen.getByTestId("choice")).toHaveTextContent("empty");
    for (const choice of ["always", "off", "empty"] as const) {
      await userEvent.click(screen.getByRole("button", { name: choice }));
      expect(localStorage.getItem(ANIMATION_KEY)).toBe(choice);
      expect(screen.getByTestId("choice")).toHaveTextContent(choice);
    }
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await userEvent.click(screen.getByRole("button", { name: "always" }));
    expect(screen.getByTestId("choice")).toHaveTextContent("always");
  });

  it("keeps a choice storage refused on one page for the next page's hook (Settings, then Home)", async () => {
    blockStorage();
    const settings = render(<Probe />);
    await userEvent.click(screen.getByRole("button", { name: "always" }));
    expect(screen.getByTestId("choice")).toHaveTextContent("always");
    settings.unmount();
    render(<Probe />);
    expect(screen.getByTestId("choice")).toHaveTextContent("always");
  });

  it("follows storage events for its key and for a cleared storage, not for other keys", () => {
    render(<Probe />);
    localStorage.setItem(ANIMATION_KEY, "always");
    storageEvent("hive.theme");
    expect(screen.getByTestId("choice")).toHaveTextContent("empty");
    storageEvent(ANIMATION_KEY);
    expect(screen.getByTestId("choice")).toHaveTextContent("always");
    localStorage.setItem(ANIMATION_KEY, "off");
    storageEvent(ANIMATION_KEY);
    expect(screen.getByTestId("choice")).toHaveTextContent("off");
    localStorage.clear();
    storageEvent(null);
    expect(screen.getByTestId("choice")).toHaveTextContent("empty");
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
