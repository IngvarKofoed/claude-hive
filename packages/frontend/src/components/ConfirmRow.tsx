import { useEffect } from "react";
import type { LaneActionState } from "@hive/shared";
import { Button } from "./ui/Button";
import styles from "./ConfirmRow.module.css";

interface Props {
  /** The action waiting for your say: its `confirm` line is asked, its label is the button that does it. */
  action: LaneActionState;
  onConfirm: () => void;
  onCancel: () => void;
  /** A call is running: both buttons wait, and Escape does nothing. */
  busy?: boolean;
}

/**
 * The confirm row for a lane action its session says to wait on (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md,
 * The confirmation): the line from `laneActions`, the action's own label as the button, and Cancel. Escape cancels.
 * The card page and Home draw the same row.
 */
export function ConfirmRow({ action, onConfirm, onCancel, busy = false }: Props) {
  useEffect(() => {
    if (busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div className={styles.row} role="group" aria-label={`Confirm ${action.label}`} data-takes-escape>
      <p className={styles.line}>{action.confirm}</p>
      <div className={styles.actions}>
        <Button compact variant="primary" disabled={busy} onClick={onConfirm}>
          {action.label}
        </Button>
        <Button compact disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
