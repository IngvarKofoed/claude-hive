import { deviceSwitches, type SharedNotifySettings } from "@hive/shared";
import type { BackendNotifySettings } from "./notifySettings";

/**
 * Notifications are on for a device, but something stops them: the ☰ button and Settings carry a warning mark. True
 * while any device whose Send notifications is on has a last failure, or an ended subscription, on any backend.
 */
export function cantReach(perBackend: readonly BackendNotifySettings[], shared: SharedNotifySettings | null): boolean {
  if (!shared) return false;
  return perBackend.some(({ settings }) =>
    (settings?.devices ?? []).some(
      (device) => deviceSwitches(shared, device.id).enabled && (device.lastFailure !== null || device.ended !== null),
    ),
  );
}
