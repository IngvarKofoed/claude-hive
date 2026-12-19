import { useEffect, useState } from "react";
import { canPark, parkQuestion, parkWaitCard, type CardDetail } from "@hive/shared";
import { useBackend } from "./backendScope";
import { ConfirmRow } from "./ConfirmRow";
import styles from "./ParkCard.module.css";

interface Props {
  detail: CardDetail;
  /** The question is open: the card's ☰ opens it. */
  open: boolean;
  /** The question was dismissed: Cancel, Escape, a park that went through, or the card leaving Refine through Try it. */
  onClose: () => void;
  /** Park's call started (true) or settled (false): the band greys ☰'s Park and Delete card meanwhile. */
  onBusy: (busy: boolean) => void;
  /** Read the card again, once it's parked. */
  reload: () => Promise<void>;
  /** The card is parked and read again: back to Home when it was opened from there. */
  onParked: () => void;
}

/**
 * Park on the card page: the question ☰'s Park opens in the band, where Delete card asks its own, drawn as today's
 * neutral confirm row, since Park keeps everything on the branch (docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md).
 * A refusal stays under the question. An idle question closes when the card leaves Refine through Try it; a park whose
 * call runs stays, whatever the lane, since its own move to Ideas usually arrives before its answer.
 */
export function ParkCard({ detail, open, onClose, onBusy, reload, onParked }: Props) {
  const { api } = useBackend();
  const [parking, setParking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The question as it was when Park was pressed: Park's own move to Ideas arrives before its answer, and the question
  // mustn't change under "Parking…".
  const [asked, setAsked] = useState<string | null>(null);
  const parkable = canPark(detail.lane);
  // On a plan's wait, the question names the card the idea will wait for, as the wait line's Park does
  // (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Park).
  const question = parkQuestion(
    detail.branch,
    parkWaitCard({ lane: detail.lane, turnRunning: detail.turnRunning, lastChat: detail.chat.at(-1) ?? null }),
  );
  const stale = open && !parking && !parkable;

  useEffect(() => {
    if (stale) onClose();
  }, [stale, onClose]);

  // A question closed from outside (the other question chosen, or a lane change) opens fresh next time.
  useEffect(() => {
    if (!open) setError(null);
  }, [open]);

  async function park() {
    setAsked(question);
    setParking(true);
    setError(null);
    onBusy(true);
    try {
      await api.park(detail.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not park the card.");
      setParking(false);
      onBusy(false);
      return;
    }
    setParking(false);
    onBusy(false);
    onClose();
    await reload();
    onParked();
  }

  if (!open || (!parking && !parkable)) return null;

  return (
    <div className={styles.row}>
      <ConfirmRow
        action={{ label: "Park", confirm: parking && asked ? asked : question }}
        onConfirm={() => void park()}
        onCancel={() => {
          setError(null);
          onClose();
        }}
        busy={parking}
        busyLabel="Parking…"
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
