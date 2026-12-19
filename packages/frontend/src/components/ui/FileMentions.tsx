// A box's @ list: the repo's files and folders that match the @ word the cursor is in
// (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md, The list). `TextBox` runs `useFileMentions` when it's
// given `files`, and draws `FileMentionList` under its textarea; the keys go through the hook's `keyDown` first, so
// Enter picks and can't also send.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { FileMatch, FileMatches, FileSource } from "@hive/shared";
import { useBackend } from "../backendScope";
import { usePhone, useRevealAboveKeyboard } from "../phone";
import { insertPick, mentionAt, pickText, type Mention } from "./fileMention";
import styles from "./FileMentions.module.css";

/** `TextBox`'s `files`: which files its @ list searches, where the list opens, and the class its wrapper takes. */
export interface TextBoxFiles {
  /**
   * Which files, or null while that isn't known yet (New idea before a project is chosen): the box keeps its wrapper
   * and lists nothing, so the textarea isn't mounted again, and doesn't lose its focus, once the source is known.
   */
  source: FileSource | null;
  /** Over the box (a chat's box), under it (a form's box), or over the phone's dock, spanning it. */
  place: "above" | "below" | "dock";
  /** The wrapper's class: the layout rules for the box's slot in the caller's row or column. */
  className?: string;
  /**
   * A `"below"` list kept in view on every width, not only on the phone: while it's open, the list and then the box
   * are scrolled into view in whatever holds them. Chat about this in a chat's history, whose box sits in the log's
   * own scroll box.
   */
  reveal?: boolean;
}

/** An answer as the list keeps it: the word it was for, by `start`, and its matches, or null for none or a failure. */
interface Result {
  key: string;
  start: number;
  matches: FileMatches | null;
}

const sameMention = (a: Mention | null, b: Mention | null) =>
  a === b || (!!a && !!b && a.start === b.start && a.end === b.end && a.query === b.query);

export interface FileMentionsState {
  open: boolean;
  /** The answer for the query as typed hasn't come back: the entries shown are an earlier query's, and can't be picked. */
  looking: boolean;
  /** Whether the list's wrapper takes Esc (`data-takes-escape`). */
  takesEscape: boolean;
  /** The textarea's combobox attributes. */
  boxAria: Record<string, string | boolean | undefined>;
  /** Reads the cursor again: on change, select, focus and keyup. */
  readCaret: () => void;
  setFocused: (focused: boolean) => void;
  /** The list's keys, run first in the box's keydown: true when the list took the key. */
  keyDown: (event: KeyboardEvent<HTMLTextAreaElement>, touch: boolean) => boolean;
  list: ReactNode;
}

/**
 * The @ list's state for one box. Inert without `files`. The list is open while the box has focus, the cursor is in an
 * @ word, the box isn't disabled, and that word hasn't been closed with Esc; it asks `api.files` on every new query
 * and keeps only the latest answer, with the same ticket counter as `ProjectPathInput`. Until that answer comes back
 * the list is looking. An answer with no entries, or a request that fails, closes it, and the @ word is plain text.
 */
export function useFileMentions(
  files: TextBoxFiles | undefined,
  disabled: boolean,
  value: unknown,
  boxRef: RefObject<HTMLTextAreaElement | null>,
): FileMentionsState {
  const { api } = useBackend();
  const [mention, setMention] = useState<Mention | null>(null);
  const [focused, setFocusedState] = useState(false);
  // Esc closes the list for one @ word, by its start: moving out of the word, or typing a new @, opens it again.
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  // The last answer with entries, shown greyed while a later query of the same word is looking.
  const [shown, setShown] = useState<Result | null>(null);
  const [highlight, setHighlight] = useState(0);
  const latest = useRef(0);
  const resultRef = useRef(result);
  resultRef.current = result;
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const phone = usePhone();

  const source = files?.source;
  const sourceKey = source ? ("cardId" in source ? `card:${source.cardId}` : `${source.from}:${source.projectId}`) : null;
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const active = sourceKey !== null && focused && !disabled && mention !== null && dismissed !== mention.start;
  const key = active ? `${sourceKey}\n${mention.query}` : null;
  const looking = key !== null && result?.key !== key;
  const answered = key !== null && result?.key === key ? result.matches : null;
  const greyed = looking && shown && mention && shown.start === mention.start ? shown.matches : null;
  const open = key !== null && (looking || answered !== null);
  const entries = (answered ?? greyed)?.entries ?? [];

  function readCaret() {
    const box = boxRef.current;
    if (!box || !sourceKey) return;
    const next = mentionAt(box.value, box.selectionStart, box.selectionEnd);
    setMention((now) => (sameMention(now, next) ? now : next));
    setDismissed((was) => (was !== null && next?.start === was ? was : null));
    if (!next) setShown(null);
  }

  // A value the caller changes itself, such as a box emptied after a send, moves the cursor too.
  useLayoutEffect(() => {
    if (focusedRef.current) readCaret();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (key === null || !mention) {
      latest.current += 1;
      return;
    }
    // Back to a query already answered: that answer stands, and a later query's request still on its way is dropped.
    if (resultRef.current?.key === key) {
      latest.current += 1;
      return;
    }
    const ticket = ++latest.current;
    const start = mention.start;
    const query = mention.query;
    api.files(sourceRef.current!, query).then(
      (answer) => {
        if (ticket !== latest.current) return;
        const found: Result = { key, start, matches: answer.entries.length > 0 ? answer : null };
        setResult(found);
        if (found.matches) {
          setShown(found);
          setHighlight(0);
        }
      },
      () => {
        if (ticket !== latest.current) return;
        setResult({ key, start, matches: null });
      },
    );
    // `mention` is read for its start and query, which `key` and the word's start already carry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mention?.start, api]);

  useRevealAboveKeyboard(open && files?.place === "below" && (phone || !!files.reveal), panelRef, boxRef, entries);

  function pick(match: FileMatch) {
    const box = boxRef.current;
    if (!box) return;
    const now = mentionAt(box.value, box.selectionStart, box.selectionEnd) ?? mention;
    if (!now) return;
    insertPick(box, now, pickText(box.value, now, match));
    readCaret();
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>, touch: boolean): boolean {
    if (!open || !mention) return false;
    // An input method is picking a word: its keys are its own.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return false;
    const modified = event.altKey || event.ctrlKey || event.metaKey;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (modified || event.shiftKey) return false;
        event.preventDefault();
        if (!looking && entries.length > 0) {
          const count = entries.length;
          setHighlight((h) => (event.key === "ArrowDown" ? (h + 1) % count : (h - 1 + count) % count));
        }
        return true;
      }
      case "Enter":
      case "Tab": {
        // Shift+Enter is a new line, and Shift+Tab moves back; on touch, Return makes a new line as it always does.
        if (event.shiftKey || touch) return false;
        if (event.key === "Tab" && modified) return false;
        event.preventDefault();
        const match = looking ? undefined : entries[highlight];
        if (match) pick(match);
        return true;
      }
      case "Escape": {
        event.preventDefault();
        event.stopPropagation();
        setDismissed(mention.start);
        return true;
      }
      default:
        return false;
    }
  }

  const listId = `${id}-files`;
  const optionId = (i: number) => `${id}-file-${i}`;
  const answer = answered ?? greyed;

  return {
    open,
    looking,
    takesEscape: open,
    boxAria: sourceKey
      ? {
          role: "combobox",
          "aria-autocomplete": "list",
          "aria-expanded": open,
          "aria-controls": listId,
          "aria-activedescendant": open && !looking && entries[highlight] ? optionId(highlight) : undefined,
        }
      : {},
    readCaret,
    setFocused: setFocusedState,
    keyDown,
    list: open ? (
      <FileMentionList
        panelRef={panelRef}
        place={files!.place}
        listId={listId}
        optionId={optionId}
        entries={entries}
        looking={looking}
        highlight={highlight}
        more={answer?.more ?? 0}
        from={answer ? fromLine(answer) : null}
        onPick={pick}
        onHover={(i) => !looking && setHighlight(i)}
      />
    ) : null,
  };
}

/** The list's last words: which files it searched. */
export function fromLine(answer: FileMatches): string {
  if (answer.from === "worktree") return "Files in git · this card's worktree";
  if (answer.from === "checkout") return `Files in git · ${answer.projectName}`;
  return `Files in git · ${answer.projectName}'s main`;
}

/** An entry's name, its last path segment without a folder's "/", and the folder it sits in, with its "/". */
function split(match: FileMatch): { name: string; folder: string } {
  const path = match.folder ? match.path.replace(/\/$/, "") : match.path;
  const cut = path.lastIndexOf("/");
  return { name: path.slice(cut + 1), folder: cut >= 0 ? path.slice(0, cut + 1) : "" };
}

function Name({ name, hit }: { name: string; hit: [number, number] | null }) {
  if (!hit || hit[0] >= hit[1] || hit[1] > name.length) return <>{name}</>;
  return (
    <>
      {name.slice(0, hit[0])}
      <strong>{name.slice(hit[0], hit[1])}</strong>
      {name.slice(hit[1])}
    </>
  );
}

function Sign({ folder }: { folder: boolean }) {
  return (
    <svg className={styles.sign} viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
      {folder ? (
        <path d="M1.5 3.5h4.5l1.5 1.5h7v8h-13z" strokeLinejoin="round" />
      ) : (
        <path d="M3.5 1.5h5.5l3.5 3.5v9.5h-9zM9 1.5V5h3.5" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/** Scrolls `list` by the least that shows all of `row`, or its top when it's taller than the list. */
export function keepInView(list: HTMLElement, row: HTMLElement): void {
  const view = list.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  if (box.top < view.top) list.scrollTop -= view.top - box.top;
  else if (box.bottom > view.bottom) list.scrollTop += Math.min(box.bottom - view.bottom, box.top - view.top);
}

interface ListProps {
  panelRef: RefObject<HTMLDivElement | null>;
  place: TextBoxFiles["place"];
  listId: string;
  optionId: (i: number) => string;
  entries: FileMatch[];
  looking: boolean;
  highlight: number;
  more: number;
  from: string | null;
  onPick: (match: FileMatch) => void;
  onHover: (i: number) => void;
}

/**
 * The list itself: a `listbox` of `option`s, each a file or folder sign, the name with its matched letters in bold,
 * and the folder it sits in, muted and cut at its start; then "and N more — keep typing", and on a wide window the
 * keys and which files it searched. A row picks on mousedown, so the box keeps the focus.
 */
export function FileMentionList({ panelRef, place, listId, optionId, entries, looking, highlight, more, from, onPick, onHover }: ListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  // The highlighted row stays in view as ↑ and ↓ move it past the list's eight rows, and a new answer starts at its
  // top. Only the list scrolls: not the chat log, the sheet or the page around it.
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.children[highlight];
    if (!list || looking || !(row instanceof HTMLElement)) return;
    keepInView(list, row);
  }, [highlight, entries, looking]);

  return (
    <div ref={panelRef} className={styles.panel} data-place={place}>
      <ul ref={listRef} className={styles.list} role="listbox" id={listId} aria-label="Files" aria-busy={looking || undefined}>
        {entries.length === 0 ? (
          <li className={styles.looking} role="option" aria-disabled="true" aria-selected="false">
            Looking…
          </li>
        ) : (
          entries.map((match, i) => {
            const { name, folder } = split(match);
            return (
              <li
                key={match.path}
                id={optionId(i)}
                className={styles.option}
                role="option"
                aria-selected={!looking && i === highlight}
                aria-disabled={looking || undefined}
                data-folder={match.folder || undefined}
                onMouseDown={(event) => {
                  // The box keeps the focus, and a greyed row from an earlier query can't be picked.
                  event.preventDefault();
                  if (!looking) onPick(match);
                }}
                // A pointer that moves, not one the list opened or scrolled under: Chrome sends mouseenter, but no
                // mousemove, when the chat log scrolls the list under a resting mouse, which would take the highlight
                // off the best match.
                onMouseMove={() => onHover(i)}
              >
                <Sign folder={match.folder} />
                <span className={styles.name}>
                  <Name name={name} hit={match.hit} />
                  {match.folder ? "/" : ""}
                </span>
                {folder ? (
                  <span className={styles.folder}>
                    <bdi>{folder}</bdi>
                  </span>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
      {more > 0 ? <p className={styles.more}>and {more} more — keep typing</p> : null}
      <p className={styles.keys}>
        ↑ ↓ to move · Enter or Tab to pick · Esc to close{from ? ` · ${from}` : ""}
      </p>
    </div>
  );
}
