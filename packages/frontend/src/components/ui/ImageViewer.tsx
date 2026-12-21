import { useEffect, useRef } from "react";
import { useBackend } from "../backendScope";
import styles from "./ImageViewer.module.css";

interface Props {
  open: boolean;
  /** The message's images, in order. */
  ids: string[];
  /** The one showing. */
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  /** "You · Refine · 10:41". */
  caption?: string;
  /** Where an id's picture comes from; the pasted images' URL when left out (a chat's scratch files give their own). */
  src?: (id: string) => string;
}

/**
 * A sent image at full size (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, Showing them): a `<dialog>`
 * opened with showModal(), fitted to the window, with "1 of 2", the caption, ‹ and › (and the arrow keys) through the
 * message's images, no wrap-around, and Close or Esc. Open, it carries `data-takes-escape`, so Esc stops no chat's
 * reply. Nothing in it moves.
 */
export function ImageViewer({ open, ids, index, onIndex, onClose, caption, src }: Props) {
  const { api } = useBackend();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const last = ids.length - 1;
  const step = (by: number) => {
    const next = index + by;
    if (next >= 0 && next <= last) onIndex(next);
  };

  return (
    <dialog
      ref={ref}
      className={styles.viewer}
      aria-label="Image"
      data-takes-escape={open || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          step(-1);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          step(1);
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && ids[index] ? (
        <div className={styles.inner}>
          <div className={styles.stage}>
            <img className={styles.image} src={src ? src(ids[index]) : api.imageUrl(ids[index])} alt={`Image ${index + 1} of ${ids.length}`} />
          </div>
          <div className={styles.bar}>
            <button type="button" className={styles.button} aria-label="Previous image" disabled={index === 0} onClick={() => step(-1)}>
              ‹
            </button>
            <div className={styles.info}>
              <span className={styles.count}>
                {index + 1} of {ids.length}
              </span>
              {caption ? <span className={styles.caption}>{caption}</span> : null}
            </div>
            <button type="button" className={styles.button} aria-label="Next image" disabled={index === last} onClick={() => step(1)}>
              ›
            </button>
            <button type="button" className={styles.close} onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
