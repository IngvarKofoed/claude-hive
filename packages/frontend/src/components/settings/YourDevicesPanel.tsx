import { useState } from "react";
import type { Backend } from "../../api/backend";
import { apiFor } from "../../api/client";
import { ago } from "../ago";
import { useBackendNames } from "../backendNames";
import { ConfirmRow } from "../ConfirmRow";
import { forgetThisDevice, thisDevice, usePush } from "../push";
import { useSharedNotifySettings } from "../notifySettings";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { mergeDevices, type MergedDevice } from "./devices";
import styles from "./YourDevicesPanel.module.css";

interface Line {
  text: string;
  tone: "ok" | "bad" | "muted";
}

interface TestLine extends Line {
  key: string;
}

/** One backend's word on a device: ended, the failure, the last send, or nothing sent yet. */
function statusLine(device: MergedDevice["holders"][number]["status"] | undefined): Line {
  if (!device) return { text: "Not registered here", tone: "muted" };
  if (device.ended) return { text: `Ended ${ago(device.ended.at, Date.now())}: ${device.ended.message}`, tone: "bad" };
  if (device.lastFailure)
    return { text: `The last send failed ${ago(device.lastFailure.at, Date.now())}: ${device.lastFailure.message}`, tone: "bad" };
  if (device.lastSentAt) return { text: `Last sent ${ago(device.lastSentAt, Date.now())}`, tone: "ok" };
  return { text: "Nothing sent yet", tone: "muted" };
}

/**
 * Settings' Your devices (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md): every device the
 * reachable backends hold, oldest first, with one line per backend, a test notification from every backend that holds
 * it, and Remove.
 */
export function YourDevicesPanel({ className }: { className?: string }) {
  const { shared, perBackend, save } = useSharedNotifySettings();
  const push = usePush();
  const devices = mergeDevices(perBackend, shared);
  const several = perBackend.length > 1;
  const mine = thisDevice()?.id ?? push.deviceId;
  const [testing, setTesting] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, TestLine[]>>({});
  const [asking, setAsking] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { nameOf } = useBackendNames();
  const machine = (backend: Backend) => nameOf(backend);
  const prefix = (backend: Backend) => (several ? `${machine(backend)}: ` : "");

  async function test(device: MergedDevice) {
    setTesting(device.id);
    setTests((prev) => ({ ...prev, [device.id]: [] }));
    const lines = await Promise.all(
      device.holders.map(async ({ backend }): Promise<TestLine> => {
        const key = backend.base;
        try {
          const result = await apiFor(backend).testDevice(device.id);
          return result.ok
            ? { key, tone: "ok", text: `${prefix(backend)}Test notification sent.` }
            : { key, tone: "bad", text: `${prefix(backend)}${result.message}` };
        } catch (err) {
          return { key, tone: "bad", text: `${prefix(backend)}${err instanceof Error ? err.message : "Could not send the test."}` };
        }
      }),
    );
    setTests((prev) => ({ ...prev, [device.id]: lines }));
    setTesting(null);
  }

  async function remove(device: MergedDevice) {
    setRemoving(device.id);
    setErrors((prev) => ({ ...prev, [device.id]: "" }));
    const failed: string[] = [];
    await Promise.all(
      device.holders.map(async ({ backend }) => {
        try {
          await apiFor(backend).deleteDevice(device.id);
        } catch (err) {
          failed.push(`${prefix(backend)}${err instanceof Error ? err.message : "Could not remove it."}`);
        }
      }),
    );
    try {
      await save({ remove: device.id });
      if (device.id === mine) {
        await forgetThisDevice();
        await push.recheck();
      }
      setAsking(null);
    } catch (err) {
      failed.push(err instanceof Error ? err.message : "Could not save the removal.");
    }
    if (failed.length > 0) setErrors((prev) => ({ ...prev, [device.id]: failed.join(" ") }));
    setRemoving(null);
  }

  return (
    <Panel level={3} title="Your devices" className={className}>
      {devices.length === 0 ? (
        <p className={styles.muted}>
          No device yet. Turn on notifications on a device, and it shows here, on every hive that holds it.
        </p>
      ) : (
        <ul className={styles.list}>
          {devices.map((device) => (
            <li key={device.id} className={styles.device} aria-label={device.name}>
              <div className={styles.head}>
                <span className={styles.name}>{device.name}</span>
                {device.id === mine ? <Chip>This device</Chip> : null}
              </div>
              <ul className={styles.lines}>
                {perBackend.map(({ backend, settings }) => {
                  const line = settings
                    ? statusLine(device.holders.find((h) => h.backend.base === backend.base)?.status)
                    : ({ text: `Can't reach ${machine(backend)}.`, tone: "muted" } as Line);
                  return (
                    <li key={backend.base} className={styles.line} data-tone={line.tone}>
                      {several ? <span className={styles.machine}>{machine(backend)}</span> : null}
                      <span>{line.text}</span>
                    </li>
                  );
                })}
              </ul>
              {(tests[device.id] ?? []).length > 0 ? (
                <ul className={styles.lines}>
                  {tests[device.id]!.map((line) => (
                    <li key={line.key} className={styles.line} data-tone={line.tone} role={line.tone === "bad" ? "alert" : "status"}>
                      {line.text}
                    </li>
                  ))}
                </ul>
              ) : null}
              {errors[device.id] ? (
                <p className={styles.error} role="alert">
                  {errors[device.id]}
                </p>
              ) : null}
              {asking === device.id ? (
                <ConfirmRow
                  action={{
                    label: "Remove",
                    confirm:
                      device.id === mine
                        ? `Remove ${device.name}? This is the device you're on: it stops getting notifications, on every hive.`
                        : `Remove ${device.name}? It stops getting notifications, on every hive.`,
                  }}
                  busy={removing === device.id}
                  busyLabel="Removing…"
                  onConfirm={() => void remove(device)}
                  onCancel={() => setAsking(null)}
                />
              ) : (
                <div className={styles.actions}>
                  <Button compact disabled={testing === device.id} onClick={() => void test(device)}>
                    Send a test notification
                  </Button>
                  <Button compact variant="ghost" onClick={() => setAsking(device.id)}>
                    Remove
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
