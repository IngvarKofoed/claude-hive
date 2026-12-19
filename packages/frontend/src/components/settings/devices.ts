import type { DeviceStatus, SharedNotifySettings } from "@hive/shared";
import type { Backend } from "../../api/backend";
import type { BackendNotifySettings } from "../notifySettings";

/** One device as the reachable backends hold it: the oldest holder's name, and what each backend says about it. */
export interface MergedDevice {
  id: string;
  name: string;
  /** The earliest `since` among the holders (ISO). */
  since: string;
  holders: { backend: Backend; status: DeviceStatus }[];
}

/**
 * Every device the reachable backends hold, merged by id, oldest first, without the ids in `removed`. Pure.
 */
export function mergeDevices(perBackend: readonly BackendNotifySettings[], shared: Pick<SharedNotifySettings, "removed"> | null): MergedDevice[] {
  const removed = new Set(shared?.removed ?? []);
  const byId = new Map<string, MergedDevice>();
  for (const { backend, settings } of perBackend) {
    if (!settings) continue;
    for (const status of settings.devices) {
      if (removed.has(status.id)) continue;
      const found = byId.get(status.id);
      if (!found) {
        byId.set(status.id, { id: status.id, name: status.name, since: status.since, holders: [{ backend, status }] });
        continue;
      }
      found.holders.push({ backend, status });
      if (Date.parse(status.since) < Date.parse(found.since)) {
        found.since = status.since;
        found.name = status.name;
      }
    }
  }
  return [...byId.values()].sort((a, b) => Date.parse(a.since) - Date.parse(b.since) || a.id.localeCompare(b.id));
}
