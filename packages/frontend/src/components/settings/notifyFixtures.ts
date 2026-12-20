// Test builders for Settings' notification parts: a device a backend holds, one backend's settings answer, and the
// hook's value (components/notifySettings.tsx) the panels read through a vi.mock.
import { vi } from "vitest";
import { defaultSharedSettings, type DeviceStatus, type SettingsResponse, type SharedNotifySettings } from "@hive/shared";
import type { Backend } from "../../api/backend";
import type { SharedNotify } from "../notifySettings";

export function device(id: string, name: string, over: Partial<DeviceStatus> = {}): DeviceStatus {
  return {
    id,
    name,
    opens: "card",
    kind: "push",
    service: "google",
    since: "2026-12-01T10:00:00.000Z",
    ended: null,
    lastSentAt: null,
    lastFailure: null,
    ...over,
  };
}

export function response(devices: DeviceStatus[], shared: SharedNotifySettings = defaultSharedSettings(), label: string | null = null): SettingsResponse {
  return { shared, devices, key: { publicKey: "k", since: null }, label };
}

export function shared(over: Partial<SharedNotifySettings> = {}): SharedNotifySettings {
  return { ...defaultSharedSettings(), ...over };
}

/** The hook's value for the given backends' answers (null: not reachable), with a `save` spy. */
export function notify(entries: { backend: Backend; settings: SettingsResponse | null }[], set: SharedNotifySettingsOrNull = shared()) {
  const save = vi.fn(async () => {});
  const value: SharedNotify = {
    shared: set,
    perBackend: entries.map((entry) => ({ ...entry, reload: async () => {} })),
    save,
  };
  return { value, save };
}
type SharedNotifySettingsOrNull = SharedNotifySettings | null;
