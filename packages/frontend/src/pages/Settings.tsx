import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { NotificationSettingsPatch, NotifyTexts, ProjectSummary } from "@hive/shared";
import { BACKENDS } from "../api/backend";
import { BackendScope, useBackend } from "../components/backendScope";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { ago } from "../components/ago";
import { Header } from "../components/Header";
import { notifyProblems } from "../components/notifyProblems";
import { useNotifySettings } from "../components/notifySettings";
import { BackendPanel } from "../components/settings/BackendPanel";
import { DevicesPanel } from "../components/settings/DevicesPanel";
import { NotifyTable } from "../components/settings/NotifyTable";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import { SoundPicker } from "../components/settings/SoundPicker";
import { StayQuietPanel } from "../components/settings/StayQuietPanel";
import { YourIphonePanel } from "../components/settings/YourIphonePanel";
import { TextsPanel } from "../components/settings/TextsPanel";
import { useTextDrafts } from "../components/settings/useTextDrafts";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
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
 * Settings): with one backend it is shown as it is; with several there is one part per backend under its label, each in
 * its own scope so it reads and saves there.
 */
function PerBackend({ title, children }: { title: string; children: () => ReactNode }) {
  if (BACKENDS.length < 2) return <>{children()}</>;
  return (
    <>
      {BACKENDS.map((backend) => (
        <BackendScope key={backend.base} backend={backend} rows>
          <section className={styles.machine} aria-label={`${title} on ${backend.label}`}>
            <h3 className={styles.machineTitle}>{backend.label}</h3>
            {children()}
          </section>
        </BackendScope>
      ))}
    </>
  );
}

/**
 * One backend's notification settings: each device's status, the switch table, Stay quiet, the texts and the Mac's
 * sound. It reads and saves through the enclosing backend scope.
 */
function NotificationsPart() {
  const { api } = useBackend();
  const { settings, reload, set } = useNotifySettings();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  // The sound you just picked, or the texts being saved, show while the save runs; a failure puts the stored ones back.
  // The switches keep their own, in NotifyTable.
  const [pending, setPending] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [draft, setDraft] = useTextDrafts(settings?.notifications.texts);
  // The test line reads the sound and the texts as they stand when the test ends, not as they were when it started.
  const latest = useRef({ settings, draft });
  latest.current = { settings, draft };

  const loadProjects = useCallback(async () => {
    try {
      setProjects((await api.listProjects()).projects);
      setProjectsError(null);
    } catch (err) {
      setProjectsError(err instanceof Error ? err.message : "Could not load the projects.");
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useStreamOpen(() => void loadProjects());
  useHiveEvents((event) => {
    if (event.type === "project.updated" || event.type === "project.deleted" || event.type === "projects.reordered") {
      setProjects((prev) => applyProjectEvent(prev, event));
    }
  });

  async function save(key: string, value: boolean | string, run: () => Promise<void>) {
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

  const saveSetting = (key: string, value: string, patch: NotificationSettingsPatch) =>
    save(key, value, async () => set(await api.patchSettings(patch)));

  async function sendTest() {
    setTesting(true);
    setTest(null);
    try {
      const result = await api.testNotification();
      if (result.ok) {
        const { settings: now, draft: typed } = latest.current;
        const sound = now?.notifications.sound ?? "default";
        const saved = now?.notifications.texts;
        const unsaved =
          saved && (typed.title !== saved.title || typed.subtitle !== saved.subtitle || typed.message !== saved.message);
        const withSound = sound === "none" ? "no sound" : sound === "default" ? "the macOS default sound" : `the ${sound} sound`;
        setTest({
          ok: true,
          text:
            `Test notification sent, with ${withSound}. It reads as the card example under What a notification says.` +
            (unsaved ? " It used the saved texts, not what you typed." : ""),
        });
      } else setTest({ ok: false, text: result.message });
    } catch (err) {
      setTest({ ok: false, text: err instanceof Error ? err.message : "Could not send the test." });
    } finally {
      setTesting(false);
    }
  }

  async function playSound(name: string) {
    setPlaying(name);
    setError(null);
    try {
      const result = await api.playSound(name);
      if (!result.ok) setError(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not play the sound.");
    } finally {
      setPlaying((now) => (now === name ? null : now));
    }
  }

  if (!settings) return <p className={styles.empty}>Loading the settings…</p>;
  const { notifications: n, status } = settings;
  const problems = notifyProblems(status);
  const off = !n.enabled;
  return (
      <>
        <div className={styles.pair}>
          <Panel level={3} title="Your Mac" className={styles.panel} tone={problems.length > 0 ? "warning" : "default"}>
            {problems.length > 0 ? (
              <ul className={styles.problems}>
                {problems.map((problem) => (
                  <li key={problem.id} className={styles.problem}>
                    <p>
                      {problem.text}
                      {problem.at ? <span className={styles.when}> {ago(problem.at, Date.now())}</span> : null}
                    </p>
                    {problem.fix ? <code className={styles.fix}>{problem.fix}</code> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {/* Switched off, the Mac never reads as all good: the off line takes the ✓ line's place. */}
            {off ? (
              <p>
                <span className={styles.offMark}>○</span> Send notifications is off for your Mac.
              </p>
            ) : problems.length === 0 ? (
              <p>
                <span className={styles.okMark}>✓</span> Notifications reach your Mac.
                {status.lastSentAt ? ` The last one was sent ${ago(status.lastSentAt, Date.now())}.` : ""}
              </p>
            ) : null}
            <div className={styles.actions}>
              <Button compact disabled={testing} onClick={() => void sendTest()}>
                Send a test notification
              </Button>
              <Button compact variant="ghost" onClick={() => void reload()}>
                Check again
              </Button>
            </div>
            {test ? (
              <p className={test.ok ? styles.ok : styles.error} role={test.ok ? "status" : "alert"}>
                {test.text}
              </p>
            ) : null}
            <p className={styles.note}>
              If the test doesn't show, macOS may be blocking it: System Settings › Notifications › terminal-notifier ›
              Allow notifications. A Focus mode holds them back too.
            </p>
          </Panel>
          <YourIphonePanel className={styles.panel} />
        </div>
        <NotifyTable
          className={styles.panel}
          projects={projects}
          projectsError={projectsError}
          onProject={(next) => setProjects((prev) => applyProjectEvent(prev, { type: "project.updated", project: next }))}
        />
        <StayQuietPanel className={styles.panel} />
        <TextsPanel
          className={styles.panel}
          saved={n.texts}
          draft={draft}
          setDraft={setDraft}
          // Both devices send these texts, so they stay editable while either one is on.
          disabled={off && !settings.phone.notifications.enabled}
          saving={"texts" in pending}
          onSave={() => {
            const texts: NotifyTexts = { ...draft };
            void save("texts", true, async () => set(await api.patchSettings({ texts })));
          }}
        />
        <Panel
          level={3}
          title={
            <span className={styles.chipTitle}>
              Sound <Chip>Mac</Chip>
            </span>
          }
          className={styles.panel}
        >
          <p className={styles.note}>Played with every notification on your Mac. Your iPhone plays its own.</p>
          <SoundPicker
            sounds={settings.sounds}
            picked={String(pending.sound ?? n.sound)}
            playing={playing}
            disabled={off}
            onPick={(sound) => void saveSetting("sound", sound, { sound })}
            onPlay={(name) => void playSound(name)}
          />
        </Panel>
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
 * on every client: Backend, which hive the page talks to (docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md);
 * Look, kept in this browser; Notifications, each device's status, then one switch table with a Mac and an iPhone
 * column, then what both devices share and the Mac's sound; and Other devices.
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
        <SettingsGroup id="backend" title="Backend" description="Which hives this page shows. Kept in this browser.">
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
          description="When a card needs you, on your Mac and your iPhone. Saved in the hive."
        >
          <PerBackend title="Notifications">{() => <NotificationsPart />}</PerBackend>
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
