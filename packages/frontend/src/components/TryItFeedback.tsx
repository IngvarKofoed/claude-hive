import { useState, type Dispatch, type SetStateAction } from "react";
import type { CardDetail, LaneActionState } from "@hive/shared";
import { api } from "../api/client";
import { ConfirmRow } from "./ConfirmRow";
import { LaneActionButtons, LaneActionNote } from "./LaneActionButtons";
import { actionOf, greyedReason, useLaneActionPress, useStillAsking, type LaneActionCalls } from "./laneActions";
import { Button } from "./ui/Button";
import { TextBox } from "./ui/TextBox";
import styles from "./TryItFeedback.module.css";

interface Props {
  detail: CardDetail;
  /** The feedback box's words: the Try it view holds them, since the lane bar's Send back sends them too. */
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  /** The Try it view's one list of lane actions. */
  actions: LaneActionState[];
  /** The view's calls: Send back's, which sends `text`. */
  calls: LaneActionCalls;
  /** Called after an action or Edit succeeds, so the page can load the card again. */
  onMoved: () => void;
  /**
   * In the phone's dock: the buttons fill the width, and your earlier feedback stays in the chat tab
   * (`EarlierFeedback`), out of the dock (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md).
   */
  docked?: boolean;
}

/**
 * Try it's feedback form, where the left column's reply box would be: your stored Send back words with Edit after a
 * failed pick, the box (or your words in its place while the spec keeper reads them), Send back with the lane's other actions, the
 * reason line, and your earlier feedback (docs/specs/2026-11-30-one-rule-for-the-card-page-s-two-columns.md, Try it).
 */
export function TryItFeedback({ detail, text, setText, actions, calls, onMoved, docked = false }: Props) {
  const { press, busy, error, confirming, confirm, cancel } = useLaneActionPress(detail.id, { calls, onMoved });
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const reading = detail.turnRunning && detail.sendBack !== null;
  const sendBack = actionOf(actions, "send-back");
  const waiting = busy || editing;
  const asking = useStillAsking(actions, confirming, cancel);
  const canSendBack = !waiting && !!sendBack?.enabled;

  function pressHere(action: LaneActionState) {
    setEditError(null);
    return press(action);
  }

  // Edit is a form control, not a lane action: it reports nothing to the page but reloads the card.
  async function edit() {
    const words = detail.sendBack?.text ?? "";
    setEditError(null);
    setEditing(true);
    try {
      await api.editSendBack(detail.id);
      // Words typed into the box since the failed pick are kept, not replaced by the old ones.
      setText((typed) => (typed.trim() ? typed : words));
      onMoved();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setEditing(false);
    }
  }

  return (
    <div className={styles.form}>
      {detail.sendBack && !reading ? (
        <div className={styles.stored}>
          <p className={styles.feedbackText}>{detail.sendBack.text}</p>
          <div>
            <Button compact disabled={waiting} onClick={() => void edit()}>
              Edit
            </Button>
          </div>
        </div>
      ) : null}
      {/* While the keeper reads, your words take the box's place; the log above already says it's reading them. */}
      {reading ? (
        <p className={styles.feedbackText}>{detail.sendBack?.text}</p>
      ) : (
        <TextBox
          className={styles.feedback}
          rows={docked ? 2 : undefined}
          aria-label="What you found"
          placeholder="What you found, if anything"
          value={text}
          // Enter presses Send back through this place's own press, so it reports the lane action as a click does.
          onSend={() => {
            if (sendBack) void pressHere(sendBack);
          }}
          canSend={canSendBack}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <LaneActionButtons actions={actions} press={pressHere} busy={waiting} fill={docked} />
      {asking ? <ConfirmRow action={asking} busy={busy} onConfirm={() => void confirm()} onCancel={cancel} /> : null}
      <LaneActionNote reason={greyedReason(actions)} error={error ?? editError} />
      {docked ? null : <EarlierFeedback detail={detail} />}
    </div>
  );
}

/** Your earlier Send back words, folded: under the form, or in the phone's chat tab. */
export function EarlierFeedback({ detail }: { detail: CardDetail }) {
  // Feedback that started an amendment is still feedback you sent: its words are listed too.
  const earlier = detail.history.tryit.flatMap((round) =>
    round.kind === "feedback" ? [round.text] : round.kind === "amendment" ? [round.amendment.words] : []);
  if (earlier.length === 0) return null;
  return (
    <details>
      <summary>Your earlier feedback</summary>
      <div className={styles.earlier}>
        {earlier.map((words, index) => (
          <div key={earlier.length - index}>
            <h4 className={styles.heading}>Feedback {earlier.length - index}</h4>
            <p className={styles.feedbackText}>{words}</p>
          </div>
        ))}
      </div>
    </details>
  );
}
