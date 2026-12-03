import { useCallback, useEffect, useRef, useState } from "react";
import { NOTIFY_KINDS, type NotificationSettingsPatch, type NotifyTexts, type ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { ago } from "../components/ago";
import { Header } from "../components/Header";
import { notifyProblems } from "../components/notifyProblems";
import { useClient } from "../components/device";
import { useNotifySettings } from "../components/notifySettings";
import { DevicesPanel } from "../components/settings/DevicesPanel";
import { SoundPicker } from "../components/settings/SoundPicker";
import { YourIphonePanel } from "../components/settings/YourIphonePanel";
import { TextsPanel } from "../components/settings/TextsPanel";
import { useTextDrafts } from "../components/settings/useTextDrafts";
import { Button } from "../components/ui/Button";
import { Panel } from "../components/ui/Panel";
import { ProjectDot } from "../components/ui/ProjectDot";
import { Switch } from "../components/ui/Switch";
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
 * The Settings page behind the ☰ menu: how the hive looks, kept in this browser, then whether notifications reach
 * you, and what they tell you about.
 */
export function Settings() {
  const { settings, reload, set } = useNotifySettings();
  const { kind } = useClient();
  const { choice, systemDark, setChoice } = useTheme();
  const [animation, setAnimation] = useAnimation();
  const reducedMotion = useReducedMotion();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  // A switch you just flipped shows its new state while the save runs; a failure puts the stored one back.
  const [pending, setPending] = useState<Record<string, boolean | string>>({});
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

  const saveSetting = (key: string, value: boolean | string, patch: NotificationSettingsPatch) =>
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

  // On a device it comes first, after Theme and Animation, since that's what you're there for; on the Mac, last.
  const iphone = (
    <YourIphonePanel
      className={styles.panel}
      projects={projects}
      projectsError={projectsError}
      onProject={(next) => setProjects((prev) => applyProjectEvent(prev, { type: "project.updated", project: next }))}
    />
  );

  let body;
  if (!settings) {
    body = <p className={styles.empty}>Loading the settings…</p>;
  } else {
    const { notifications: n, status } = settings;
    const problems = notifyProblems(status);
    const off = !n.enabled;
    const shown = (key: string, stored: boolean) => (pending[key] as boolean | undefined) ?? stored;
    body = (
      <>
        <Panel title="Can notifications reach you?" className={styles.panel} tone={problems.length > 0 ? "warning" : "default"}>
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
          ) : (
            <p>
              Notifications reach you.
              {status.lastSentAt ? ` The last one was sent ${ago(status.lastSentAt, Date.now())}.` : ""}
            </p>
          )}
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
        <Panel title="Notifications" className={styles.panel}>
          <Switch
            label="Send notifications"
            checked={shown("enabled", n.enabled)}
            onChange={(v) => void saveSetting("enabled", v, { enabled: v })}
          />
        </Panel>
        <Panel title="What to notify about" className={styles.panel}>
          {NOTIFY_KINDS.map((kind) => (
            <Switch
              key={kind.id}
              label={kind.label}
              description={kind.description}
              disabled={off}
              checked={shown(`kind:${kind.id}`, n.kinds[kind.id])}
              onChange={(v) => void saveSetting(`kind:${kind.id}`, v, { kinds: { [kind.id]: v } })}
            />
          ))}
        </Panel>
        <Panel title="Projects" className={styles.panel}>
          {projects.map((project) => (
            <Switch
              key={project.id}
              label={
                <span className={styles.projectName}>
                  <ProjectDot color={project.color} />
                  {project.name}
                </span>
              }
              disabled={off}
              checked={shown(`project:${project.id}`, project.notify)}
              onChange={(v) =>
                void save(`project:${project.id}`, v, async () => {
                  const next = await api.setProjectNotify(project.id, v);
                  setProjects((prev) => applyProjectEvent(prev, { type: "project.updated", project: next }));
                })
              }
            />
          ))}
          {projects.length === 0 && !projectsError ? <p className={styles.empty}>No projects yet.</p> : null}
          {projectsError ? (
            <p className={styles.error} role="alert">
              {projectsError}
            </p>
          ) : null}
        </Panel>
        <Panel title="How" className={styles.panel}>
          <SoundPicker
            sounds={settings.sounds}
            picked={String(pending.sound ?? n.sound)}
            playing={playing}
            disabled={off}
            onPick={(sound) => void saveSetting("sound", sound, { sound })}
            onPlay={(name) => void playSound(name)}
          />
          <Switch
            label="Stay quiet while the hive's page is in front of you"
            description="Only this Mac's page counts."
            disabled={off}
            checked={shown("quietInFront", n.quietInFront)}
            onChange={(v) => void saveSetting("quietInFront", v, { quietInFront: v })}
          />
        </Panel>
        <TextsPanel
          className={styles.panel}
          saved={n.texts}
          draft={draft}
          setDraft={setDraft}
          disabled={off}
          saving={"texts" in pending}
          onSave={() => {
            const texts: NotifyTexts = { ...draft };
            void save("texts", true, async () => set(await api.patchSettings({ texts })));
          }}
        />
        {kind === "mac" ? iphone : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <>
      <Header />
      <main className={styles.main}>
        <div>
          <h1 className={styles.title}>Settings</h1>
          <p className={styles.subtitle}>How the hive looks, and notifications when a card needs you.</p>
        </div>
        {/* Needs nothing from the server, so it shows while the notification settings load or fail. */}
        <Panel title="Theme" className={styles.panel}>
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
        <Panel title="Animation" className={styles.panel}>
          <div role="group" aria-label="Animation" className={styles.choice}>
            {ANIMATIONS.map((entry) => (
              <Button key={entry.choice} aria-pressed={animation === entry.choice} onClick={() => setAnimation(entry.choice)}>
                {entry.label}
              </Button>
            ))}
          </div>
          <p className={styles.note}>{animationNote(animation, reducedMotion)}</p>
        </Panel>
        {kind === "device" ? iphone : null}
        {body}
        <DevicesPanel className={styles.panel} />
      </main>
    </>
  );
}
