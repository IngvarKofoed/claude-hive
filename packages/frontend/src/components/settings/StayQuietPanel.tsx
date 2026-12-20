import { useEffect, useRef, useState } from "react";
import { deviceSwitches } from "@hive/shared";
import { useIdle } from "../idle";
import { useSharedNotifySettings } from "../notifySettings";
import { usePush } from "../push";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import styles from "./StayQuietPanel.module.css";

const HINT = "Type whole minutes, from 1 to 60.";
const valid = (draft: string) => /^\d+$/.test(draft) && Number(draft) >= 1 && Number(draft) <= 60;

/**
 * Settings' Stay quiet (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md): one switch for every
 * device, how this device counts as the hive being in front, and the minutes before a computer counts as away.
 */
export function StayQuietPanel({ className }: { className?: string }) {
  const { shared, perBackend, save: saveShared } = useSharedNotifySettings();
  const push = usePush();
  const idle = useIdle();
  const [allowing, setAllowing] = useState(false);
  const [pendingOn, setPendingOn] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The field has focus: what you type stays, whatever settings.updated brings. */
  const editing = useRef(false);
  /** A save of the minutes is under way, so Enter then a blur saves once. */
  const saving = useRef(false);
  // A stored value that arrives while the field isn't being edited replaces what it shows.
  const stored = shared?.quiet.idleMinutes;
  useEffect(() => {
    if (!editing.current) setDraft(null);
  }, [stored]);

  if (!shared) return null;
  const { on, idleMinutes } = shared.quiet;
  // With no device, or with every device's Send notifications off, there's nothing to hold back.
  const ids = [...new Set(perBackend.flatMap((entry) => entry.settings?.devices ?? []).map((d) => d.id))].filter(
    (id) => !shared.removed.includes(id),
  );
  const allOff = ids.every((id) => !deviceSwitches(shared, id).enabled);
  const shownDraft = draft ?? String(idleMinutes);
  const invalid = draft !== null && !valid(draft);

  async function save(run: () => Promise<void>) {
    setError(null);
    try {
      await run();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the setting.");
    }
  }

  /** Saves a valid draft that differs from the stored value. Says whether it started a save. */
  function commit(): boolean {
    if (saving.current || draft === null || !valid(draft) || Number(draft) === idleMinutes) return false;
    const minutes = Number(draft);
    saving.current = true;
    void save(async () => saveShared({ quiet: { idleMinutes: minutes } })).then(() => {
      saving.current = false;
      // The stored value shows again, unless you're typing on.
      if (!editing.current) setDraft(null);
    });
    return true;
  }

  const n = idleMinutes;
  // Chrome counts wherever it opens the hive, the Mac's own localhost page included: its idle detection works there
  // too, and the page reports itself in front with no device id, which holds back every device.
  const chrome = push.browser === "chrome";
  return (
    <Panel
      level={3}
      title={
        <span className={styles.title}>
          Stay quiet
        </span>
      }
      className={className}
    >
      <Switch
        label="Stay quiet while the hive is in front of you"
        description="On any device, it holds back every device's notifications."
        disabled={allOff}
        checked={pendingOn ?? on}
        onChange={(v) => {
          setPendingOn(v);
          void save(async () => saveShared({ quiet: { on: v } })).finally(() => setPendingOn(null));
        }}
      />
      <div className={styles.lines}>
        {chrome ? (
          idle.permission === "granted" ? (
            <p>
              This device: Chrome tells the hive when you're away or the screen is locked. It counts as in front while this
              page is visible and focused, and you've used the computer in the last {n} minute{n === 1 ? "" : "s"}.
            </p>
          ) : idle.permission === "denied" ? (
            <p>
              This device: Chrome blocks this page from seeing when you're away, so this computer counts as away. To unblock
              it, open the site settings (the icon left of the address › Site settings), set Device use to Allow, and
              reload the page.
            </p>
          ) : idle.permission === "prompt" ? (
            <>
              <p>
                This device: Chrome hasn't been allowed to see when you're away. Until you allow it, this computer counts as
                away, and Stay quiet never holds anything back for it.
              </p>
              <div>
                <Button
                  compact
                  disabled={allowing}
                  onClick={() => {
                    setAllowing(true);
                    void idle.allow().finally(() => setAllowing(false));
                  }}
                >
                  Allow
                </Button>
              </div>
            </>
          ) : (
            <p>This device: this Chrome can't tell when you're away, so this computer counts as away.</p>
          )
        ) : push.browser === "desktop" ? (
          <p>This app reads idle time and screen lock from macOS.</p>
        ) : push.browser === "app" ? (
          <p>This device: the installed app counts while it's in front. Safari doesn't count.</p>
        ) : (
          <p>This device: this page never counts as in front. Chrome on a computer, or the installed app, does.</p>
        )}
      </div>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <label className={styles.sentence}>
          <span>A computer counts as away after</span>
          <TextField
            className={styles.field}
            inputMode="numeric"
            aria-label="Minutes before a computer counts as away"
            aria-invalid={invalid || undefined}
            disabled={allOff || !on}
            value={shownDraft}
            onFocus={() => {
              editing.current = true;
            }}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              editing.current = false;
              // A valid new value stays shown until the save's answer replaces it; anything else shows the stored value.
              if (!commit() && !saving.current) setDraft(null);
            }}
          />
          <span>minutes without keyboard, mouse or trackpad.</span>
        </label>
        {invalid ? (
          <p className={styles.hint} role="alert">
            {HINT}
          </p>
        ) : null}
      </form>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Panel>
  );
}
