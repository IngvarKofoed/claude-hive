import type { ReactNode } from "react";
import { turnStatusLine, type CardDetail, type LaneActionState, type ReviewState } from "@hive/shared";
import { ConfirmRow } from "./ConfirmRow";
import { LaneActionButtons } from "./LaneActionButtons";
import { greyedReason, useLaneActionPress, useStillAsking, type LaneActionCalls } from "./laneActions";
import styles from "./LaneBar.module.css";

export const REVIEW_TEXT: Record<ReviewState, string> = {
  none: "No review yet",
  running: "Review running…",
  applying: "Applying the review…",
  unfinished: "Review not finished: retry",
  fresh: "Reviewed: you can sign off",
  stale: "Changed since the review",
  skipped: "Review skipped by the spec writer: you can sign off",
};

const SIGNOFF_NOTE = " · signs off by itself if it asks you nothing";
const ANSWERS_NOTE = " · signs off by itself once it's applied";
const PAUSES = ", then pauses before the planner";
const AMENDMENT_PAUSE_NOTE = " · pauses before the planner when the amendment signs off";

/**
 * Spec's review state, the one state line a lane bar carries: where the review stands, and whether it signs the card
 * off by itself. Drawn only once there's a spec.
 */
export function ReviewStateLine({ detail }: { detail: CardDetail }) {
  const spec = detail.spec;
  if (!spec) return null;
  const requested =
    spec.signoffAfterReview &&
    (spec.review === "running" || spec.review === "applying") &&
    detail.pending?.kind !== "question";
  const pause = detail.pauseBeforePlanner;
  const amendment = detail.amendment;
  const note = requested
    ? (spec.signoffAfterAnswers ? ANSWERS_NOTE : SIGNOFF_NOTE) + (pause ? PAUSES : "")
    : pause && amendment && amendment.signedOff === null && !amendment.takenOver
      ? AMENDMENT_PAUSE_NOTE
      : null;
  return (
    <p className={styles.state} data-review={spec.review} role="status">
      {REVIEW_TEXT[spec.review]}
      {note}
    </p>
  );
}

/**
 * The lane's status line while its session waits on you: "Brief ready", or what it's waiting for
 * (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The card page). Null while a turn runs, something is
 * pending, the card isn't yours to move, or the session said neither.
 */
export function turnStatusText(detail: CardDetail): string | null {
  if (detail.turnRunning || detail.pending !== null || detail.state !== "needs-you") return null;
  return turnStatusLine(detail.lane, detail.turnStatus);
}

/** `turnStatusText` as a state line, styled like the review's. */
export function TurnStatusLine({ detail }: { detail: CardDetail }) {
  const line = turnStatusText(detail);
  if (!line) return null;
  return (
    <p className={styles.state} data-turn-status={detail.turnStatus?.status} role="status">
      {line}
    </p>
  );
}

interface Props {
  cardId: string;
  /** The lane view's one list, as `laneActionsFor` gave it: the bar shows every action in it, Stop included. */
  actions: readonly LaneActionState[];
  /** The view's own calls, for actions that need what you typed (Start, Send back). */
  calls?: LaneActionCalls;
  /** Called after an action succeeds, so the page can load the card again. */
  onMoved: () => void;
  /** A state line before the buttons: only Spec's review state. */
  state?: ReactNode;
  /**
   * In the phone's dock (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Card page): no box of its
   * own, full-size buttons filling the width.
   */
  docked?: boolean;
  /** A line of its own under the buttons, at their end: Spec's pause switch. */
  control?: ReactNode;
}

/**
 * The lane bar, at the top of the right column (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md):
 * every lane action on offer, the reason line, and its own error line. It holds buttons, Spec's review state, its pause
 * switch and the reason, never a prompt. With nothing to show it isn't drawn.
 */
export function LaneBar({ cardId, actions, calls, onMoved, state, docked = false, control }: Props) {
  const { press, busy, error, confirming, confirm, cancel } = useLaneActionPress(cardId, { calls, onMoved });
  const asking = useStillAsking(actions, confirming, cancel);
  if (actions.length === 0 && !state) return null;
  const reason = greyedReason(actions);
  return (
    <div className={styles.bar} role="group" aria-label="Lane actions" data-state={state ? true : undefined} data-docked={docked || undefined}>
      <div className={styles.row}>
        {state}
        <LaneActionButtons actions={actions} press={press} busy={busy} compact={!docked} fill={docked} />
      </div>
      {control ? <div className={styles.control}>{control}</div> : null}
      {asking ? <ConfirmRow action={asking} busy={busy} onConfirm={(choice) => void confirm(choice)} onCancel={cancel} /> : null}
      {reason ? <p className={styles.reason}>{reason}</p> : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
