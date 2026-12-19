import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinEntry } from "@hive/shared";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { useBinCount } from "./binCount";

afterEach(() => vi.restoreAllMocks());

const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ card: { id: `c${i}` } }) as BinEntry);

describe("useBinCount with several backends", () => {
  it("adds up every backend's bin and follows each one's bin.updated", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "bin").mockResolvedValue(entries(2));
    fx.api(STUDIO).bin.mockResolvedValue(entries(3));
    const { result } = renderHook(() => useBinCount());
    await waitFor(() => expect(result.current).toBe(5));
    fx.emit(STUDIO, { type: "bin.updated", count: 1 });
    expect(result.current).toBe(3);
    fx.emit(MAC, { type: "bin.updated", count: 0 });
    expect(result.current).toBe(1);
  });
});
