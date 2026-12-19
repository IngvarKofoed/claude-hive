import { useEffect, useState } from "react";
import { useBackend } from "./backendScope";
import { Switch } from "./ui/Switch";
import styles from "./PauseSwitch.module.css";

export const PAUSE_TITLE =
  "When it's on, the next sign-off leaves the card in Plan, paused, until you press Resume. It turns off once it has paused the card.";

/**
 * The card's "Pause before the planner" switch (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
 * It flips at once and greys only while its own call runs; a refused call puts the old value back and says why.
 */
export function PauseSwitch({
  cardId, on, compact = false, className,
}: { cardId: string; on: boolean; compact?: boolean; className?: string }) {
  const { api } = useBackend();
  const [value, setValue] = useState(on);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(on), [on]);

  async function flip(next: boolean) {
    const before = value;
    setValue(next);
    setError(null);
    setBusy(true);
    try {
      await api.pauseBeforePlanner(cardId, next);
    } catch (err) {
      setValue(before);
      setError(err instanceof Error ? err.message : "Could not change the switch.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={[styles.wrap, className].filter(Boolean).join(" ")}>
      <Switch
        label="Pause before the planner"
        title={PAUSE_TITLE}
        compact={compact}
        checked={value}
        disabled={busy}
        onChange={(next) => void flip(next)}
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
