import { useCallback, useRef, type ComponentPropsWithRef, type KeyboardEvent, type Ref } from "react";
import { useTouch } from "../phone";
import { useCommands, type TextBoxCommands } from "./CommandList";
import { useCardPicks } from "./CardPicks";
import { useFileMentions, type TextBoxFiles } from "./FileMentions";
import { NO_PASSWORD_MANAGERS } from "./noPasswordManagers";
import styles from "./FileMentions.module.css";

export type { TextBoxFiles } from "./FileMentions";
export type { TextBoxCommands, HiveCommand } from "./CommandList";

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
  /**
   * Turns on the `/` list of commands (docs/specs/2026-12-14-commands-in-all-chats.md): the place's own actions, whose
   * folder's Claude Code commands to list, and where the list opens. It follows only the box's first word, the @ list
   * an @ word anywhere else, so at most one is open.
   */
  commands?: TextBoxCommands;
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
 * they do nothing, so Enter never sends then; Esc closes the list before anything else takes it. The `/` list of
 * `commands` takes its keys the same way, before the @ list's.
 */
export function TextBox({ onSend, canSend, onKeyDown, files, commands, ref, ...rest }: Props) {
  const touch = useTouch();
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const mergedRef = useMergedRef(boxRef, ref);
  const mentions = useFileMentions(files, !!rest.disabled, rest.value, boxRef);
  const slash = useCommands(commands, !!rest.disabled, rest.value, boxRef);
  const cards = useCardPicks(commands, !!rest.disabled, rest.value, boxRef);

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (slash.keyDown(event, touch)) return;
    if (cards.keyDown(event, touch)) return;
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

  if (!files && !commands) return <textarea {...rest} ref={mergedRef} {...NO_PASSWORD_MANAGERS} onKeyDown={keyDown} />;

  const { onChange, onSelect, onFocus, onBlur, onKeyUp } = rest;
  // One combobox: the open list's attributes, else the @ list's when the box has one, else the `/` list's.
  const aria = slash.open ? slash.boxAria : cards.open ? cards.boxAria : !files ? slash.boxAria : mentions.boxAria;
  return (
    <div
      className={[styles.wrap, files?.className].filter(Boolean).join(" ")}
      data-place={files?.place ?? commands!.place}
      data-takes-escape={mentions.takesEscape || slash.takesEscape || cards.takesEscape || undefined}
    >
      <textarea
        {...rest}
        {...aria}
        ref={mergedRef}
        {...NO_PASSWORD_MANAGERS}
        onKeyDown={keyDown}
        onChange={(event) => {
          onChange?.(event);
          mentions.readCaret();
          slash.readCaret();
          cards.readCaret();
        }}
        onSelect={(event) => {
          onSelect?.(event);
          mentions.readCaret();
          slash.readCaret();
          cards.readCaret();
        }}
        onFocus={(event) => {
          onFocus?.(event);
          mentions.setFocused(true);
          slash.setFocused(true);
          cards.setFocused(true);
          mentions.readCaret();
          slash.readCaret();
          slash.readCaret();
          cards.readCaret();
        }}
        onBlur={(event) => {
          onBlur?.(event);
          mentions.setFocused(false);
          slash.setFocused(false);
          cards.setFocused(false);
        }}
        onKeyUp={(event) => {
          onKeyUp?.(event);
          mentions.readCaret();
          slash.readCaret();
          cards.readCaret();
        }}
      />
      {mentions.list}
      {slash.list}
      {cards.list}
    </div>
  );
}
