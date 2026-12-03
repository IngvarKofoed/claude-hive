import type { ComponentPropsWithRef, KeyboardEvent } from "react";
import { useTouch } from "../phone";
import { NO_PASSWORD_MANAGERS } from "./noPasswordManagers";

interface Props extends ComponentPropsWithRef<"textarea"> {
  /** What the box's button does. */
  onSend: () => void;
  /** Whether the box's button is enabled right now: the same value its `disabled` is worked out from. */
  canSend: boolean;
}

/**
 * Every multi-line text box on the page (docs/DESIGN-PRINCIPLES.md, Keys). Enter, and Cmd/Ctrl/Alt+Enter, press the
 * box's button; Shift+Enter makes a new line. While the button is greyed out, Enter does nothing at all, and while an
 * input method is picking a word, its Enter only picks the word. It adds no class: each box keeps its own look. It
 * carries the password managers' ignore attributes, which a caller can't turn off. On touch, with no hover, Enter makes a
 * new line and only the button sends (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Touch).
 */
export function TextBox({ onSend, canSend, onKeyDown, ...rest }: Props) {
  const touch = useTouch();

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key !== "Enter" || event.shiftKey) return; // Shift+Enter: the browser's new line
    if (touch) return; // a phone's Return key: a new line
    // An IME is picking a word. Safari ends the composition before this keydown arrives, with keyCode 229.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (canSend) onSend();
  }

  return <textarea {...rest} {...NO_PASSWORD_MANAGERS} onKeyDown={keyDown} />;
}
