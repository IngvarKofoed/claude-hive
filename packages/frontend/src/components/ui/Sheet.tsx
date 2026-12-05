import { useEffect, useId, useRef, type ReactNode } from "react";
import { useReducedMotion } from "../animation";
import { VISIBLE_SCREEN_SETTLE_MS } from "../phone";
import styles from "./Sheet.module.css";

interface Props {
  open: boolean;
  /** Esc, the scrim, the close button, or anything else that closes it. */
  onClose: () => void;
  title: string;
  /** Full height, for a form such as New idea; otherwise as tall as what it holds, up to most of the screen. */
  full?: boolean;
  /** A form's body: wider gaps and the phone's gutter. */
  form?: boolean;
  /** Buttons beside the title, before Close. */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * A bottom sheet on the phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout): the
 * ☰ menus, the lane list, New idea, a chat's list and its forms. A `<dialog>` opened with showModal(), which brings the
 * focus trap and an inert page with it. While open it carries `data-takes-escape`, so Esc closes it and stops no chat.
 * It slides up, and under Reduce motion it appears without sliding. Its content is drawn only while it's open. Its
 * bottom edge is the visible screen's, so it ends on the keyboard, and once the visible screen settles after a change,
 * the field that has focus inside it is scrolled into view
 * (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, Sheets and The focused field).
 */
export function Sheet({ open, onClose, title, full = false, form = false, actions, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const still = useReducedMotion();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // iOS focuses the field first, then shrinks the visual viewport for the keyboard, then the sheet moves with it: once
  // that settles, the focused field is brought back into view.
  useEffect(() => {
    const viewport = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!open || !viewport) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settled = () => {
      timer = undefined;
      const dialog = ref.current;
      const focused = document.activeElement;
      if (!dialog || !(focused instanceof HTMLElement) || focused === dialog || !dialog.contains(focused)) return;
      focused.scrollIntoView({ block: "nearest" });
    };
    const resized = () => {
      clearTimeout(timer);
      timer = setTimeout(settled, VISIBLE_SCREEN_SETTLE_MS);
    };
    viewport.addEventListener("resize", resized);
    return () => {
      viewport.removeEventListener("resize", resized);
      clearTimeout(timer);
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      data-full={full || undefined}
      data-still={still || undefined}
      data-takes-escape={open || undefined}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      // The browser's own Esc, where the keydown above didn't catch it.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A click on the scrim lands on the dialog itself; everything inside it lands on its content.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <div className={styles.inner}>
          <span className={styles.grabber} aria-hidden="true" />
          <div className={styles.head}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {actions}
            <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
          <div className={styles.body} data-form={form || undefined}>
            {children}
          </div>
        </div>
      )}
    </dialog>
  );
}
