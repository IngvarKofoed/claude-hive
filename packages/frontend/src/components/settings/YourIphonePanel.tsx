import { useState, type ReactNode } from "react";
import { ownBackend } from "../../api/backend";
import { useBackend } from "../backendScope";
import { ago } from "../ago";
import { useNotifySettings } from "../notifySettings";
import { usePhonePush } from "../phonePush";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import styles from "./YourIphonePanel.module.css";

/**
 * Settings' Your iPhone (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Settings;
 * docs/specs/2026-12-08-organize-settings.md, Each device's status): whether this device can take the hive's
 * notifications, and the hive's view of the iPhone. Its switches are a column of What to notify about.
 */
export function YourIphonePanel({ className }: { className?: string }) {
  const { backend } = useBackend();
  return backend.own ? <OwnIphonePanel className={className} /> : <OtherIphonePanel className={className} />;
}

/**
 * Another backend's Your iPhone (docs/specs/2026-12-19-several-backends-in-one-page.md, Notifications and presence):
 * the installed app keeps its subscription with the page's own backend, so here it only says so, with what this
 * backend knows of the iPhone, and offers no Turn on notifications.
 */
function OtherIphonePanel({ className }: { className?: string }) {
  const { api } = useBackend();
  const own = ownBackend();
  const { settings } = useNotifySettings();
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);

  async function sendTest() {
    setTesting(true);
    setTest(null);
    try {
      const result = await api.testPhoneNotification();
      setTest(result.ok ? { ok: true, text: "Test notification sent." } : { ok: false, text: result.message });
    } catch (err) {
      setTest({ ok: false, text: err instanceof Error ? err.message : "Could not send the test." });
    } finally {
      setTesting(false);
    }
  }

  const failure = settings?.phone.status.lastFailure ?? null;
  return (
    <Panel level={3} title="Your iPhone" className={className}>
      <p>This app takes notifications from {own.label ?? "the page's own backend"}.</p>
      {failure ? (
        <p className={styles.error} role="alert">
          The last notification didn't reach your iPhone: {failure.message}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button compact disabled={testing || !settings} onClick={() => void sendTest()}>
          Send a test notification
        </Button>
      </div>
      {test ? (
        <p className={test.ok ? styles.ok : styles.error} role={test.ok ? "status" : "alert"}>
          {test.text}
        </p>
      ) : null}
    </Panel>
  );
}

function OwnIphonePanel({ className }: { className?: string }) {
  const { api } = useBackend();
  const { settings } = useNotifySettings();
  const push = usePhonePush();
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);

  if (!settings) return null;
  const { notifications: n, status } = settings.phone;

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

  // While Send notifications is off, the off line takes the place of the line that would say the iPhone gets them.
  let hive: ReactNode = null;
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
    if (n.enabled)
      hive = (
        <p>
          Your iPhone gets notifications. Turned on {ago(status.since, now)}
          {status.lastSentAt ? `, the last one sent ${ago(status.lastSentAt, now)}` : ""}.
        </p>
      );
  } else {
    // A Mac can't turn them on, so there it points at Other devices' steps.
    hive = (
      <p>
        <span className={styles.mark}>○</span> No iPhone gets notifications yet. Add the hive to your iPhone's home
        screen, open it from there, and turn notifications on{" "}
        {push.state === "mac" ? (
          <>
            in its Settings. <a href="#other-devices">Other devices</a> says how.
          </>
        ) : (
          "here."
        )}
      </p>
    );
  }

  return (
    <Panel level={3} title="Your iPhone" className={className}>
      {local}
      {push.error ? (
        <p className={styles.error} role="alert">
          {push.error}
        </p>
      ) : null}
      {n.enabled ? null : (
        <p>
          <span className={styles.mark}>○</span> Send notifications is off for your iPhone.
        </p>
      )}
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
      <p className={styles.note}>Your iPhone plays its own sound, not the one picked for the Mac.</p>
    </Panel>
  );
}
