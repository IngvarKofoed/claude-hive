import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

class FakeHttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let health: Mock<(signal?: AbortSignal) => Promise<unknown>>;
let open: (() => void)[];
let down: (() => void)[];
let failed: (() => void)[];

async function load(other: boolean) {
  vi.resetModules();
  open = [];
  down = [];
  failed = [];
  vi.doMock("../api/backend", () => ({
    BACKEND: other ? { kind: "other", name: "studio.t.ts.net", origin: "https://studio.t.ts.net" } : { kind: "own" },
  }));
  vi.doMock("../api/client", () => ({
    api: { health: (signal?: AbortSignal) => health(signal) },
    HttpError: FakeHttpError,
    onRequestFailed: (l: () => void) => void failed.push(l),
  }));
  vi.doMock("../api/events", () => ({
    onStreamOpen: (l: () => void) => void open.push(l),
    onStreamDown: (l: () => void) => void down.push(l),
  }));
  const mod = await import("./backendReach");
  return renderHook(() => mod.useBackendReach());
}

const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));

beforeEach(() => {
  vi.useFakeTimers();
  health = vi.fn<(signal?: AbortSignal) => Promise<unknown>>().mockResolvedValue({ status: "ok", version: "v1" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("../api/backend");
  vi.doUnmock("../api/client");
  vi.doUnmock("../api/events");
  vi.resetModules();
});

describe("backendReach", () => {
  it("reads nothing while the backend is the page's own", async () => {
    const { result } = await load(false);
    await flush();
    expect(result.current).toEqual({ reach: "ok", version: null });
    expect(health).not.toHaveBeenCalled();
    expect(open).toHaveLength(0);
  });

  it("is checking until the health read answers, then ok with the version", async () => {
    let answer!: (v: unknown) => void;
    health.mockReturnValue(new Promise((r) => (answer = r)));
    const { result } = await load(true);
    expect(result.current).toEqual({ reach: "checking", version: null });
    answer({ status: "ok", version: "v7" });
    await flush();
    expect(result.current).toEqual({ reach: "ok", version: "v7" });
  });

  it("is unreachable when the health read fails without an answer", async () => {
    health.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = await load(true);
    await flush();
    expect(result.current.reach).toBe("unreachable");
  });

  it("takes an HTTP error status for an answer", async () => {
    health.mockRejectedValue(new FakeHttpError("nope", 404));
    const { result } = await load(true);
    await flush();
    expect(result.current).toEqual({ reach: "ok", version: null });
  });

  it("aborts a health read that takes 10 s, which makes it unreachable", async () => {
    health.mockImplementation(
      (signal?: AbortSignal) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const { result } = await load(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(result.current.reach).toBe("unreachable");
  });

  it("is unreachable once the stream hasn't been open for 10 s, and ok again on an open", async () => {
    const { result } = await load(true);
    await flush();
    expect(result.current.reach).toBe("ok");
    act(() => open[0]!());
    await flush();
    act(() => down[0]!());
    await act(async () => void (await vi.advanceTimersByTimeAsync(9_000)));
    expect(result.current.reach).toBe("ok");
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)));
    expect(result.current.reach).toBe("unreachable");
    act(() => open[0]!());
    await flush();
    expect(result.current.reach).toBe("ok");
    // One at load, one on each open.
    expect(health).toHaveBeenCalledTimes(3);
  });

  it("counts the first 10 s from load, until the first open", async () => {
    const { result } = await load(true);
    await flush();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_500)));
    expect(result.current.reach).toBe("unreachable");
  });

  it("starts a health read on a failed request, and that alone changes nothing", async () => {
    const { result } = await load(true);
    await flush();
    act(() => open[0]!());
    await flush();
    expect(health).toHaveBeenCalledTimes(2);
    act(() => failed[0]!());
    await flush();
    expect(health).toHaveBeenCalledTimes(3);
    expect(result.current).toEqual({ reach: "ok", version: "v1" });
  });

  it("keeps one health read in flight at a time", async () => {
    health.mockReturnValue(new Promise(() => {}));
    await load(true);
    act(() => failed[0]!());
    act(() => failed[0]!());
    expect(health).toHaveBeenCalledTimes(1);
  });
});
