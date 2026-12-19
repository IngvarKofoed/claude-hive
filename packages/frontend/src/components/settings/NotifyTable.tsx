import { useState, type ReactNode } from "react";
import {
  NOTIFY_KINDS,
  type NotificationSettingsPatch,
  type PhoneNotificationSettingsPatch,
  type ProjectSummary,
} from "@hive/shared";
import { useBackend } from "../backendScope";
import { useNotifySettings } from "../notifySettings";
import { Panel } from "../ui/Panel";
import { ProjectMark } from "../ui/ProjectMark";
import { Switch } from "../ui/Switch";
import styles from "./NotifyTable.module.css";

interface Props {
  className?: string;
  /** Settings' project list, kept current by its SSE events. */
  projects: ProjectSummary[];
  projectsError: string | null;
  /** A project as a switch's save answered it. */
  onProject: (project: ProjectSummary) => void;
}

/**
 * Settings' What to notify about (docs/specs/2026-12-08-organize-settings.md, The switch table): every on/off switch
 * for notifications, with a Mac column and an iPhone column.
 */
export function NotifyTable({ className, projects, projectsError, onProject }: Props) {
  const { api } = useBackend();
  const { settings, set } = useNotifySettings();
  // A switch you just flipped shows its new state while the save runs; a failure puts the stored one back.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  if (!settings) return null;

  async function save(key: string, value: boolean, run: () => Promise<void>) {
    setPending((prev) => ({ ...prev, [key]: value }));
    setError(null);
    try {
      await run();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the setting.");
    } finally {
      setPending((prev) => {
        const { [key]: _gone, ...rest } = prev;
        return rest;
      });
    }
  }

  const macOn = settings.notifications.enabled;
  const phoneOn = settings.phone.notifications.enabled;
  const shown = (key: string, stored: boolean) => pending[key] ?? stored;

  const cell = (name: string, key: string, stored: boolean, disabled: boolean, run: (v: boolean) => Promise<void>): ReactNode => (
    <td className={styles.switchCell}>
      <Switch
        labelHidden
        className={styles.switch}
        label={name}
        checked={shown(key, stored)}
        disabled={disabled}
        onChange={(v) => void save(key, v, () => run(v))}
      />
    </td>
  );

  const macPatch = (patch: NotificationSettingsPatch) => async () => set(await api.patchSettings(patch));
  const phonePatch = (patch: PhoneNotificationSettingsPatch) => async () => set(await api.patchPhoneSettings(patch));

  return (
    <Panel level={3} title="What to notify about" className={className}>
      <p className={styles.note}>Each device has its own switches. A new project starts on for both.</p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th />
            <th scope="col">Mac</th>
            <th scope="col">iPhone</th>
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
            {cell("Send notifications to your Mac", "mac:enabled", macOn, false, (v) => macPatch({ enabled: v })())}
            {cell("Send notifications to your iPhone", "phone:enabled", phoneOn, false, (v) =>
              phonePatch({ enabled: v })(),
            )}
          </tr>
        </tbody>
        {/* Each section is a row group under its own header row, so a screen reader names the group. */}
        <tbody>
          <tr>
            <th scope="rowgroup" colSpan={3} className={styles.section}>
              Kinds
            </th>
          </tr>
          {NOTIFY_KINDS.map((kind) => (
            <tr key={kind.id}>
              <th scope="row" className={styles.rowHead}>
                <span className={styles.label}>{kind.label}</span>
                <span className={styles.description}>{kind.description}</span>
              </th>
              {cell(`${kind.label} on your Mac`, `mac:kind:${kind.id}`, settings.notifications.kinds[kind.id], !macOn, (v) =>
                macPatch({ kinds: { [kind.id]: v } })(),
              )}
              {cell(
                `${kind.label} on your iPhone`,
                `phone:kind:${kind.id}`,
                settings.phone.notifications.kinds[kind.id],
                !phoneOn,
                (v) => phonePatch({ kinds: { [kind.id]: v } })(),
              )}
            </tr>
          ))}
        </tbody>
        <tbody>
          <tr>
            <th scope="rowgroup" colSpan={3} className={styles.section}>
              Projects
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
              {cell(`${project.name} on your Mac`, `mac:project:${project.id}`, project.notify, !macOn, async (v) =>
                onProject(await api.setProjectNotify(project.id, v)),
              )}
              {cell(
                `${project.name} on your iPhone`,
                `phone:project:${project.id}`,
                project.notifyPhone,
                !phoneOn,
                async (v) => onProject(await api.setProjectNotifyPhone(project.id, v)),
              )}
            </tr>
          ))}
          {projects.length === 0 && !projectsError ? (
            <tr>
              <td colSpan={3} className={styles.empty}>
                No projects yet.
              </td>
            </tr>
          ) : null}
          {projectsError ? (
            <tr>
              <td colSpan={3}>
                <p className={styles.error} role="alert">
                  {projectsError}
                </p>
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Panel>
  );
}
