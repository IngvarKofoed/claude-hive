/**
 * The phone (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, The phone layout; docs/DESIGN-PRINCIPLES.md,
 * Phone). The layout is a width: at 40rem and under, CSS media queries in each module restyle, and `usePhone()` lets a
 * component change its structure (tabs, sheets, the dock). Touch is an input check, `useTouch()`: Enter makes a new
 * line and the reply box doesn't take the cursor on arrival. A narrow Mac window gets the phone layout and keeps its
 * keys. Both are read live through matchMedia, like `useReducedMotion()`, and are false where the browser can't tell.
 */
import { useEffect, useState, type RefObject } from "react";

/** The phone breakpoint, as every module's media query writes it. */
export const PHONE_QUERY = "(max-width: 40rem)";
export const TOUCH_QUERY = "(hover: none) and (pointer: coarse)";

function query(text: string): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(text);
}

function useMediaQuery(text: string): boolean {
  const [matches, setMatches] = useState(() => query(text)?.matches ?? false);

  useEffect(() => {
    const list = query(text);
    if (!list) return;
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(list.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [text]);

  return matches;
}

/** The window is 40rem wide or less: the phone layout. */
export const usePhone = () => useMediaQuery(PHONE_QUERY);

/** The page is used by touch, with no hover: a phone or a tablet. */
export const useTouch = () => useMediaQuery(TOUCH_QUERY);

/**
 * Writes the visible viewport's height as `--viewport-height` on the element, with `style.setProperty`, and again as it
 * changes: the phone shell's height follows it, so the dock sits right above the keyboard on iOS, which shrinks the
 * visual viewport and leaves the layout viewport as it was (docs/DESIGN-PRINCIPLES.md, a length CSS can't know).
 */
export function useViewportHeight(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = ref.current;
    const viewport = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!element || !viewport) return;
    const write = () => element.style.setProperty("--viewport-height", `${Math.round(viewport.height)}px`);
    write();
    viewport.addEventListener("resize", write);
    return () => {
      viewport.removeEventListener("resize", write);
      element.style.removeProperty("--viewport-height");
    };
  }, [ref]);
}
