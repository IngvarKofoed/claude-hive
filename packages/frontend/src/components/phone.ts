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
 * The visible screen, written once for every page (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md,
 * The visible screen): the visual viewport's height as `--viewport-height` and its top as `--viewport-top`, on `<html>`
 * with `style.setProperty`, at mount and again on the visual viewport's `resize` and `scroll`. iOS shrinks the visual
 * viewport for the keyboard and pans it (`offsetTop`) to reveal a focused field, and leaves the layout viewport as it
 * was. The sheets and the phone's two shells (the card's lane view and a project chat) are placed by both values: the
 * shells are fixed at `--viewport-top` and `--viewport-height` tall, so they follow iOS's pan as the sheets do and sit
 * right on the keyboard (docs/specs/2026-12-08-reply-box-stays-on-the-ios-keyboard.md; docs/DESIGN-PRINCIPLES.md, a
 * length CSS can't know). It runs on every width: only phone rules read the values. Mounted once, as
 * `<VisibleScreen />` in main.tsx, so no page can forget it.
 */
export function useVisibleScreen(): void {
  useEffect(() => {
    const viewport = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const write = () => {
      root.style.setProperty("--viewport-height", `${Math.round(viewport.height)}px`);
      root.style.setProperty("--viewport-top", `${Math.round(viewport.offsetTop)}px`);
    };
    write();
    viewport.addEventListener("resize", write);
    viewport.addEventListener("scroll", write);
    return () => {
      viewport.removeEventListener("resize", write);
      viewport.removeEventListener("scroll", write);
      root.style.removeProperty("--viewport-height");
      root.style.removeProperty("--viewport-top");
    };
  }, []);
}

/**
 * How long the visible screen stays still before it counts as settled: iOS resizes the visual viewport in steps while
 * the keyboard slides, and a sheet scrolls its focused field into view once it's done (components/ui/Sheet.tsx), then
 * Add project's folder list a frame later (components/ProjectPathInput.tsx).
 */
export const VISIBLE_SCREEN_SETTLE_MS = 100;

/**
 * Keeps a list that opens under a field, and the field, in view above the keyboard while `on` is true: the list is
 * scrolled into view, then the field, so the field wins when both don't fit. When it turns on, when `content` changes,
 * and a frame after the visible screen settles from a resize, so after a sheet's own scroll of its focused field
 * (components/ui/Sheet.tsx), whose listener was added first. Add project's folder list
 * (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, The focused field) and a form box's @ list
 * (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md) use it on the phone.
 */
export function useRevealAboveKeyboard(
  on: boolean,
  list: RefObject<HTMLElement | null>,
  field: RefObject<HTMLElement | null>,
  content: unknown,
): void {
  useEffect(() => {
    if (!on) return;
    const reveal = () => {
      list.current?.scrollIntoView?.({ block: "nearest" });
      field.current?.scrollIntoView?.({ block: "nearest" });
    };
    reveal();
    const viewport = window.visualViewport;
    if (!viewport) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    const resized = () => {
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      timer = setTimeout(() => {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          reveal();
        });
      }, VISIBLE_SCREEN_SETTLE_MS);
    };
    viewport.addEventListener("resize", resized);
    return () => {
      viewport.removeEventListener("resize", resized);
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [on, list, field, content]);
}

/** The input types you type in: a field of one of these, or a textarea, is a text field. */
const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel", "password", "number"]);

/**
 * The text field that has focus inside `middle`, or null: a textarea, or an input you type in (an input with no type
 * reads as "text"), and not inside a `<dialog>` within `middle`, since a sheet reveals its own.
 */
function focusedFieldIn(middle: HTMLElement): HTMLElement | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !middle.contains(focused)) return null;
  const text =
    focused instanceof HTMLTextAreaElement ||
    (focused instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(focused.type.toLowerCase()));
  if (!text) return null;
  const dialog = focused.closest("dialog");
  return dialog && middle.contains(dialog) ? null : focused;
}

/**
 * Keeps the text field that takes the cursor in a phone shell's scrolling middle in view above the keyboard, as a sheet
 * keeps its own (components/ui/Sheet.tsx): the card's lane view and a project chat's log
 * (docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md, Revealing the focused field). A field reveals at
 * once when it takes focus, and again once the visible screen settles after it, `VISIBLE_SCREEN_SETTLE_MS` after the
 * last visual viewport resize or scroll in that moment; after a resize while it has focus, once that settles; and a
 * frame after each `input` from it. A scroll on its own, outside the moment after a focus, reveals nothing, so a drag on
 * the header or the dock never pulls the middle back. The reveal is `scrollIntoView({ block: "nearest" })`, so a field
 * in view stays put. Fields in a `<dialog>` and outside `middle` are left to their own code, and a null `middle` does
 * nothing. `useRevealAboveKeyboard` still runs a frame after the settle, so an open list under the field keeps the last
 * word.
 */
export function useRevealFocusedField(middle: HTMLElement | null): void {
  useEffect(() => {
    const viewport = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!middle || !viewport) return;
    const reveal = () => focusedFieldIn(middle)?.scrollIntoView?.({ block: "nearest" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    // The moment after a focus, while iOS may pan the visual viewport to the field: a scroll then counts as settling.
    let focusWindow = false;
    const settleLater = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        focusWindow = false;
        reveal();
      }, VISIBLE_SCREEN_SETTLE_MS);
    };
    const focused = () => {
      if (!focusedFieldIn(middle)) return;
      reveal();
      focusWindow = true;
      settleLater();
    };
    const resized = () => {
      if (focusedFieldIn(middle)) settleLater();
    };
    const scrolled = () => {
      if (focusWindow) settleLater();
    };
    const typed = (event: Event) => {
      if (event.target !== document.activeElement || !focusedFieldIn(middle)) return;
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = undefined;
        reveal();
      });
    };
    middle.addEventListener("focusin", focused);
    middle.addEventListener("input", typed);
    viewport.addEventListener("resize", resized);
    viewport.addEventListener("scroll", scrolled);
    return () => {
      middle.removeEventListener("focusin", focused);
      middle.removeEventListener("input", typed);
      viewport.removeEventListener("resize", resized);
      viewport.removeEventListener("scroll", scrolled);
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [middle]);
}

/** The root writer of the visible screen, `useVisibleScreen()`, as an element that draws nothing. */
export function VisibleScreen(): null {
  useVisibleScreen();
  return null;
}
