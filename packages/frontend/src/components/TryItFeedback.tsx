import { useState, type Dispatch, type SetStateAction } from "react";
import { splitImages, type CardDetail, type LaneActionState } from "@hive/shared";
import { useBackend } from "./backendScope";
import { ConfirmRow } from "./ConfirmRow";
import { LaneActionButtons, LaneActionNote } from "./LaneActionButtons";
import { actionOf, greyedReason, useLaneActionPress, useStillAsking, type LaneActionCalls } from "./laneActions";
import { ImageField } from "./ImageTray";
import { PhotoButton } from "./PhotoButton";
import { trayHolds, type ImageTrayState } from "./useImageTray";
import { Button } from "./ui/Button";
import { hiveCommandsOf } from "./hiveCommands";
import { TextBox } from "./ui/TextBox";
import { YourWords } from "./YourWords";
import styles from "./TryItFeedback.module.css";

interface Props {
  detail: CardDetail;
  /** The feedback box's words: the Try it view holds them, since the lane bar's Send back sends them too. */
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  /** The feedback box's images: the view holds them with the words, since Send back sends both. */
  tray: ImageTrayState;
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
export function TryItFeedback({ detail, text, setText, tray, actions, calls, onMoved, docked = false }: Props) {
  const { api } = useBackend();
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
      // Words or images put into the box since the failed pick are kept, not replaced by the old ones. The stored
      // text holds its images as markers: the words go in the box and the images in the tray.
      const stored = splitImages(words);
      if (text.trim() === "" && !trayHolds(tray)) {
        setText(stored.words);
        tray.set(stored.ids, stored.files);
      }
      onMoved();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setEditing(false);
    }
  }

  const box = (
    <TextBox
      className={styles.feedback}
      files={{ source: { cardId: detail.id }, place: docked ? "dock" : "above", className: styles.feedbackSlot }}
      // The buttons beside Send back, as `hive:` entries only: Try it's feedback lists no Claude Code commands.
      commands={{
        hive: hiveCommandsOf(
          actions.filter((action) => action.id !== "send-back" && action.id !== "stop").map((action) => (waiting ? { ...action, enabled: false } : action)),
          (action) => void pressHere(action),
        ),
        claude: null,
        cards: { cardId: detail.id },
        place: docked ? "dock" : "above",
      }}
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
  );

  return (
    <div className={styles.form}>
      {detail.sendBack && !reading ? (
        <div className={styles.stored}>
          <YourWords text={detail.sendBack.text} caption={{ who: "You", lane: "tryit" }}>
            {(words) => <p className={styles.feedbackText}>{words}</p>}
          </YourWords>
          <div>
            <Button compact disabled={waiting} onClick={() => void edit()}>
              Edit
            </Button>
          </div>
        </div>
      ) : null}
      {/* While the keeper reads, your words take the box's place; the log above already says it's reading them. */}
      {reading ? (
        <YourWords text={detail.sendBack?.text ?? ""} caption={{ who: "You", lane: "tryit" }}>
          {(words) => <p className={styles.feedbackText}>{words}</p>}
        </YourWords>
      ) : (
        <ImageField tray={tray}>
          {docked ? (
            <div className={styles.dockRow}>
              <PhotoButton tray={tray} variant="icon" />
              {box}
            </div>
          ) : (
            <>
              {box}
              <PhotoButton tray={tray} variant="form" />
            </>
          )}
        </ImageField>
      )}
      <LaneActionButtons actions={actions} press={pressHere} busy={waiting} fill={docked} />
      {asking ? <ConfirmRow action={asking} busy={busy} onConfirm={(choice) => void confirm(choice)} onCancel={cancel} /> : null}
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
            <YourWords text={words} caption={{ who: "You", lane: "tryit" }}>
              {(shown) => <p className={styles.feedbackText}>{shown}</p>}
            </YourWords>
          </div>
        ))}
      </div>
    </details>
  );
}
