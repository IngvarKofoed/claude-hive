import { useEffect, useRef, useState } from "react";
import { useBackend } from "../backendScope";
import { useNotifySettings } from "../notifySettings";
import { Chip } from "../ui/Chip";
import { Panel } from "../ui/Panel";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import styles from "./StayQuietPanel.module.css";

const HINT = "Type whole minutes, from 1 to 60.";
const valid = (draft: string) => /^\d+$/.test(draft) && Number(draft) >= 1 && Number(draft) <= 60;

/**
 * Settings' Stay quiet (docs/specs/2026-12-08-one-stay-quiet-for-the-mac-and-the-iphon.md): one switch for both
 * devices, what counts as the hive being in front on each, and the minutes before the Mac counts as away.
 */
export function StayQuietPanel({ className }: { className?: string }) {
  const { api } = useBackend();
  const { settings, set } = useNotifySettings();
  const [pendingOn, setPendingOn] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The field has focus: what you type stays, whatever settings.updated brings. */
  const editing = useRef(false);
  /** A save of the minutes is under way, so Enter then a blur saves once. */
  const saving = useRef(false);
  // A stored value that arrives while the field isn't being edited replaces what it shows.
  const stored = settings?.quiet.idleMinutes;
  useEffect(() => {
    if (!editing.current) setDraft(null);
  }, [stored]);

  if (!settings) return null;
  const { on, idleMinutes } = settings.quiet;
  const allOff = !settings.notifications.enabled && !settings.phone.notifications.enabled;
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
    void save(async () => set(await api.patchQuietSettings({ idleMinutes: minutes }))).then(() => {
      saving.current = false;
      // The stored value shows again, unless you're typing on.
      if (!editing.current) setDraft(null);
    });
    return true;
  }

  const n = idleMinutes;
  return (
    <Panel
      level={3}
      title={
        <span className={styles.title}>
          Stay quiet <Chip>Mac and iPhone</Chip>
        </span>
      }
      className={className}
    >
      <Switch
        label="Stay quiet while the hive is in front of you"
        description="On either device, it holds back both devices' notifications."
        disabled={allOff}
        checked={pendingOn ?? on}
        onChange={(v) => {
          setPendingOn(v);
          void save(async () => set(await api.patchQuietSettings({ on: v }))).finally(() => setPendingOn(null));
        }}
      />
      <div className={styles.lines}>
        <p>
          On the Mac: the hive's page, visible and focused, while you've used the Mac in the last {n} minute
          {n === 1 ? "" : "s"} and it isn't locked.
        </p>
        <p>On your iPhone: the hive's app in front. Safari doesn't count.</p>
      </div>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <label className={styles.sentence}>
          <span>The Mac counts as away after</span>
          <TextField
            className={styles.field}
            inputMode="numeric"
            aria-label="Minutes before the Mac counts as away"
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
