import type { HTMLAttributes } from "react";
import styles from "./Dock.module.css";

interface Props extends HTMLAttributes<HTMLDivElement> {
  /** While its text box has focus, the dock folds to the box and Send: what carries `DOCK_FOLDS` hides. */
  folds?: boolean;
}

/** Spread on what the dock hides while its text box has focus: the status line and the lane's actions. */
export const DOCK_FOLDS = { "data-dock-fold": "" } as const;

/**
 * The phone's dock (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Card page): always at the bottom,
 * in thumb reach, above the safe area. On a card it holds the lane's actions once, and in a chat the reply box with Send.
 */
export function Dock({ folds = false, className, ...rest }: Props) {
  return <div {...rest} className={[styles.dock, className].filter(Boolean).join(" ")} data-folds={folds || undefined} />;
}
