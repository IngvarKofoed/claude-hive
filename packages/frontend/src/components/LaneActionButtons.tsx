import type { LaneActionState } from "@hive/shared";
import { Button } from "./ui/Button";
import styles from "./LaneActionButtons.module.css";

interface Props {
  actions: readonly LaneActionState[];
  press: (action: LaneActionState) => unknown;
  /** A call pressed in this place is running: every button waits for it. */
  busy: boolean;
  /** The lane bar's small buttons; next to Send they are full size. */
  compact?: boolean;
  /** In the phone's dock: each button grows, so the row fills the width and wraps. */
  fill?: boolean;
}

/** A place's lane-action buttons, in the list's order: greyed with their reason as a tooltip, the primary one styled so. */
export function LaneActionButtons({ actions, press, busy, compact, fill = false }: Props) {
  if (actions.length === 0) return null;
  return (
    <div className={styles.buttons} data-fill={fill || undefined}>
      {actions.map((action) => (
        <Button
          key={action.id}
          compact={compact}
          variant={action.primary ? "primary" : undefined}
          disabled={busy || !action.enabled}
          title={action.reason ?? undefined}
          onClick={() => void press(action)}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}

/**
 * The line under a place's buttons: why the main action is greyed (`greyedReason`), then the place's own error for a
 * refused press. `end` lines it up with buttons at the row's end, as next to Send.
 */
export function LaneActionNote({ reason, error, align }: { reason: string | null; error: string | null; align?: "end" }) {
  if (!reason && !error) return null;
  return (
    <>
      {reason ? (
        <p className={styles.reason} data-align={align}>
          {reason}
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
