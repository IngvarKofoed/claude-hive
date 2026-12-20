import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BackendInfo } from "@hive/shared";
import { api } from "../api/client";
import { LAPTOP, MAC, STUDIO, installBackends } from "./backendFixtures";
import {
  NAMES_KEY,
  noteBackendInfo,
  shownName,
  shownNames,
  startBackendNames,
  useBackendInfos,
  useBackendName,
  useBackendNames,
} from "./backendNames";

afterEach(() => {
  vi.restoreAllMocks();
});

const info = (name: string | null, label: string | null = null): BackendInfo => ({ name, label });

describe("shownName", () => {
  it("falls back from the name to the backend's label, the label it reported, then 'this hive'", () => {
    expect(shownName(STUDIO, info("Studio Mac", "studio"))).toBe("Studio Mac");
    expect(shownName(STUDIO, info(null, "studio"))).toBe("studio");
    expect(shownName(STUDIO, null)).toBe("studio");
    const localhost = { ...MAC, label: null, name: null };
    expect(shownName(localhost, info(null, "mac"))).toBe("mac");
    expect(shownName(localhost, null)).toBe("this hive");
  });
});

describe("shownNames", () => {
  it("puts each label after a name two hives share, compared without case", () => {
    const infos = new Map([
      [MAC, info("Studio Mac")],
      [STUDIO, info("studio mac")],
      [LAPTOP, info(null)],
    ]);
    const shown = shownNames([MAC, STUDIO, LAPTOP], (b) => infos.get(b) ?? null);
    expect(shown.get(MAC)).toBe("Studio Mac (mac)");
    expect(shown.get(STUDIO)).toBe("studio mac (studio)");
    expect(shown.get(LAPTOP)).toBe("laptop");
  });

  it("counts an unnamed hive's label as its name", () => {
    const shown = shownNames([MAC, STUDIO], (b) => (b === MAC ? info("Studio") : null));
    expect(shown.get(MAC)).toBe("Studio (mac)");
    expect(shown.get(STUDIO)).toBe("studio (studio)");
  });
});

describe("the names store", () => {
  it("reads nothing until the page starts it: a hook only reads what it holds", () => {
    installBackends([MAC, STUDIO]);
    const own = vi.spyOn(api, "backendInfo").mockResolvedValue(info("MacBook", "mac"));
    renderHook(() => useBackendNames());
    expect(own).not.toHaveBeenCalled();
  });

  it("reads GET /api/backend once started and again on stream open", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const own = vi.spyOn(api, "backendInfo").mockResolvedValue(info("MacBook", "mac"));
    fx.api(STUDIO).backendInfo.mockResolvedValue(info("Studio Mac", "studio"));
    const { result } = renderHook(() => useBackendNames());
    act(() => startBackendNames());
    act(() => startBackendNames());
    await waitFor(() => expect(result.current.nameOf(MAC)).toBe("MacBook"));
    expect(result.current.nameOf(STUDIO)).toBe("Studio Mac");
    expect(own).toHaveBeenCalledTimes(1);
    expect(fx.api(STUDIO).backendInfo).toHaveBeenCalledTimes(1);
    own.mockResolvedValue(info("Laptop-ish", "mac"));
    fx.open(MAC);
    await waitFor(() => expect(result.current.nameOf(MAC)).toBe("Laptop-ish"));
    expect(own).toHaveBeenCalledTimes(2);
  });

  it("applies backend.updated at once, and a null name brings the label back", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "backendInfo").mockResolvedValue(info(null, "mac"));
    const { result } = renderHook(() => useBackendName(STUDIO));
    act(() => startBackendNames());
    await waitFor(() => expect(fx.api(STUDIO).backendInfo).toHaveBeenCalled());
    fx.emit(STUDIO, { type: "backend.updated", backend: info("Build box", "studio") });
    expect(result.current).toBe("Build box");
    fx.emit(STUDIO, { type: "backend.updated", backend: info(null, "studio") });
    expect(result.current).toBe("studio");
  });

  it("changes nothing on a failed read", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "backendInfo").mockResolvedValue(info(null, "mac"));
    const { result } = renderHook(() => useBackendName(STUDIO));
    act(() => startBackendNames());
    fx.emit(STUDIO, { type: "backend.updated", backend: info("Studio Mac", "studio") });
    fx.api(STUDIO).backendInfo.mockRejectedValue(new Error("down"));
    fx.open(STUDIO);
    await act(async () => {});
    expect(result.current).toBe("Studio Mac");
  });

  it("keeps each hive's info in localStorage, and a fresh mount shows it before any read answers", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "backendInfo").mockResolvedValue(info(null, "mac"));
    fx.api(STUDIO).backendInfo.mockResolvedValue(info("Studio Mac", "studio"));
    const first = renderHook(() => useBackendName(STUDIO));
    act(() => startBackendNames());
    await waitFor(() => expect(first.result.current).toBe("Studio Mac"));
    expect(JSON.parse(localStorage.getItem(NAMES_KEY)!)).toMatchObject({ [STUDIO.origin]: info("Studio Mac", "studio") });
    first.unmount();

    // A reload: the store forgets everything but localStorage, and studio can't be reached.
    const kept = localStorage.getItem(NAMES_KEY)!;
    const fx2 = installBackends([MAC, STUDIO]);
    localStorage.setItem(NAMES_KEY, kept);
    fx2.setReach(STUDIO, "unreachable");
    vi.spyOn(api, "backendInfo").mockReturnValue(new Promise(() => {}));
    fx2.api(STUDIO).backendInfo.mockRejectedValue(new Error("unreachable"));
    const second = renderHook(() => useBackendName(STUDIO));
    expect(second.result.current).toBe("Studio Mac");
    act(() => startBackendNames());
    await act(async () => {});
    expect(second.result.current).toBe("Studio Mac");
  });

  it("names the label after a name two hives share, everywhere the lookup is used", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "backendInfo").mockResolvedValue(info(null, "mac"));
    fx.setName(MAC, "Studio Mac");
    fx.setName(STUDIO, "STUDIO MAC");
    const { result } = renderHook(() => ({ names: useBackendNames(), one: useBackendName(MAC) }));
    expect(result.current.names.nameOf(MAC)).toBe("Studio Mac (mac)");
    expect(result.current.names.nameOf(STUDIO)).toBe("STUDIO MAC (studio)");
    expect(result.current.one).toBe("Studio Mac (mac)");
  });

  it("gives Settings the raw info, and shows a rename's answer at once", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "backendInfo").mockResolvedValue(info(null, "mac"));
    const { result } = renderHook(() => useBackendInfos());
    act(() => startBackendNames());
    await waitFor(() => expect(result.current.infoOf(STUDIO)).toEqual(info(null, "studio")));
    act(() => noteBackendInfo(STUDIO, info("Studio Mac", "studio")));
    expect(result.current.infoOf(STUDIO)).toEqual(info("Studio Mac", "studio"));
    void fx;
  });
});
