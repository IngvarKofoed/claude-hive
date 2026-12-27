import { useCallback, useEffect, useLayoutEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { splitImages, type ChatItem } from "@hive/shared";
import { TYPING_FIELD } from "./focusOnArrival";
import { trayHolds, type ImageTrayState } from "./useImageTray";

/**
 * Esc stops a chat's reply, as Stop does, and brings back the message the reply was answering
 * (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md; docs/DESIGN-PRINCIPLES.md, Keys).
 */

/** Whether something open on the page closes on Esc, and so takes the key first: its root carries `data-takes-escape`. */
export function escapeTaken(): boolean {
  return document.querySelector("[data-takes-escape]") !== null;
}

/**
 * Calls `onEsc` when you press a plain Esc while `on` is true: no Shift, Ctrl, Alt or Cmd, not a repeat, no input
 * method picking a word, focus in no `input`, `textarea` or `select` but `replyRef`'s box, nothing on the page marked
 * `data-takes-escape`, and the last press's `onEsc` finished. It listens on `window` in the capture phase, so it decides
 * before any other Esc handler runs, and before a confirm row's Cancel can unmount its mark. When it acts, the key's
 * default is prevented. `onEsc` is kept in a ref: the listener is added once each time `on` turns true.
 */
export function useEscToStop(
  replyRef: RefObject<HTMLTextAreaElement | null>,
  on: boolean,
  onEsc: () => Promise<unknown> | void,
): void {
  const latest = useRef(onEsc);
  const busy = useRef(false);
  useLayoutEffect(() => {
    latest.current = onEsc;
  });

  useEffect(() => {
    if (!on) return;
    function keyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.repeat) return;
      // An IME is picking a word: the same check TextBox makes for Enter.
      if (event.isComposing || event.keyCode === 229) return;
      const focused = document.activeElement;
      if (focused && focused !== replyRef.current && focused.matches(TYPING_FIELD)) return;
      if (escapeTaken() || busy.current) return;
      event.preventDefault();
      busy.current = true;
      void (async () => {
        try {
          await latest.current();
        } finally {
          busy.current = false;
        }
      })();
    }
    window.addEventListener("keydown", keyDown, true);
    return () => window.removeEventListener("keydown", keyDown, true);
  }, [on, replyRef]);
}

/** The last text each reply box sent, by `card:<id>` or `chat:<id>`: kept for the page's lifetime, lost on a reload. */
const sent = new Map<string, string>();

/** A reply box's send call succeeded: remember its text, trimmed, as what Esc may bring back. */
export function rememberSent(key: string, text: string): void {
  sent.set(key, text.trim());
}

/** Forget what the box under `key` sent; with no key, every sent text, as a reload does (for tests). */
export function forgetSent(key?: string): void {
  if (key === undefined) sent.clear();
  else sent.delete(key);
}

/**
 * What Esc brings back into the reply box: the last text the box sent under `key`, but only if the reply now running
 * answers it. Walking back from the chat's last line, past the reply's own lines (any author but `you` and `hive`), the
 * line reached must be a message from `you` with exactly that text. An error line, a hive note or another line from you
 * in the way means nothing comes back, and so does nothing remembered. The hive writes a note your message causes,
 * such as an amendment's "You're in the chat, so Sign off is yours", before your line, so it never stands in the way.
 */
export function comesBack(key: string, chat: readonly ChatItem[]): string | null {
  const text = sent.get(key);
  if (text === undefined) return null;
  const reached = chat.findLast((item) => item.kind !== "message" || item.from === "you" || item.from === "hive");
  return reached?.kind === "message" && reached.from === "you" && reached.text === text ? text : null;
}

/**
 * Puts a stopped message back into the reply box, only while the box is empty (whitespace counts as empty) and open.
 * The sent text holds its images and files as markers: the words go into the box and the attachments into `tray`, which must
 * be empty too (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md). Once it went back, the box takes the cursor at its
 * end, without scrolling, unless another `input`, `textarea` or `select` has focus.
 */
export function usePutBack(
  replyRef: RefObject<HTMLTextAreaElement | null>,
  setText: Dispatch<SetStateAction<string>>,
  tray?: Pick<ImageTrayState, "count" | "attachments" | "set">,
): (text: string) => void {
  const toFocus = useRef<string | null>(null);

  useLayoutEffect(() => {
    const text = toFocus.current;
    if (text === null) return;
    toFocus.current = null;
    const box = replyRef.current;
    if (!box || box.value !== splitImages(text).words) return;
    const focused = document.activeElement;
    if (focused && focused !== box && focused.matches(TYPING_FIELD)) return;
    box.focus({ preventScroll: true });
    const end = box.value.length;
    box.setSelectionRange(end, end);
  });

  return useCallback(
    (text: string) => {
      const box = replyRef.current;
      if (!box || box.disabled || box.value.trim() !== "" || (tray && trayHolds(tray))) return;
      const { words, ids, files } = splitImages(text);
      toFocus.current = text;
      setText((now) => (now.trim() === "" ? words : now));
      if (ids.length > 0 || files.length > 0) tray?.set(ids, files);
    },
    // The tray's `set` is stable; its counts are read when the put-back happens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [replyRef, setText, tray?.count, tray?.attachments.length, tray?.set],
  );
}
