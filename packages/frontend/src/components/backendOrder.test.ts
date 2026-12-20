import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ORDER_KEY, saveOrder } from "../api/backend";
import { LAPTOP, MAC, STUDIO, installBackends } from "./backendFixtures";
import { useOrderedBackends } from "./backendOrder";

afterEach(() => localStorage.clear());

describe("useOrderedBackends", () => {
  it("is the list's order with nothing kept, the same array on every render", () => {
    installBackends([MAC, STUDIO, LAPTOP]);
    const { result, rerender } = renderHook(() => useOrderedBackends());
    const first = result.current;
    expect(first).toEqual([MAC, STUDIO, LAPTOP]);
    rerender();
    expect(result.current).toBe(first);
  });

  it("follows a saveOrder at once", () => {
    installBackends([MAC, STUDIO, LAPTOP]);
    const { result } = renderHook(() => useOrderedBackends());
    act(() => saveOrder([LAPTOP.name!, MAC.name!, STUDIO.name!]));
    expect(result.current).toEqual([LAPTOP, MAC, STUDIO]);
  });

  it("follows another tab's move through the storage event", () => {
    installBackends([MAC, STUDIO]);
    const { result } = renderHook(() => useOrderedBackends());
    act(() => {
      localStorage.setItem(ORDER_KEY, JSON.stringify([STUDIO.name, MAC.name]));
      window.dispatchEvent(new StorageEvent("storage", { key: ORDER_KEY }));
    });
    expect(result.current).toEqual([STUDIO, MAC]);
  });

  it("starts from the kept order on a fresh mount", () => {
    installBackends([MAC, STUDIO]);
    localStorage.setItem(ORDER_KEY, JSON.stringify([STUDIO.name, MAC.name]));
    const { result } = renderHook(() => useOrderedBackends());
    expect(result.current).toEqual([STUDIO, MAC]);
  });
});
