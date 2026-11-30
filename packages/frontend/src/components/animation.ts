/**
 * The animation switch (docs/specs/2026-11-30-empty-home-animation.md): whether Home plays its Game of Life while
 * nothing waits for you, kept in this browser like the theme, and whether macOS asks for reduced motion. Hooks only,
 * no provider: each reader keeps its own state and follows other tabs through `storage` events. A choice storage
 * refused is kept in this module for the rest of the visit, so Home still reads what Settings set.
 */
import { useCallback, useEffect, useState } from "react";

export const ANIMATION_KEY = "hive.animation";

/**
 * A choice storage refused, or null. Home and Settings are never on screen together, so with no provider above them
 * the visit's choice lives here, where every page's hook reads it. A write storage takes clears it.
 */
let refused: boolean | null = null;

// On unless it was switched off: a missing key, an unknown value or a storage that throws all read as on, unless a
// choice storage refused holds for the visit.
export function readAnimation(): boolean {
  if (refused !== null) return refused;
  try {
    return localStorage.getItem(ANIMATION_KEY) !== "off";
  } catch {
    return true;
  }
}

export function storeAnimation(on: boolean) {
  try {
    localStorage.setItem(ANIMATION_KEY, on ? "on" : "off");
    refused = null;
  } catch {
    // Remembered for this visit only, on every page.
    refused = on;
  }
}

export function useAnimation(): [on: boolean, setOn: (on: boolean) => void] {
  const [on, setState] = useState(readAnimation);

  // Another tab flipped it, or cleared the site's storage (key null).
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === ANIMATION_KEY || event.key === null) setState(readAnimation());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Stored first, then held in state, so a refused write still holds for the visit.
  const setOn = useCallback((next: boolean) => {
    storeAnimation(next);
    setState(next);
  }, []);

  return [on, setOn];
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
