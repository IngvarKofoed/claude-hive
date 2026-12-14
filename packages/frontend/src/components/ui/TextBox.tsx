import { useCallback, useRef, type ComponentPropsWithRef, type KeyboardEvent, type Ref } from "react";
import { useTouch } from "../phone";
import { useFileMentions, type TextBoxFiles } from "./FileMentions";
import { NO_PASSWORD_MANAGERS } from "./noPasswordManagers";
import styles from "./FileMentions.module.css";

export type { TextBoxFiles } from "./FileMentions";

interface Props extends ComponentPropsWithRef<"textarea"> {
  /** What the box's button does. */
  onSend: () => void;
  /** Whether the box's button is enabled right now: the same value its `disabled` is worked out from. */
  canSend: boolean;
  /**
   * Turns on the @ list of the repo's files (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md): which
   * files, where the list opens, and the class of the wrapper that then holds the textarea. Without it the box is a
   * bare textarea, as it always was.
   */
  files?: TextBoxFiles;
}

/** Sets both refs: the box's own, and the caller's, object or callback. */
function useMergedRef<T>(own: { current: T | null }, theirs: Ref<T> | undefined): (node: T | null) => void {
  return useCallback(
    (node: T | null) => {
      own.current = node;
      if (typeof theirs === "function") theirs(node);
      else if (theirs) theirs.current = node;
    },
    [own, theirs],
  );
}

/**
 * Every multi-line text box on the page (docs/DESIGN-PRINCIPLES.md, Keys). Enter, and Cmd/Ctrl/Alt+Enter, press the
 * box's button; Shift+Enter makes a new line. While the button is greyed out, Enter does nothing at all, and while an
 * input method is picking a word, its Enter only picks the word. It adds no class: each box keeps its own look. It
 * carries the password managers' ignore attributes, which a caller can't turn off. On touch, with no hover, Enter makes a
 * new line and only the button sends (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Touch).
 *
 * With `files`, its @ list's keys come first: while the list is open, Enter and Tab pick, and while it's still looking
 * they do nothing, so Enter never sends then; Esc closes the list before anything else takes it.
 */
export function TextBox({ onSend, canSend, onKeyDown, files, ref, ...rest }: Props) {
  const touch = useTouch();
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const mergedRef = useMergedRef(boxRef, ref);
  const mentions = useFileMentions(files, !!rest.disabled, rest.value, boxRef);

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (mentions.keyDown(event, touch)) return;
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key !== "Enter" || event.shiftKey) return; // Shift+Enter: the browser's new line
    if (touch) return; // a phone's Return key: a new line
    // An IME is picking a word. Safari ends the composition before this keydown arrives, with keyCode 229.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (canSend) onSend();
  }

  if (!files) return <textarea {...rest} ref={mergedRef} {...NO_PASSWORD_MANAGERS} onKeyDown={keyDown} />;

  const { onChange, onSelect, onFocus, onBlur, onKeyUp } = rest;
  return (
    <div
      className={[styles.wrap, files.className].filter(Boolean).join(" ")}
      data-place={files.place}
      data-takes-escape={mentions.takesEscape || undefined}
    >
      <textarea
        {...rest}
        {...mentions.boxAria}
        ref={mergedRef}
        {...NO_PASSWORD_MANAGERS}
        onKeyDown={keyDown}
        onChange={(event) => {
          onChange?.(event);
          mentions.readCaret();
        }}
        onSelect={(event) => {
          onSelect?.(event);
          mentions.readCaret();
        }}
        onFocus={(event) => {
          onFocus?.(event);
          mentions.setFocused(true);
          mentions.readCaret();
        }}
        onBlur={(event) => {
          onBlur?.(event);
          mentions.setFocused(false);
        }}
        onKeyUp={(event) => {
          onKeyUp?.(event);
          mentions.readCaret();
        }}
      />
      {mentions.list}
    </div>
  );
}
