import { useEffect, useRef, type RefObject } from "react";
import type { PendingItem } from "@hive/shared";
import { useTouch } from "./phone";

/** A field you may be typing in: the reply box never takes focus from one (`document.activeElement`). */
export const TYPING_FIELD = "input, textarea, select";

/**
 * Whether a chat's pending item leaves the cursor free to arrive: nothing waits, or a question you chose to talk over
 * (`talking`), which has no card and whose words go in the box (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md).
 */
export function noOpenQuestion(pending: PendingItem | null | undefined): boolean {
  return !pending || (pending.kind === "question" && pending.talking === true);
}

/**
 * Puts the cursor in a chat's reply box when you arrive at the chat, and at no other time
 * (docs/specs/2026-12-01-cursor-in-the-reply-box-when-a-chat-open.md; docs/DESIGN-PRINCIPLES.md, Keys).
 *
 * `arrival` names what you arrived at, and is null until it has loaded. The hook decides once per key, when the key
 * first appears: it focuses the box, without scrolling, if `allowed` (nothing waits, and the box isn't greyed) and no
 * other `input`, `textarea` or `select` has focus. A key that arrives while focus isn't allowed is still used up, so a
 * question answered or a review that ends later never moves the cursor. Without a box (`ref.current` null), nothing
 * happens. On touch it does nothing at all, so opening a card doesn't throw up the keyboard
 * (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Touch).
 */
export function useFocusOnArrival(ref: RefObject<HTMLTextAreaElement | null>, arrival: string | null, allowed: boolean): void {
  const handled = useRef<string | null>(null);
  const touch = useTouch();

  useEffect(() => {
    if (arrival === null || arrival === handled.current) return;
    handled.current = arrival;
    if (!allowed || touch) return;
    const box = ref.current;
    if (!box) return;
    const focused = document.activeElement;
    if (focused && focused !== box && focused.matches(TYPING_FIELD)) return;
    box.focus({ preventScroll: true });
  }, [ref, arrival, allowed, touch]);
}
