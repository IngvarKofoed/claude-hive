import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { CardDetail } from "@hive/shared";
import { useBackend } from "./backendScope";
import type { BinnedState } from "./BinnedLine";
import { deleteQuestion } from "./deleteText";
import { ChainList } from "./WaitsForLine";
import { Button } from "./ui/Button";
import styles from "./DeleteCard.module.css";

interface Props {
  detail: CardDetail;
  /** The card was deleted, here or in another tab. */
  gone: boolean;
  /** The confirm row is open: the card's ☰ menu opens it. */
  confirming: boolean;
  /** The confirm row was dismissed: Cancel, Escape, or a delete that failed and was backed out of. */
  onClose: () => void;
  /**
   * Fetch the card again after a refused delete: the server refuses one whose ideas changed since the question was
   * drawn, and the question must then name them as they are now.
   */
  onRefresh?: () => void;
  /** The delete's call started (true) or was refused (false): the band greys ☰'s Park and Delete card meanwhile. */
  onBusy?: (busy: boolean) => void;
}

/**
 * Delete card on the card page: the confirm row the ☰ menu's Delete card opens, naming what goes. The card goes to the
 * bin, and the board opens with the entry in its location state, for its Undo line
 * (docs/specs/2026-12-14-bin-for-deleted-cards.md).
 */
export function DeleteCard({ detail, gone, confirming, onClose, onRefresh, onBusy }: Props) {
  const { api, backend } = useBackend();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Deleted elsewhere: back to the board. This tab's own delete decides for itself once its answer is in, since the
  // card.deleted event usually arrives before the answer that carries the bin entry.
  useEffect(() => {
    if (gone && !deleting) navigate("/board");
  }, [gone, deleting, navigate]);

  function close() {
    setError(null);
    onClose();
  }

  // A question closed from outside (☰'s Park chosen instead) opens fresh next time.
  useEffect(() => {
    if (!confirming) setError(null);
  }, [confirming]);

  useEffect(() => {
    if (!confirming || deleting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, deleting, onClose]);

  async function remove() {
    setDeleting(true);
    setError(null);
    onBusy?.(true);
    try {
      const result = await api.deleteCard(detail.id, detail.waitedBy.map((entry) => entry.id));
      // The board shows the Undo line for the bin of the card's own machine.
      navigate("/board", { state: { binned: result.entry, binnedOn: backend.base } satisfies BinnedState });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the card.");
      setDeleting(false);
      onBusy?.(false);
      onRefresh?.();
    }
  }

  if (!confirming) return null;

  return (
    <div className={styles.panel} role="group" aria-label="Delete this card" data-takes-escape>
      <p>{deleteQuestion(detail, "page", detail.waitedBy)}</p>
      <ChainList chain={detail.waitedBy} />
      <div className={styles.actions}>
        <Button compact variant="primary" disabled={deleting} onClick={() => void remove()}>
          {deleting ? "Deleting…" : "Delete"}
        </Button>
        <Button compact disabled={deleting} onClick={close}>
          Cancel
        </Button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
