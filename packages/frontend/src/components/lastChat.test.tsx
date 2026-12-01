import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAST_CHAT_KEY, readLastChats, rememberChat, useLastChat } from "./lastChat";

function storageEvent(key: string | null) {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
}

/** Forget a map storage refused in an earlier test: a write storage takes clears it. */
function forgetRefused() {
  rememberChat("forget", "forget");
  localStorage.clear();
}

function blockStorage() {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
}

const stored = () => JSON.parse(localStorage.getItem(LAST_CHAT_KEY) ?? "null");

beforeEach(() => {
  forgetRefused();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("readLastChats", () => {
  it("reads nothing for a missing key", () => {
    expect(readLastChats()).toEqual({});
  });

  it("reads nothing for invalid JSON, an array, or a map with a non-string value", () => {
    localStorage.setItem(LAST_CHAT_KEY, "{nope");
    expect(readLastChats()).toEqual({});
    localStorage.setItem(LAST_CHAT_KEY, '["a"]');
    expect(readLastChats()).toEqual({});
    localStorage.setItem(LAST_CHAT_KEY, "null");
    expect(readLastChats()).toEqual({});
    localStorage.setItem(LAST_CHAT_KEY, '{"p1":"a","p2":3}');
    expect(readLastChats()).toEqual({});
  });

  it("reads nothing from a storage that throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readLastChats()).toEqual({});
  });
});

describe("rememberChat", () => {
  it("sets one project's entry and keeps the others", () => {
    rememberChat("p1", "a");
    rememberChat("p2", "b");
    rememberChat("p1", "c");
    expect(stored()).toEqual({ p1: "c", p2: "b" });
  });

  it("writes nothing when the entry already holds that id", () => {
    rememberChat("p1", "a");
    const set = vi.spyOn(Storage.prototype, "setItem");
    rememberChat("p1", "a");
    expect(set).not.toHaveBeenCalled();
  });

  it("keeps a map storage refused for the rest of the visit, until a write storage takes", () => {
    blockStorage();
    rememberChat("p1", "a");
    expect(readLastChats()).toEqual({ p1: "a" });
    vi.restoreAllMocks();
    // Storage works again: the fallback still counts until a write has gone through.
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "z" }));
    expect(readLastChats()).toEqual({ p1: "a" });
    rememberChat("p1", "b");
    expect(stored()).toEqual({ p1: "b" });
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "z" }));
    expect(readLastChats()).toEqual({ p1: "z" });
  });
});

describe("useLastChat", () => {
  function Probe() {
    return <p data-testid="id">{useLastChat("p1") ?? "none"}</p>;
  }

  it("returns the project's entry on mount, and null for an unknown project", () => {
    rememberChat("p1", "a");
    const { result } = renderHook(() => useLastChat("p1"));
    expect(result.current).toBe("a");
    const other = renderHook(() => useLastChat("p9"));
    expect(other.result.current).toBeNull();
  });

  it("follows storage events for its key and for a cleared storage, not for other keys", () => {
    render(<Probe />);
    expect(screen.getByTestId("id")).toHaveTextContent("none");
    localStorage.setItem(LAST_CHAT_KEY, JSON.stringify({ p1: "b" }));
    storageEvent("hive.theme");
    expect(screen.getByTestId("id")).toHaveTextContent("none");
    storageEvent(LAST_CHAT_KEY);
    expect(screen.getByTestId("id")).toHaveTextContent("b");
    localStorage.clear();
    storageEvent(null);
    expect(screen.getByTestId("id")).toHaveTextContent("none");
  });

  it("keeps a map storage refused on one page for the next page's hook (chat page, then Board)", () => {
    blockStorage();
    rememberChat("p1", "a");
    const chatPage = render(<Probe />);
    chatPage.unmount();
    render(<Probe />);
    expect(screen.getByTestId("id")).toHaveTextContent("a");
  });

  it("stops listening when unmounted", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useLastChat("p1"));
    unmount();
    expect(remove).toHaveBeenCalledWith("storage", expect.any(Function));
  });
});
