import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent } from "@hive/shared";
import { ownBackend, saveOrder, type Backend } from "../api/backend";
import { api, type Api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { sliceOf, useEveryBackend } from "./everyBackend";

afterEach(() => vi.restoreAllMocks());

const deleted = (cardId: string): HiveEvent => ({ type: "card.deleted", cardId });

/** Reads each backend's bin, by its label, so a slice shows which backend it came from. */
function setup() {
  const fx = installBackends([MAC, STUDIO]);
  const own = vi.spyOn(api, "bin").mockResolvedValue([]);
  const studio = fx.api(STUDIO).bin.mockResolvedValue([]);
  const load = vi.fn((a: Api, b: Backend) => a.bin().then((list) => `${b.label}:${list.length}`));
  const hook = renderHook(() => useEveryBackend(load, (event) => event.type === "card.deleted"));
  return { fx, own, studio, load, ...hook };
}

describe("useEveryBackend", () => {
  it("gives a slice per backend in list order, each loaded at mount through its own API", async () => {
    const { result, own, studio } = setup();
    expect(result.current.map((s) => [s.backend.label, s.data, s.loaded])).toEqual([
      ["mac", null, false],
      ["studio", null, false],
    ]);
    await waitFor(() => expect(result.current.map((s) => s.data)).toEqual(["mac:0", "studio:0"]));
    expect(own).toHaveBeenCalledTimes(1);
    expect(studio).toHaveBeenCalledTimes(1);
  });

  it("returns the slices in the display order at once after a move, with no remount and no new load", async () => {
    const { result, own, studio } = setup();
    await waitFor(() => expect(result.current.map((s) => s.data)).toEqual(["mac:0", "studio:0"]));
    act(() => saveOrder([STUDIO.name!, MAC.name!]));
    expect(result.current.map((s) => s.data)).toEqual(["studio:0", "mac:0"]);
    expect(sliceOf(result.current, ownBackend())?.data).toBe("mac:0");
    expect(own).toHaveBeenCalledTimes(1);
    expect(studio).toHaveBeenCalledTimes(1);
    // Each slice still reloads its own backend.
    await act(() => result.current[0]!.reload());
    expect(studio).toHaveBeenCalledTimes(2);
    expect(own).toHaveBeenCalledTimes(1);
  });

  it("loads a slice again on its own backend's stream open and matching events only", async () => {
    const { result, fx, own, studio } = setup();
    await waitFor(() => expect(result.current[1]!.data).toBe("studio:0"));
    fx.open(STUDIO);
    fx.emit(STUDIO, deleted("c1"));
    fx.emit(STUDIO, { type: "settings.updated" } as unknown as HiveEvent);
    await waitFor(() => expect(studio).toHaveBeenCalledTimes(3));
    expect(own).toHaveBeenCalledTimes(1);
    fx.emit(MAC, deleted("c2"));
    await waitFor(() => expect(own).toHaveBeenCalledTimes(2));
    expect(studio).toHaveBeenCalledTimes(3);
  });

  it("lets the newest load win per backend", async () => {
    const { result, fx, studio } = setup();
    await waitFor(() => expect(result.current[1]!.data).toBe("studio:0"));
    let slow!: (v: never[]) => void;
    studio.mockReturnValueOnce(new Promise((r) => (slow = r)));
    studio.mockResolvedValueOnce([{} as never, {} as never]);
    fx.emit(STUDIO, deleted("c1"));
    fx.emit(STUDIO, deleted("c2"));
    await waitFor(() => expect(result.current[1]!.data).toBe("studio:2"));
    await act(async () => slow([]));
    expect(result.current[1]!.data).toBe("studio:2");
  });

  it("keeps a slice's last data while its backend can't be reached, with the error and the reach", async () => {
    const { result, fx, studio } = setup();
    await waitFor(() => expect(result.current[1]!.data).toBe("studio:0"));
    studio.mockRejectedValue(new TypeError("Failed to fetch"));
    fx.setReach(STUDIO, "unreachable");
    fx.open(STUDIO);
    await waitFor(() => expect(result.current[1]!.error).toBe("Failed to fetch"));
    expect(result.current[1]!.data).toBe("studio:0");
    expect(result.current[1]!.reach).toBe("unreachable");
    expect(result.current[0]!.reach).toBe("ok");
  });

  it("reload settles with the newest load, of that backend only", async () => {
    const { result, own, studio } = setup();
    await waitFor(() => expect(result.current[1]!.data).toBe("studio:0"));
    studio.mockResolvedValue([{} as never]);
    await act(() => result.current[1]!.reload());
    expect(result.current[1]!.data).toBe("studio:1");
    expect(own).toHaveBeenCalledTimes(1);
  });

  it("applies an event to a slice's data without a load", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "bin").mockResolvedValue([]);
    const studio = fx.api(STUDIO).bin.mockResolvedValue([]);
    const { result } = renderHook(() =>
      useEveryBackend(
        (a) => a.bin().then(() => [] as string[]),
        () => false,
        { apply: (data, event) => (event.type === "card.deleted" ? [...data, event.cardId] : data) },
      ),
    );
    await waitFor(() => expect(result.current[1]!.data).toEqual([]));
    fx.emit(STUDIO, deleted("c9"));
    expect(result.current[1]!.data).toEqual(["c9"]);
    expect(result.current[0]!.data).toEqual([]);
    expect(studio).toHaveBeenCalledTimes(1);
  });

  describe("settled", () => {
    it("is false at first and true once a load answers", async () => {
      const { result } = setup();
      expect(result.current.map((s) => s.settled)).toEqual([false, false]);
      await waitFor(() => expect(result.current.map((s) => s.settled)).toEqual([true, true]));
    });

    it("is true once a load rejects", async () => {
      const fx = installBackends([MAC, STUDIO]);
      vi.spyOn(api, "bin").mockRejectedValue(new TypeError("Failed to fetch"));
      fx.api(STUDIO).bin.mockReturnValue(new Promise(() => {}));
      const { result } = renderHook(() => useEveryBackend((a) => a.bin(), () => false));
      await waitFor(() => expect(result.current[0]!.settled).toBe(true));
      expect(result.current[1]!.settled).toBe(false);
    });

    it("is true once a load that never resolves reads unreachable, and stays true when it reads ok again", async () => {
      const fx = installBackends([MAC, STUDIO]);
      vi.spyOn(api, "bin").mockReturnValue(new Promise(() => {}));
      fx.api(STUDIO).bin.mockResolvedValue([]);
      const { result } = renderHook(() => useEveryBackend((a) => a.bin(), () => false));
      await waitFor(() => expect(result.current[1]!.settled).toBe(true));
      expect(result.current[0]!.settled).toBe(false);
      fx.setReach(MAC, "unreachable");
      expect(result.current[0]!.settled).toBe(true);
      fx.setReach(MAC, "ok");
      expect(result.current[0]!.settled).toBe(true);
      expect(result.current[0]!.loaded).toBe(false);
    });
  });
});
