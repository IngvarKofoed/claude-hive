import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { CardDetail } from "@hive/shared";
import { api } from "../api/client";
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
 * Delete card on the card page: the confirm row the ☰ menu's Delete card opens, naming what goes. A clean delete goes back to the
 * board; one that left something in git says what (docs/specs/2026-11-27-delete-a-card.md).
 */
export function DeleteCard({ detail, gone, confirming, onClose, onRefresh, onBusy }: Props) {
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [left, setLeft] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Deleted elsewhere: back to the board. This tab's own delete decides for itself once its answer is in, since the
  // card.deleted event usually arrives before the answer that lists what was left behind.
  useEffect(() => {
    if (gone && left === null && !deleting) navigate("/board");
  }, [gone, left, deleting, navigate]);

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
      if (result.left.length > 0) setLeft(result.left);
      else navigate("/board");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the card.");
      setDeleting(false);
      onBusy?.(false);
      onRefresh?.();
    }
  }

  if (left) {
    return (
      <div className={styles.panel} role="status">
        <p>Deleted. Left behind, to clean up by hand:</p>
        <ul className={styles.left}>
          {left.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <Link to="/board">Back to the board</Link>
      </div>
    );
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
