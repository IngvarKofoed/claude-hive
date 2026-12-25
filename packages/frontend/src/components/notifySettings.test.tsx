import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSharedSettings, type SettingsResponse, type SharedNotifySettings } from "@hive/shared";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { applyChange, NotifySettingsProvider, useSharedNotifySettings, type SharedNotify } from "./notifySettings";

const respond = (shared: SharedNotifySettings): SettingsResponse => ({
  shared,
  devices: [],
  key: { publicKey: "K", since: null },
  label: null,
});
const set = (savedAt: string | null, idleMinutes = 3): SharedNotifySettings => ({
  ...defaultSharedSettings(),
  savedAt,
  quiet: { on: true, idleMinutes },
});

let seen: SharedNotify | null = null;
function Probe() {
  seen = useSharedNotifySettings();
  return null;
}
const mount = () =>
  render(
    <NotifySettingsProvider>
      <Probe />
    </NotifySettingsProvider>,
  );

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  seen = null;
});

describe("applyChange", () => {
  it("starts a device that has no entry from every switch on", () => {
    const out = applyChange(defaultSharedSettings(), { device: "d1", kind: "stuck", on: false }, "T");
    expect(out.savedAt).toBe("T");
    expect(out.devices.d1!.enabled).toBe(true);
    expect(out.devices.d1!.kinds.stuck).toBe(false);
    expect(out.devices.d1!.kinds.ready).toBe(true);
  });
  it("keeps a kind the page doesn't know as stored when another switch changes", () => {
    const base = defaultSharedSettings();
    const stored = { enabled: true, kinds: { stuck: true, newer: false }, badge: true } as unknown as SharedNotifySettings["devices"][string];
    const set = { ...base, devices: { d1: stored } };
    const kinds = (change: Parameters<typeof applyChange>[1]) => applyChange(set, change, "T").devices.d1!.kinds;
    expect(kinds({ device: "d1", kind: "stuck", on: false })).toMatchObject({ stuck: false, newer: false, ready: true });
    expect(kinds({ device: "d1", badge: false })).toMatchObject({ newer: false });
    expect(kinds({ device: "d1", enabled: false })).toMatchObject({ newer: false });
  });
  it("applies a badge change to that one switch and stamps savedAt", () => {
    const out = applyChange(defaultSharedSettings(), { device: "d1", badge: false }, "T");
    expect(out.savedAt).toBe("T");
    expect(out.devices.d1!.badge).toBe(false);
    expect(out.devices.d1!.enabled).toBe(true);
    expect(out.devices.d1!.kinds.stuck).toBe(true);
  });
  it("applies quiet and texts partially", () => {
    const base = defaultSharedSettings();
    expect(applyChange(base, { quiet: { idleMinutes: 9 } }, "T").quiet).toEqual({ on: true, idleMinutes: 9 });
    expect(applyChange(base, { texts: { title: "X" } }, "T").texts).toEqual({ ...base.texts, title: "X" });
  });
  it("removes a device: adds its id to removed, newest 50, and drops its entry", () => {
    const base = { ...defaultSharedSettings(), removed: Array.from({ length: 50 }, (_, i) => `old${i}`) };
    const withDevice = applyChange(base, { device: "d1", enabled: false }, "T");
    const out = applyChange(withDevice, { remove: "d1" }, "T2");
    expect(out.devices.d1).toBeUndefined();
    expect(out.removed).toHaveLength(50);
    expect(out.removed.at(-1)).toBe("d1");
    expect(out.removed[0]).toBe("old1");
  });
});

describe("NotifySettingsProvider", () => {
  it("shows the newest set among the backends, a tie going to list order", async () => {
    installBackends([MAC, STUDIO]);
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "settings").mockResolvedValue(respond(set("2026-12-19T10:00:00.000Z", 3)));
    fx.api(STUDIO).settings.mockResolvedValue(respond(set("2026-12-19T10:00:00.000Z", 7)));
    vi.spyOn(api, "putSettings").mockResolvedValue(respond(set("2026-12-19T10:00:00.000Z", 3)));
    mount();
    await waitFor(() => expect(seen!.perBackend.every((b) => b.settings)).toBe(true));
    expect(seen!.shared!.quiet.idleMinutes).toBe(3);
  });

  it("save re-reads every backend and PUTs max(now, newest + 1 ms) everywhere", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
    const future = "2026-12-19T12:00:00.000Z";
    const own = vi.spyOn(api, "settings").mockResolvedValue(respond(set("2026-12-19T09:00:00.000Z")));
    fx.api(STUDIO).settings.mockResolvedValue(respond(set(future)));
    const putOwn = vi.spyOn(api, "putSettings").mockImplementation(async (s) => respond(s));
    fx.api(STUDIO).putSettings.mockImplementation(async (s) => respond(s));
    mount();
    await waitFor(() => expect(seen!.perBackend.every((b) => b.settings)).toBe(true));
    own.mockClear();
    putOwn.mockClear();
    fx.api(STUDIO).settings.mockClear();
    await act(async () => seen!.save({ quiet: { idleMinutes: 20 } }));
    expect(own).toHaveBeenCalledTimes(1);
    expect(fx.api(STUDIO).settings).toHaveBeenCalledTimes(1);
    const expected = new Date(Date.parse(future) + 1).toISOString();
    for (const put of [putOwn, fx.api(STUDIO).putSettings]) {
      expect(put).toHaveBeenCalledTimes(1);
      const sent = put.mock.calls[0]![0] as SharedNotifySettings;
      expect(sent.savedAt).toBe(expected);
      expect(sent.quiet.idleMinutes).toBe(20);
    }
  });

  it("stamps now when that is later than the newest set", async () => {
    installBackends([MAC]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
    vi.spyOn(api, "settings").mockResolvedValue(respond(set("2026-12-19T09:00:00.000Z")));
    const put = vi.spyOn(api, "putSettings").mockImplementation(async (s) => respond(s));
    mount();
    await waitFor(() => expect(seen!.shared).not.toBeNull());
    await act(async () => seen!.save({ texts: { title: "Hi" } }));
    expect((put.mock.calls[0]![0] as SharedNotifySettings).savedAt).toBe("2026-12-19T10:00:00.000Z");
  });

  it("rejects with words when no backend answers the re-read", async () => {
    installBackends([MAC]);
    const read = vi.spyOn(api, "settings").mockResolvedValue(respond(set("2026-12-19T09:00:00.000Z")));
    mount();
    await waitFor(() => expect(seen!.shared).not.toBeNull());
    read.mockRejectedValue(new Error("down"));
    await expect(seen!.save({ quiet: { on: false } })).rejects.toThrow(/No hive answered/);
  });

  it("rejects when no backend takes the PUT", async () => {
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond(set("2026-12-19T09:00:00.000Z")));
    vi.spyOn(api, "putSettings").mockRejectedValue(new Error("no"));
    mount();
    await waitFor(() => expect(seen!.shared).not.toBeNull());
    await expect(seen!.save({ quiet: { on: false } })).rejects.toThrow(/took/);
  });

  it("gives a stale slice the newest set, once", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const newest = set("2026-12-19T11:00:00.000Z", 9);
    vi.spyOn(api, "settings").mockResolvedValue(respond(set("2026-12-19T09:00:00.000Z")));
    fx.api(STUDIO).settings.mockResolvedValue(respond(newest));
    const putOwn = vi.spyOn(api, "putSettings").mockResolvedValue(respond(set("2026-12-19T09:00:00.000Z")));
    mount();
    await waitFor(() => expect(putOwn).toHaveBeenCalledWith(newest));
    // The backend refused it (answers its own set): no second try.
    await act(async () => {});
    expect(putOwn).toHaveBeenCalledTimes(1);
    expect(fx.api(STUDIO).putSettings).not.toHaveBeenCalled();
  });

  it("restamps two never-saved sets that differ and PUTs the stamped one everywhere", async () => {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "settings").mockResolvedValue(respond(set(null, 3)));
    fx.api(STUDIO).settings.mockResolvedValue(respond(set(null, 8)));
    const putOwn = vi.spyOn(api, "putSettings").mockImplementation(async (s) => respond(s));
    fx.api(STUDIO).putSettings.mockImplementation(async (s) => respond(s));
    mount();
    await waitFor(() => expect(putOwn).toHaveBeenCalled());
    await waitFor(() => expect(fx.api(STUDIO).putSettings).toHaveBeenCalled());
    const a = putOwn.mock.calls[0]![0] as SharedNotifySettings;
    const b = fx.api(STUDIO).putSettings.mock.calls[0]![0] as SharedNotifySettings;
    expect(a.savedAt).not.toBeNull();
    expect(b).toEqual(a);
    expect(a.quiet.idleMinutes).toBe(3);
  });

  it("follows settings.updated from a backend's stream", async () => {
    installBackends([MAC]);
    vi.spyOn(api, "settings").mockResolvedValue(respond(set("2026-12-19T09:00:00.000Z", 3)));
    const fx = installBackends([MAC]);
    mount();
    await waitFor(() => expect(seen!.shared).not.toBeNull());
    fx.emit(MAC, { type: "settings.updated", settings: respond(set("2026-12-19T09:30:00.000Z", 12)) });
    await waitFor(() => expect(seen!.shared!.quiet.idleMinutes).toBe(12));
  });
});
