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
let opens: Map<string, (() => void)[]>;
let downs: Map<string, (() => void)[]>;
let failed: ((backend: unknown) => void)[];

const OWN = { label: "mac", name: "mac.t.ts.net", origin: "https://mac.t.ts.net", base: "/api", own: true };
const STUDIO = { label: "studio", name: "studio.t.ts.net", origin: "https://studio.t.ts.net", base: "https://studio.t.ts.net/api", own: false };

/** studio's stream listeners, which the tests drive; the page's own answers v1 throughout. */
const open = () => opens.get(STUDIO.base)!;
const down = () => downs.get(STUDIO.base)!;

const push = (map: Map<string, (() => void)[]>, base: string, l: () => void) => {
  map.set(base, [...(map.get(base) ?? []), l]);
  return () => {};
};

async function load(two: boolean) {
  vi.resetModules();
  opens = new Map();
  downs = new Map();
  failed = [];
  const list = two ? [OWN, STUDIO] : [{ ...OWN, label: null, name: null }];
  // The real module but for the list, so the display order (components/backendOrder.ts) works on it.
  vi.doMock("../api/backend", async () => ({
    ...(await vi.importActual<typeof import("../api/backend")>("../api/backend")),
    BACKENDS: list,
  }));
  vi.doMock("../api/client", () => ({
    apiFor: (b: { own: boolean }) => ({
      health: (signal?: AbortSignal) => (b.own ? Promise.resolve({ status: "ok", version: "v1", startedAt: "2026-12-20T10:00:00.000Z" }) : health(signal)),
    }),
    HttpError: FakeHttpError,
    onRequestFailed: (l: (backend: unknown) => void) => void failed.push(l),
  }));
  vi.doMock("../api/events", () => ({
    onStreamOpen: (l: () => void, b: { base: string }) => push(opens, b.base, l),
    onStreamDown: (l: () => void, b: { base: string }) => push(downs, b.base, l),
  }));
  const mod = await import("./backendReach");
  const hook = renderHook(() => mod.useBackendReach(two ? STUDIO : list[0]!));
  return { ...hook, mod };
}

const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));

beforeEach(() => {
  vi.useFakeTimers();
  health = vi.fn<(signal?: AbortSignal) => Promise<unknown>>().mockResolvedValue({ status: "ok", version: "v1", startedAt: "2026-12-20T10:00:00.000Z" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("../api/backend");
  vi.doUnmock("../api/client");
  vi.doUnmock("../api/events");
  vi.resetModules();
});

describe("backendReach", () => {
  it("reads nothing on a page with only its own backend", async () => {
    const { result, mod } = await load(false);
    await flush();
    expect(result.current).toEqual({ reach: "ok", version: null });
    expect(health).not.toHaveBeenCalled();
    expect(opens.size).toBe(0);
    expect(renderHook(() => mod.useEveryReach()).result.current.map((e) => e.reach)).toEqual([{ reach: "ok", version: null }]);
  });

  it("checks every backend, the page's own too, while the page has more than one", async () => {
    const { mod } = await load(true);
    await flush();
    expect([...opens.keys()]).toEqual(["/api", STUDIO.base]);
    const every = renderHook(() => mod.useEveryReach()).result.current;
    expect(every.map((e) => [e.backend.base, e.reach])).toEqual([
      ["/api", { reach: "ok", version: "v1" }],
      [STUDIO.base, { reach: "ok", version: "v1" }],
    ]);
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
    act(() => open()[0]!());
    await flush();
    act(() => down()[0]!());
    await act(async () => void (await vi.advanceTimersByTimeAsync(9_000)));
    expect(result.current.reach).toBe("ok");
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)));
    expect(result.current.reach).toBe("unreachable");
    act(() => open()[0]!());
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
    act(() => open()[0]!());
    await flush();
    expect(health).toHaveBeenCalledTimes(2);
    act(() => failed[0]!(STUDIO));
    await flush();
    expect(health).toHaveBeenCalledTimes(3);
    expect(result.current).toEqual({ reach: "ok", version: "v1" });
  });

  it("keeps one health read in flight at a time", async () => {
    health.mockReturnValue(new Promise(() => {}));
    await load(true);
    act(() => failed[0]!(STUDIO));
    act(() => failed[0]!(STUDIO));
    expect(health).toHaveBeenCalledTimes(1);
  });
});
