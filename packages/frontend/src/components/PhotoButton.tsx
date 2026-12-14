import { useRef } from "react";
import { useTouch } from "./phone";
import type { ImageTrayState } from "./useImageTray";
import styles from "./PhotoButton.module.css";

interface Props {
  tray: ImageTrayState;
  /** `icon` starts the dock's row; `form` is the "Add a photo" button under a form's box. */
  variant: "icon" | "form";
  disabled?: boolean;
}

function PhotoIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10.5" r="1.8" />
      <path d="M21 16l-5-5-8 8" />
    </svg>
  );
}

/**
 * Picks photos on a touch device (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md, In the boxes). Shown only
 * under `useTouch()`; the Mac pastes and drops. The file input is a literal one, hidden behind the button.
 */
export function PhotoButton({ tray, variant, disabled = false }: Props) {
  const touch = useTouch();
  const input = useRef<HTMLInputElement>(null);
  if (!touch) return null;
  return (
    <>
      <button
        type="button"
        className={styles.button}
        data-variant={variant}
        disabled={disabled}
        aria-label={variant === "icon" ? "Add a photo" : undefined}
        onClick={() => input.current?.click()}
      >
        {variant === "icon" ? <PhotoIcon /> : "Add a photo"}
      </button>
      <input
        ref={input}
        className={styles.file}
        type="file"
        accept="image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        data-testid="photo-input"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) tray.add(files);
        }}
      />
    </>
  );
}
