import { useEffect } from "react";
import { LANE_ACTION_LABEL, type LaneActionId, type LaneActionState } from "@hive/shared";
import { Button } from "./ui/Button";
import styles from "./ConfirmRow.module.css";

interface Props {
  /**
   * What waits for your say: its `confirm` line is asked, its label is the button that does it. A lane action passes
   * itself; Park passes `{ label: "Park", confirm: parkQuestion(branch) }`.
   */
  action: Pick<LaneActionState, "label" | "confirm" | "files" | "choices">;
  /** With `choices`, the one picked. */
  onConfirm: (choice?: LaneActionId) => void;
  onCancel: () => void;
  /** A call is running: both buttons wait, and Escape does nothing. */
  busy?: boolean;
  /** What the button reads while `busy`, such as "Parking…"; left out, it keeps its label. */
  busyLabel?: string;
}

/**
 * The confirm row for a lane action its session says to wait on (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md,
 * The confirmation): the line from `laneActions`, the action's own label as the button, and Cancel. Escape cancels.
 * The card page and Home draw the same row, and so does the band for Park's question
 * (docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md).
 */
export function ConfirmRow({ action, onConfirm, onCancel, busy = false, busyLabel }: Props) {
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
      {action.files ? (
        <ul className={styles.files}>
          {action.files.map((line, i) => (
            <li key={`${i}:${line}`}>{line}</li>
          ))}
        </ul>
      ) : null}
      <div className={styles.actions}>
        {action.choices ? (
          action.choices.map((choice) => (
            <Button key={choice} compact variant="secondary" disabled={busy} onClick={() => onConfirm(choice)}>
              {LANE_ACTION_LABEL[choice]}
            </Button>
          ))
        ) : (
          <Button compact variant="primary" disabled={busy} onClick={() => onConfirm()}>
            {busy && busyLabel ? busyLabel : action.label}
          </Button>
        )}
        <Button compact disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
