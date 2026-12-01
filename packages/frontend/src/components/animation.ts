/**
 * The animation choice (docs/specs/2026-11-30-empty-home-animation.md,
 * docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md): when Home plays its Game of Life, Off, When
 * nothing waits for you (`empty`) or Always, kept in this browser like the theme, and whether macOS asks for reduced
 * motion. Hooks only, no provider: each reader keeps its own state and follows other tabs through `storage` events. A
 * choice storage refused is kept in this module for the rest of the visit, so Home still reads what Settings set.
 */
import { useCallback, useEffect, useState } from "react";

export const ANIMATION_KEY = "hive.animation";

/** Off, When nothing waits for you, or Always: stored under its own name. */
export type AnimationChoice = "off" | "empty" | "always";

/**
 * A choice storage refused, or null. Home and Settings are never on screen together, so with no provider above them
 * the visit's choice lives here, where every page's hook reads it. A write storage takes clears it.
 */
let refused: AnimationChoice | null = null;

// A three-way choice: `off` and `always` read as themselves; anything else, the old switch's `on`, a missing key, an
// unknown value or a storage that throws, reads as `empty`, When nothing waits for you. A choice storage refused holds
// for the visit first.
export function readAnimation(): AnimationChoice {
  if (refused !== null) return refused;
  try {
    const stored = localStorage.getItem(ANIMATION_KEY);
    return stored === "off" || stored === "always" ? stored : "empty";
  } catch {
    return "empty";
  }
}

export function storeAnimation(choice: AnimationChoice) {
  try {
    localStorage.setItem(ANIMATION_KEY, choice);
    refused = null;
  } catch {
    // Remembered for this visit only, on every page.
    refused = choice;
  }
}

export function useAnimation(): [choice: AnimationChoice, setChoice: (choice: AnimationChoice) => void] {
  const [choice, setState] = useState(readAnimation);

  // Another tab picked one, or cleared the site's storage (key null).
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === ANIMATION_KEY || event.key === null) setState(readAnimation());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Stored first, then held in state, so a refused write still holds for the visit.
  const setChoice = useCallback((next: AnimationChoice) => {
    storeAnimation(next);
    setState(next);
  }, []);

  return [choice, setChoice];
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** macOS's Reduce motion, or null where the browser can't tell (jsdom has no matchMedia). */
function reducedMotionQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(REDUCED_MOTION_QUERY);
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => reducedMotionQuery()?.matches ?? false);

  useEffect(() => {
    const query = reducedMotionQuery();
    if (!query) return;
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return reduced;
}
