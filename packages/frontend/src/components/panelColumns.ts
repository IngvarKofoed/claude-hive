import { useLayoutEffect, useRef, useState } from "react";

// How many columns By project lays its panels out in (docs/specs/2026-11-29-by-project-columns-follow-the-number-of.md).
// The count depends on the projects and the width together, which no CSS rule can combine, so it's worked out here
// and reaches Board.module.css as the panels' data-cols attribute.

/** The most panel columns By project shows; Board.module.css has one rule per count up to it. */
export const MAX_PANEL_COLUMNS = 12;

/** How many panels of `minWidth` fit across `width` with `gap` between them, from 1 to MAX_PANEL_COLUMNS (see the spec above). */
export function panelsFit(width: number, minWidth: number, gap: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(minWidth) || !Number.isFinite(gap) || minWidth + gap <= 0) return 1;
  return Math.min(MAX_PANEL_COLUMNS, Math.max(1, Math.floor((width + gap) / (minWidth + gap))));
}

/** The panel columns for `count` projects where `fit` fit across: as few rows as fit, then as few columns as fill them (see the spec above). */
export function panelColumns(count: number, fit: number): number {
  const across = Math.max(1, fit);
  if (count <= across) return Math.max(1, count);
  return Math.ceil(count / Math.ceil(count / across));
}

// The panels' own width: the page's padding and a classic scrollbar are already outside the element, which has no
// padding or border of its own. A token or width that can't be read (jsdom) gives a fit of 1.
function measure(el: HTMLElement): number {
  const style = window.getComputedStyle(el);
  return panelsFit(
    el.getBoundingClientRect().width,
    parseFloat(style.getPropertyValue("--board-panel-min-width")),
    parseFloat(style.columnGap),
  );
}

/**
 * Watches the element its ref is put on and returns how many panels fit across it. The state is the fit, not the
 * width, so a window drag re-renders only at a threshold; a height change (cards added, a landed list opened) never
 * does. The ref is a callback because By project's panels mount and unmount with the layout switch.
 */
export function usePanelsFit(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [fit, setFit] = useState(1);
  const last = useRef(1);

  // A layout effect, so the first By project frame is measured and corrected before it's painted.
  useLayoutEffect(() => {
    if (!el) return;
    const update = () => {
      const next = measure(el);
      if (next === last.current) return;
      last.current = next;
      setFit(next);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);

  return [setEl, fit];
}
