/**
 * The card page's dock on the phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Card page). The
 * frame draws an empty slot under the page's scrolling part, and a lane view puts its actions there once, through a
 * portal: the chat's footer in Refine, Mockup and Spec, Try it's feedback form, and the lane bar's actions elsewhere. The
 * slot stays put on both tabs, since the chat that fills it stays mounted while its tab is hidden.
 */
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Dock } from "./ui/Dock";

export interface CardDockValue {
  /** Where the dock's content goes; null off the phone, and before the frame has drawn it. */
  slot: HTMLElement | null;
  /** The phone's scrolling part of the page, under the header, where the band, the tabs and the panes scroll. */
  scroller: HTMLElement | null;
}

const CardDockContext = createContext<CardDockValue>({ slot: null, scroller: null });

export const CardDockProvider = CardDockContext.Provider;

export function useCardDock(): CardDockValue {
  return useContext(CardDockContext);
}

/** Its children in the dock, folding while its text box has focus when `folds`; nothing without a slot. */
export function DockPortal({ children, folds = false }: { children: ReactNode; folds?: boolean }) {
  const { slot } = useCardDock();
  if (!slot) return null;
  return createPortal(
    <Dock folds={folds} role="region" aria-label="The lane's actions">
      {children}
    </Dock>,
    slot,
  );
}
