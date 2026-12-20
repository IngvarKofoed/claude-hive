import { useEffect, useState } from "react";
import type { DevicesInfo } from "@hive/shared";
import { useBackend } from "../backendScope";
import { usePush } from "../push";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import styles from "./ThisDevicePanel.module.css";

const CHROME_NOTE =
  "Chrome has to be running to show them. If they don't appear, macOS may be blocking Chrome: System Settings › Notifications › Google Chrome.";

/**
 * Settings' This device (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Settings' Notifications
 * group): Turn on notifications for this browser or app, or what stops this device from getting them.
 */
export function ThisDevicePanel({ className }: { className?: string }) {
  const { api } = useBackend();
  const push = usePush();
  const [info, setInfo] = useState<DevicesInfo | null>(null);
  const [infoError, setInfoError] = useState(false);

  // The Mac's own page reads the Tailscale address from its backend, to say where Chrome opens the hive.
  const onMac = push.state === "mac";
  useEffect(() => {
    if (!onMac) return;
    let live = true;
    api
      .devices()
      .then((next) => live && setInfo(next))
      .catch(() => live && setInfoError(true));
    return () => {
      live = false;
    };
  }, [onMac]); // eslint-disable-line react-hooks/exhaustive-deps

  const { state, browser } = push;
  const problem = state === "in-safari" || state === "unsupported" || state === "worker-failed" || state === "denied";
  const address = info?.addresses[0];

  let body;
  if (state === "checking") body = <p className={styles.muted}>Checking this device…</p>;
  else if (state === "mac")
    body = (
      <>
        <p>
          Notifications on this Mac come from the Mac app (<code>npm run mac-app</code>). They also come through Chrome,
          opened at the Tailscale address.
        </p>
        {address ? (
          <p>
            Open <a href={address.url}>{address.url}</a> in Chrome and turn them on there.
          </p>
        ) : info || infoError ? (
          <p className={styles.muted}>
            There's no Tailscale address: Tailscale isn't running on this Mac, so Chrome has nothing to open the hive at.
          </p>
        ) : null}
      </>
    );
  else if (state === "in-safari")
    body = (
      <p>
        This is Safari, which can't take the hive's notifications. Open the hive from its icon on your home screen
        instead, and turn them on there.
      </p>
    );
  else if (state === "unsupported")
    body = (
      <p>
        This browser can't take the hive's notifications. Use Chrome on a computer, or the hive's app on your iPhone's
        home screen.
      </p>
    );
  else if (state === "worker-failed")
    body = (
      <p>
        The page's worker didn't start, so notifications can't be turned on here.
        {push.workerMessage ? ` ${push.workerMessage}` : ""}
      </p>
    );
  else if (state === "denied")
    body =
      browser === "app" ? (
        <p>iOS refused notifications for the hive. Allow them in iOS Settings › Notifications › Claude Hive, then press Check again.</p>
      ) : browser === "chrome" ? (
        <p>
          Chrome refused notifications for this page. Allow them in the site settings (the icon left of the address ›
          Site settings › Notifications), then press Check again.
        </p>
      ) : (
        <p>This browser refused notifications for this page. Allow them in its site settings, then press Check again.</p>
      );
  else if (state === "ask")
    body = <p>This device isn't getting notifications yet.</p>;
  else
    body = (
      <p>
        <span className={styles.okMark}>✓</span> Notifications reach this device.
      </p>
    );
  if (browser === "desktop" && (state === "ask" || state === "on"))
    body = (
      <>
        {body}
        <p>
          They come from this app, under Claude Hive in System Settings › Notifications. Chrome on this Mac is a device of
          its own: switch it off under What to notify about, so nothing comes twice.
        </p>
      </>
    );

  return (
    <Panel level={3} title="This device" className={className} tone={problem ? "warning" : "default"}>
      {body}
      {push.error ? (
        <p className={styles.error} role="alert">
          {push.error}
        </p>
      ) : null}
      <div className={styles.actions}>
        {state === "ask" ? (
          <Button compact variant="primary" disabled={push.turningOn} onClick={() => void push.turnOn()}>
            Turn on notifications
          </Button>
        ) : null}
        <Button compact variant="ghost" onClick={() => void push.recheck()}>
          Check again
        </Button>
      </div>
      {browser === "chrome" && state !== "mac" && state !== "checking" ? <p className={styles.note}>{CHROME_NOTE}</p> : null}
    </Panel>
  );
}
