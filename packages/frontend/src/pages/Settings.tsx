import { useEffect, useState, type ReactNode } from "react";
import { deviceSwitches, type NotifyTexts, type ProjectSummary } from "@hive/shared";
import { canPointElsewhere } from "../api/backend";
import { useBackendNames } from "../components/backendNames";
import { useOrderedBackends } from "../components/backendOrder";
import { BackendScope } from "../components/backendScope";
import { useEveryBackend } from "../components/everyBackend";
import { Header } from "../components/Header";
import { useSharedNotifySettings } from "../components/notifySettings";
import { BackendPanel } from "../components/settings/BackendPanel";
import { DevicesPanel } from "../components/settings/DevicesPanel";
import { NotifyTable, type ProjectsOf } from "../components/settings/NotifyTable";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import { StayQuietPanel } from "../components/settings/StayQuietPanel";
import { ThisDevicePanel } from "../components/settings/ThisDevicePanel";
import { YourDevicesPanel } from "../components/settings/YourDevicesPanel";
import { mergeDevices } from "../components/settings/devices";
import { TextsPanel } from "../components/settings/TextsPanel";
import { useTextDrafts } from "../components/settings/useTextDrafts";
import { Button } from "../components/ui/Button";
import { Panel } from "../components/ui/Panel";
import { useAnimation, useReducedMotion, type AnimationChoice } from "../components/animation";
import { useTheme, type ThemeChoice } from "../components/theme";
import { applyProjectEvent } from "../components/projectList";
import styles from "./Settings.module.css";

const THEMES: { choice: ThemeChoice; label: string }[] = [
  { choice: "light", label: "Light" },
  { choice: "dark", label: "Dark" },
  { choice: "system", label: "Match system" },
];

/** Home's comb (docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md): the Theme's kind of group. */
const ANIMATIONS: { choice: AnimationChoice; label: string }[] = [
  { choice: "off", label: "Off" },
  { choice: "empty", label: "When nothing waits for you" },
  { choice: "always", label: "Always" },
];

/** What the picked choice does, and, while Reduce motion is on, that Home shows it still. */
function animationNote(choice: AnimationChoice, reducedMotion: boolean): string {
  if (choice === "off") return "No animation on Home. Kept in this browser, like the theme.";
  const what =
    choice === "empty"
      ? "A Game of Life on a honeycomb plays behind Home while nothing waits for you, and fades out when something does."
      : "A Game of Life on a honeycomb plays behind Home all the time, behind what waits for you too.";
  return reducedMotion
    ? `${what} macOS Reduce motion is on, so Home shows it as a still picture.`
    : `${what} Click bare background to add cells. Kept in this browser, like the theme.`;
}

/**
 * A part of Settings that belongs to one backend (docs/specs/2026-12-19-several-backends-in-one-page.md, Merging,
 * Settings): with one backend it is shown as it is; with several there is one part per hive under its shown name, in
 * the order Settings → Hives keeps (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md), each in its own
 * scope so it reads and saves there.
 */
function PerBackend({ title, children }: { title: string; children: () => ReactNode }) {
  const ordered = useOrderedBackends();
  const { nameOf } = useBackendNames();
  if (ordered.length < 2) return <>{children()}</>;
  return (
    <>
      {ordered.map((backend) => (
        <BackendScope key={backend.base} backend={backend} rows>
          <section className={styles.machine} aria-label={`${title} on ${nameOf(backend)}`}>
            <h3 className={styles.machineTitle}>{nameOf(backend)}</h3>
            {children()}
          </section>
        </BackendScope>
      ))}
    </>
  );
}

/**
 * The Notifications group's one part (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Settings'
 * Notifications group): this device, every device the backends hold, the switch table, Stay quiet and the texts. The
 * settings are one shared set, saved on every backend; only the projects belong to a backend each.
 */
function NotificationsPart() {
  const { shared, perBackend, save } = useSharedNotifySettings();
  const slices = useEveryBackend<ProjectSummary[]>(
    async (api) => (await api.listProjects()).projects,
    () => false,
    {
      apply: (list, event) =>
        event.type === "project.updated" || event.type === "project.deleted" || event.type === "projects.reordered"
          ? applyProjectEvent(list, event)
          : list,
    },
  );
  // A project as a switch's save answered it, until its backend's list next changes.
  const [edits, setEdits] = useState<Record<string, ProjectSummary>>({});
  // The list of backends is fixed for the page's life, so the dependency list keeps its length.
  useEffect(() => setEdits({}), slices.map((slice) => slice.data)); // eslint-disable-line react-hooks/exhaustive-deps
  const projectsOf: ProjectsOf[] = slices.map((slice) => ({
    backend: slice.backend,
    error: slice.error,
    projects: (slice.data ?? []).map((project) => edits[`${slice.backend.base}:${project.id}`] ?? project),
  }));

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useTextDrafts(shared?.texts);

  if (!shared) return <p className={styles.empty}>Loading the settings…</p>;
  const ids = new Set(mergeDevices(perBackend, shared).map((device) => device.id));
  const everyOff = [...ids].every((id) => !deviceSwitches(shared, id).enabled);
  return (
    <>
      <ThisDevicePanel className={styles.panel} />
      <YourDevicesPanel className={styles.panel} />
      <NotifyTable
        className={styles.panel}
        projectsOf={projectsOf}
        onProject={(backend, next) => setEdits((prev) => ({ ...prev, [`${backend.base}:${next.id}`]: next }))}
      />
      <StayQuietPanel className={styles.panel} />
      <TextsPanel
        className={styles.panel}
        saved={shared.texts}
        draft={draft}
        setDraft={setDraft}
        // Every device sends these texts, so they stay editable while any device is on.
        disabled={everyOff}
        saving={saving}
        onSave={() => {
          const texts: NotifyTexts = { ...draft };
          setSaving(true);
          setError(null);
          save({ texts })
            .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not save the setting."))
            .finally(() => setSaving(false));
        }}
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

/**
 * The Settings page behind the ☰ menu (docs/specs/2026-12-08-organize-settings.md), in four groups in the same order
 * on every client: Hives, which hives the page shows, their names and their order
 * (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md);
 * Look, kept in this browser; Notifications, one part for every backend: this device, your devices, one switch table
 * with a column per device, Stay quiet and the texts; and Other devices.
 */
export function Settings() {
  const { choice, systemDark, setChoice } = useTheme();
  const [animation, setAnimation] = useAnimation();
  const reducedMotion = useReducedMotion();
  return (
    <>
      <Header />
      <main className={styles.main}>
        <div>
          <h1 className={styles.title}>Settings</h1>
          <p className={styles.subtitle}>
            Which hives this page shows, how the hive looks, notifications when a card needs you, and opening the hive
            on other devices.
          </p>
        </div>
        <SettingsGroup
          id="hives"
          title="Hives"
          description={
            canPointElsewhere(window.location)
              ? "Which hives this page shows, their names and their order."
              : "This page's hive, and its name."
          }
        >
          <BackendPanel className={styles.panel} />
        </SettingsGroup>
        {/* Needs nothing from the server, so it shows while the notification settings load or fail. */}
        <SettingsGroup title="Look" description="How the hive looks. Kept in this browser.">
          <div className={styles.pair}>
            <Panel level={3} title="Theme" className={styles.panel}>
              <div role="group" aria-label="Theme" className={styles.choice}>
                {THEMES.map((theme) => (
                  <Button key={theme.choice} aria-pressed={choice === theme.choice} onClick={() => setChoice(theme.choice)}>
                    {theme.label}
                  </Button>
                ))}
              </div>
              <p className={styles.note}>
                {choice === "system"
                  ? `Follows macOS, and switches when macOS does. macOS is ${systemDark ? "dark" : "light"} now.`
                  : "Kept in this browser, like the board's layout."}
              </p>
            </Panel>
            <Panel level={3} title="Animation" className={styles.panel}>
              <div role="group" aria-label="Animation" className={styles.choice}>
                {ANIMATIONS.map((entry) => (
                  <Button
                    key={entry.choice}
                    aria-pressed={animation === entry.choice}
                    onClick={() => setAnimation(entry.choice)}
                  >
                    {entry.label}
                  </Button>
                ))}
              </div>
              <p className={styles.note}>{animationNote(animation, reducedMotion)}</p>
            </Panel>
          </div>
        </SettingsGroup>
        <SettingsGroup
          title="Notifications"
          description="When a card needs you, on every device you turn them on for. Saved in every hive."
        >
          <NotificationsPart />
        </SettingsGroup>
        <SettingsGroup
          id="other-devices"
          title="Other devices"
          description="Open the hive from your phone, over Tailscale."
        >
          <PerBackend title="Other devices">{() => <DevicesPanel className={styles.panel} />}</PerBackend>
        </SettingsGroup>
      </main>
    </>
  );
}
