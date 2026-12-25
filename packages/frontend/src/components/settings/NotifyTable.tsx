import { useState, type ReactNode } from "react";
import { NOTIFY_KINDS, deviceSwitches, type ProjectSummary } from "@hive/shared";
import type { Backend } from "../../api/backend";
import { apiFor } from "../../api/client";
import { useBackendNames } from "../backendNames";
import { thisDevice } from "../push";
import { useSharedNotifySettings } from "../notifySettings";
import { Panel } from "../ui/Panel";
import { ProjectMark } from "../ui/ProjectMark";
import { Switch } from "../ui/Switch";
import { mergeDevices } from "./devices";
import styles from "./NotifyTable.module.css";

const BADGE_ONLY_APP = "Only the iPhone or iPad app shows a badge.";

/** One backend's projects, as Settings loaded them. */
export interface ProjectsOf {
  backend: Backend;
  projects: ProjectSummary[];
  error: string | null;
}

interface Props {
  className?: string;
  /** Every backend's projects, in list order. */
  projectsOf: ProjectsOf[];
  /** A project as a switch's save answered it, on its own backend. */
  onProject: (backend: Backend, project: ProjectSummary) => void;
}

/**
 * Settings' What to notify about (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md): a column per
 * device, with Send notifications, the seven kinds, and every backend's projects, each switch saved for its device.
 */
export function NotifyTable({ className, projectsOf, onProject }: Props) {
  const { shared, perBackend, save } = useSharedNotifySettings();
  const { nameOf } = useBackendNames();
  const devices = mergeDevices(perBackend, shared);
  const mine = thisDevice()?.id ?? null;
  // A switch you just flipped shows its new state while the save runs; a failure puts the stored one back.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  if (!shared) return null;

  if (devices.length === 0)
    return (
      <Panel level={3} title="What to notify about" className={className}>
        <p className={styles.note}>
          No device yet. Turn on notifications on a device first, and its switches show here, one column for each device.
        </p>
      </Panel>
    );

  async function run(key: string, value: boolean, action: () => Promise<void>) {
    setPending((prev) => ({ ...prev, [key]: value }));
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the setting.");
    } finally {
      setPending((prev) => {
        const { [key]: _gone, ...rest } = prev;
        return rest;
      });
    }
  }

  const shown = (key: string, stored: boolean) => pending[key] ?? stored;
  const several = projectsOf.length > 1;
  const span = devices.length + 1;

  const cell = (deviceId: string, name: string, key: string, stored: boolean, disabled: boolean, action: (v: boolean) => Promise<void>, title?: string): ReactNode => (
    <td key={deviceId} className={styles.switchCell} data-off={disabled || undefined} title={title}>
      <Switch
        labelHidden
        className={styles.switch}
        label={name}
        checked={shown(key, stored)}
        disabled={disabled}
        onChange={(v) => void run(key, v, () => action(v))}
      />
    </td>
  );

  return (
    <Panel level={3} title="What to notify about" className={className}>
      <p className={styles.note}>Each device has its own switches. A new project starts on for every device.</p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th />
            {devices.map((device) => (
              <th key={device.id} scope="col">
                <span className={styles.deviceName}>{device.name}</span>
                {device.id === mine ? <span className={styles.mine}>this device</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className={styles.rowHead}>
              <span className={styles.label}>Send notifications</span>
              <span className={styles.description}>
                Off sends nothing to that device, whatever the switches below say.
              </span>
            </th>
            {devices.map((device) =>
              cell(device.id, `Send notifications to ${device.name}`, `${device.id}:enabled`, deviceSwitches(shared, device.id).enabled, false, (v) =>
                save({ device: device.id, enabled: v }),
              ),
            )}
          </tr>
        </tbody>
        {/* Each section is a row group under its own header row, so a screen reader names the group. */}
        <tbody>
          <tr>
            <th scope="rowgroup" colSpan={span} className={styles.section}>
              Kinds
            </th>
          </tr>
          {NOTIFY_KINDS.map((kind) => (
            <tr key={kind.id}>
              <th scope="row" className={styles.rowHead}>
                <span className={styles.label}>{kind.label}</span>
                <span className={styles.description}>{kind.description}</span>
              </th>
              {devices.map((device) => {
                const mineSwitches = deviceSwitches(shared, device.id);
                return cell(
                  device.id,
                  `${kind.label} on ${device.name}`,
                  `${device.id}:kind:${kind.id}`,
                  mineSwitches.kinds[kind.id],
                  !mineSwitches.enabled,
                  (v) => save({ device: device.id, kind: kind.id, on: v }),
                );
              })}
            </tr>
          ))}
        </tbody>
        <tbody>
          <tr>
            <th scope="row" className={styles.rowHead}>
              <span className={styles.label}>Badge</span>
              <span className={styles.description}>Home's count on the app's icon.</span>
            </th>
            {devices.map((device) => {
              const mineSwitches = deviceSwitches(shared, device.id);
              const status = device.holders[0]?.status;
              const shows = status?.kind === "push" && status.opens === "home";
              return cell(
                device.id,
                `Badge on ${device.name}`,
                `${device.id}:badge`,
                mineSwitches.badge,
                !shows || !mineSwitches.enabled,
                (v) => save({ device: device.id, badge: v }),
                shows ? undefined : BADGE_ONLY_APP,
              );
            })}
          </tr>
        </tbody>
        {projectsOf.map(({ backend, projects, error: loadError }) => (
          <tbody key={backend.base}>
            <tr>
              <th scope="rowgroup" colSpan={span} className={styles.section}>
                {several ? `Projects on ${nameOf(backend)}` : "Projects"}
              </th>
            </tr>
            {projects.map((project) => (
              <tr key={project.id}>
                <th scope="row" className={styles.rowHead}>
                  <span className={styles.project}>
                    <ProjectMark color={project.color} icon={project.icon} size="sm" boxed />
                    <span className={styles.label}>{project.name}</span>
                  </span>
                </th>
                {devices.map((device) =>
                  cell(
                    device.id,
                    `${project.name} on ${device.name}`,
                    `${device.id}:project:${backend.base}:${project.id}`,
                    !project.notifyOff.includes(device.id),
                    !deviceSwitches(shared, device.id).enabled,
                    async (v) => onProject(backend, await apiFor(backend).setProjectNotifyDevice(project.id, device.id, v)),
                  ),
                )}
              </tr>
            ))}
            {projects.length === 0 && !loadError ? (
              <tr>
                <td colSpan={span} className={styles.empty}>
                  No projects yet.
                </td>
              </tr>
            ) : null}
            {loadError ? (
              <tr>
                <td colSpan={span}>
                  <p className={styles.error} role="alert">
                    {loadError}
                  </p>
                </td>
              </tr>
            ) : null}
          </tbody>
        ))}
      </table>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Panel>
  );
}
