import type { ReactNode } from "react";
import type { CardDetail, LaneActionState, ReviewState } from "@hive/shared";
import { LaneActionButtons } from "./LaneActionButtons";
import { greyedReason, useLaneActionPress, type LaneActionCalls } from "./laneActions";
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
  const note = requested ? (spec.signoffAfterAnswers ? ANSWERS_NOTE : SIGNOFF_NOTE) : null;
  return (
    <p className={styles.state} data-review={spec.review} role="status">
      {REVIEW_TEXT[spec.review]}
      {note}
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
}

/**
 * The lane bar, at the top of the right column (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md):
 * every lane action on offer, the reason line, and its own error line. It holds buttons, Spec's review state and the
 * reason, never a prompt. With nothing to show it isn't drawn.
 */
export function LaneBar({ cardId, actions, calls, onMoved, state }: Props) {
  const { press, busy, error } = useLaneActionPress(cardId, { calls, onMoved });
  if (actions.length === 0 && !state) return null;
  const reason = greyedReason(actions);
  return (
    <div className={styles.bar} role="group" aria-label="Lane actions" data-state={state ? true : undefined}>
      <div className={styles.row}>
        {state}
        <LaneActionButtons actions={actions} press={press} busy={busy} compact />
      </div>
      {reason ? <p className={styles.reason}>{reason}</p> : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
