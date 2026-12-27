import type { ReactNode } from "react";
import { useTouch } from "./phone";
import type { ImageTrayState } from "./useImageTray";
import styles from "./ImageTray.module.css";

/** A size as KB or MB: "12 KB", "1.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** A document: the icon on a file's chip. */
export function FileIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

/**
 * The images in a box, as a row of thumbnails above it, each with a ✕, dimmed while it uploads; the red line for what
 * didn't go in; and the line a drag shows (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, In the boxes).
 */
export function ImageTray({ tray, disabled = false }: { tray: ImageTrayState; disabled?: boolean }) {
  const { images, attachments, error, dragging } = tray;
  if (images.length === 0 && attachments.length === 0 && !error && !dragging) return null;
  const remove = (key: string, what: string) => (
    <button type="button" className={styles.remove} aria-label={what} disabled={disabled} onClick={() => tray.remove(key)}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <path d="M2 2l6 6M8 2l-6 6" />
      </svg>
    </button>
  );
  return (
    <div className={styles.tray}>
      {images.length > 0 ? (
        <ul className={styles.thumbs}>
          {images.map((image) => (
            <li key={image.key} className={styles.thumb} data-state={image.state}>
              <img className={styles.image} src={image.previewUrl} alt="Image to send" />
              {remove(image.key, "Remove image")}
            </li>
          ))}
        </ul>
      ) : null}
      {attachments.length > 0 ? (
        <ul className={styles.chips}>
          {attachments.map((file) => (
            <li key={file.key} className={styles.chip} data-state={file.state}>
              <FileIcon />
              <span className={styles.name} title={file.name}>
                {file.name}
              </span>
              <span className={styles.size}>{formatBytes(file.bytes ?? 0)}</span>
              {remove(file.key, `Remove ${file.name ?? "file"}`)}
            </li>
          ))}
        </ul>
      ) : null}
      {dragging ? <p className={styles.drop}>Drop to add it</p> : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** "Paste or drop images or files", at the end of a box's label row; nothing on touch, where the photo button is the way in. */
export function ImageHint() {
  const touch = useTouch();
  if (touch) return null;
  return <span className={styles.hint}>Paste or drop images or files</span>;
}

interface FieldProps {
  tray: ImageTrayState;
  /** The box's label, in the row the hint ends; left out, the row holds only the hint. */
  label?: ReactNode;
  /** Gives the label its text style when the box's own form doesn't style it from the parent. */
  labelClassName?: string;
  htmlFor?: string;
  className?: string;
  /** The box is locked: paste and drops add nothing, and its images' ✕ are greyed. */
  disabled?: boolean;
  children: ReactNode;
}

/**
 * A box with its images: the label row with the hint, the tray, then the box. It takes paste and drops anywhere inside,
 * and shows the dashed ring while an image is dragged over it.
 */
export function ImageField({ tray, label, labelClassName, htmlFor, className, disabled = false, children }: FieldProps) {
  const touch = useTouch();
  return (
    <div className={[styles.field, className].filter(Boolean).join(" ")} data-dragging={tray.dragging || undefined} {...(disabled ? {} : tray.handlers)}>
      {label !== undefined || !touch ? (
        <div className={styles.labelRow}>
          {label !== undefined ? (
            <label className={labelClassName} htmlFor={htmlFor}>
              {label}
            </label>
          ) : null}
          <ImageHint />
        </div>
      ) : null}
      <ImageTray tray={tray} disabled={disabled} />
      {children}
    </div>
  );
}
