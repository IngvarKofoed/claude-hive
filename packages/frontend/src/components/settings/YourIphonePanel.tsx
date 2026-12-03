import { useState, type ReactNode } from "react";
import { NOTIFY_KINDS, type PhoneNotificationSettingsPatch, type ProjectSummary } from "@hive/shared";
import { api } from "../../api/client";
import { ago } from "../ago";
import { useNotifySettings } from "../notifySettings";
import { usePhonePush } from "../phonePush";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { ProjectDot } from "../ui/ProjectDot";
import { Switch } from "../ui/Switch";
import styles from "./YourIphonePanel.module.css";

interface Props {
  className?: string;
  /** Settings' project list, the one the Mac's switches use too. */
  projects: ProjectSummary[];
  projectsError: string | null;
  onProject: (project: ProjectSummary) => void;
}

/**
 * Settings' Your iPhone (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Settings): whether this
 * device can take the hive's notifications and the hive's view of it, then the iPhone's own switches.
 */
export function YourIphonePanel({ className, projects, projectsError, onProject }: Props) {
  const { settings, set } = useNotifySettings();
  const push = usePhonePush();
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);

  if (!settings) return null;
  const { notifications: n, status } = settings.phone;
  const off = !n.enabled;
  const shown = (key: string, stored: boolean) => pending[key] ?? stored;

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
  const saveSetting = (key: string, value: boolean, patch: PhoneNotificationSettingsPatch) =>
    save(key, value, async () => set(await api.patchPhoneSettings(patch)));

  async function sendTest() {
    setTesting(true);
    setTest(null);
    try {
      const result = await api.testPhoneNotification();
      setTest(
        result.ok
          ? { ok: true, text: "Test notification sent. It reads as the card example under What a notification says." }
          : { ok: false, text: result.message },
      );
    } catch (err) {
      setTest({ ok: false, text: err instanceof Error ? err.message : "Could not send the test." });
    } finally {
      setTesting(false);
    }
  }

  const now = Date.now();
  const holdsOne = status.since !== null || status.endpointHash !== null;
  let local: ReactNode = null;
  switch (push.state) {
    case "in-safari":
      local = (
        <p>
          Notifications go to the hive's app, not to Safari. Add it to your home screen (Share › Add to Home Screen),
          then open it from there.
        </p>
      );
      break;
    case "unsupported":
      local = <p>This iPhone can't take notifications from a web app. It needs iOS 16.4 or later.</p>;
      break;
    case "worker-failed":
      local = (
        <p>
          The iPhone couldn't start the hive's notification worker: {push.workerMessage}. Open the hive at the address
          under Other devices, which has Tailscale's certificate.
        </p>
      );
      break;
    case "denied":
      local = <p>iOS doesn't allow the hive's notifications: Settings › Notifications › Claude Hive.</p>;
      break;
    case "ask":
      local = (
        <div className={styles.actions}>
          <Button compact disabled={push.turningOn} onClick={() => void push.turnOn()}>
            Turn on notifications
          </Button>
        </div>
      );
      break;
  }

  let hive: ReactNode;
  if (push.state === "ask" && holdsOne && !status.ended) {
    hive = <p>Another device gets the hive's notifications. Turn them on here to move them to this iPhone.</p>;
  } else if (status.ended) {
    hive = (
      <p>
        Your iPhone stopped taking notifications {ago(status.ended.at, now)}: Apple says its subscription is gone. Open
        the hive from its home screen to turn them on again.
      </p>
    );
  } else if (status.since) {
    hive = (
      <p>
        Your iPhone gets notifications. Turned on {ago(status.since, now)}
        {status.lastSentAt ? `, the last one sent ${ago(status.lastSentAt, now)}` : ""}.
      </p>
    );
  } else {
    hive = (
      <p>
        No iPhone gets notifications yet. Add the hive to your iPhone's home screen, open it from there, and turn
        notifications on here.
      </p>
    );
  }

  return (
    <Panel title="Your iPhone" className={className}>
      {local}
      {push.error ? (
        <p className={styles.error} role="alert">
          {push.error}
        </p>
      ) : null}
      {hive}
      {status.lastFailure ? (
        <p className={styles.error} role="alert">
          The last notification didn't reach your iPhone: {status.lastFailure.message}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button compact disabled={testing} onClick={() => void sendTest()}>
          Send a test notification
        </Button>
        <Button compact variant="ghost" onClick={() => void push.recheck()}>
          Check again
        </Button>
      </div>
      {test ? (
        <p className={test.ok ? styles.ok : styles.error} role={test.ok ? "status" : "alert"}>
          {test.text}
        </p>
      ) : null}

      <section className={styles.sub} aria-label="Send notifications to your iPhone">
        <Switch
          label="Send notifications to your iPhone"
          checked={shown("enabled", n.enabled)}
          onChange={(v) => void saveSetting("enabled", v, { enabled: v })}
        />
      </section>
      <section className={styles.sub} aria-label="What to notify about">
        <h3>What to notify about</h3>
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
      </section>
      <section className={styles.sub} aria-label="Projects">
        <h3>Projects</h3>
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
            checked={shown(`project:${project.id}`, project.notifyPhone)}
            onChange={(v) =>
              void save(`project:${project.id}`, v, async () => onProject(await api.setProjectNotifyPhone(project.id, v)))
            }
          />
        ))}
        {projects.length === 0 && !projectsError ? <p className={styles.muted}>No projects yet.</p> : null}
        {projectsError ? (
          <p className={styles.error} role="alert">
            {projectsError}
          </p>
        ) : null}
      </section>
      <Switch
        label="Stay quiet while the hive is in front on your iPhone"
        description="Only the hive's app on the iPhone counts."
        disabled={off}
        checked={shown("quietInFront", n.quietInFront)}
        onChange={(v) => void saveSetting("quietInFront", v, { quietInFront: v })}
      />
      <p className={styles.note}>Your iPhone uses the texts under What a notification says, and plays its own sound.</p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Panel>
  );
}
