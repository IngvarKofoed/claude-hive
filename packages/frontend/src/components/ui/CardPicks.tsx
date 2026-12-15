// The card list after `/hive:read` (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The card list).
// `TextBox` runs `useCardPicks` when its `commands` carry `cards`, and draws `CardList` beside the other two lists;
// the keys go through the hook's `keyDown`, after the `/` list's and before the @ list's. The panel is the @ list's
// (FileMentions.module.css); only the rows differ.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { LANES } from "@hive/shared";
import { api } from "../../api/client";
import { usePhone, useRevealAboveKeyboard } from "../phone";
import type { TextBoxCommands } from "./CommandList";
import { cardWordAt, matchCards, type CardMatch, type CardWord, type ReadableCard } from "./commandWord";
import { keepInView } from "./FileMentions";
import { insertPick, type PickedText } from "./fileMention";
import panel from "./FileMentions.module.css";
import styles from "./CardPicks.module.css";

const sameWord = (a: CardWord | null, b: CardWord | null) =>
  a === b || (!!a && !!b && a.start === b.start && a.end === b.end && a.query === b.query);

const EMPTY: ReadableCard[] = [];
const EMPTY_MATCHES: CardMatch[] = [];

export interface CardPicksState {
  open: boolean;
  takesEscape: boolean;
  boxAria: Record<string, string | boolean | undefined>;
  readCaret: () => void;
  setFocused: (focused: boolean) => void;
  keyDown: (event: KeyboardEvent<HTMLTextAreaElement>, touch: boolean) => boolean;
  list: ReactNode;
}

/** What a pick writes over the card word: the card's id and a space, or the id alone when a space already follows. */
function pickedText(value: string, word: CardWord, id: string): PickedText {
  const after = value.slice(word.end);
  const spaced = after.startsWith(" ");
  const replacement = `${id}${spaced ? "" : " "}`;
  return {
    replacement,
    text: value.slice(0, word.start) + replacement + after,
    caret: word.start + replacement.length + (spaced ? 1 : 0),
  };
}

/**
 * The card list's state for one box. Inert without `commands.cards`. Active while the box has focus, isn't disabled,
 * the cursor is in the word after any `/hive:read` and Esc hasn't closed it for that word. Each time it becomes active it
 * asks `api.readableCards` once and keeps the answer while it stays active, with a ticket counter that drops a late
 * one; the page matches as you type. Until the answer comes it shows Looking…, and Enter and Tab do nothing. A failed
 * read, or a query nothing matches, closes it, and the word is plain text.
 */
export function useCardPicks(
  commands: TextBoxCommands | undefined,
  disabled: boolean,
  value: unknown,
  boxRef: RefObject<HTMLTextAreaElement | null>,
): CardPicksState {
  const source = commands?.cards;
  const [word, setWord] = useState<CardWord | null>(null);
  const [focused, setFocusedState] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [answer, setAnswer] = useState<{ key: string; cards: ReadableCard[] | null } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const latest = useRef(0);
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const phone = usePhone();

  const sourceKey = source ? ("cardId" in source ? `card:${source.cardId}` : `project:${source.projectId}`) : null;
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const active = sourceKey !== null && focused && !disabled && word !== null && dismissed !== word.start;
  const looking = active && answer?.key !== sourceKey;
  const failed = active && answer?.key === sourceKey && answer.cards === null;
  const cards = active && answer?.key === sourceKey ? (answer.cards ?? EMPTY) : EMPTY;
  const entries = useMemo(
    () => (active && !looking ? matchCards(word.query, cards) : EMPTY_MATCHES),
    // `word` is read for its query, which is all a match depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, looking, word?.query, cards],
  );
  const open = active && !failed && (looking || entries.length > 0);

  function readCaret() {
    const box = boxRef.current;
    if (!box || !sourceKey) return;
    const next = cardWordAt(box.value, box.selectionStart, box.selectionEnd);
    setWord((now) => (sameWord(now, next) ? now : next));
    setDismissed((was) => (was !== null && next?.start === was ? was : null));
  }

  useLayoutEffect(() => {
    if (focusedRef.current) readCaret();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // One read each time the list opens, kept while it stays open; a late answer for an earlier opening is dropped.
  useEffect(() => {
    if (!active) {
      latest.current += 1;
      setAnswer(null);
      return;
    }
    const ticket = ++latest.current;
    const key = sourceKey!;
    api.readableCards(sourceRef.current!).then(
      (found) => {
        if (ticket === latest.current) setAnswer({ key, cards: found.cards });
      },
      () => {
        if (ticket === latest.current) setAnswer({ key, cards: null });
      },
    );
  }, [active, sourceKey]);

  useEffect(() => setHighlight(0), [word?.query, answer]);

  useRevealAboveKeyboard(open && commands?.place === "below" && (phone || !!commands.reveal), panelRef, boxRef, entries);

  function pick(match: CardMatch) {
    const box = boxRef.current;
    if (!box) return;
    const now = cardWordAt(box.value, box.selectionStart, box.selectionEnd) ?? word;
    if (!now) return;
    insertPick(box, now, pickedText(box.value, now, match.card.id));
    readCaret();
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>, touch: boolean): boolean {
    if (!open || !word) return false;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return false;
    const modified = event.altKey || event.ctrlKey || event.metaKey;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (modified || event.shiftKey) return false;
        event.preventDefault();
        const count = entries.length;
        if (!looking && count > 0) setHighlight((h) => (event.key === "ArrowDown" ? (h + 1) % count : (h - 1 + count) % count));
        return true;
      }
      case "Enter":
      case "Tab": {
        if (event.shiftKey || touch) return false;
        if (event.key === "Tab" && modified) return false;
        event.preventDefault();
        const match = looking ? undefined : entries[Math.min(highlight, entries.length - 1)];
        if (match) pick(match);
        return true;
      }
      case "Escape": {
        event.preventDefault();
        event.stopPropagation();
        setDismissed(word.start);
        return true;
      }
      default:
        return false;
    }
  }

  const listId = `${id}-cards`;
  const optionId = (i: number) => `${id}-card-${i}`;

  return {
    open,
    takesEscape: open,
    boxAria: source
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
      <CardList
        panelRef={panelRef}
        place={commands!.place}
        listId={listId}
        optionId={optionId}
        entries={entries}
        looking={looking}
        highlight={highlight}
        onPick={pick}
        onHover={setHighlight}
      />
    ) : null,
  };
}

const laneName = (lane: string) => LANES.find((l) => l.id === lane)?.name ?? lane;

function Title({ title, hit }: { title: string; hit: [number, number] | null }) {
  if (!hit || hit[0] >= hit[1] || hit[1] > title.length) return <>{title}</>;
  return (
    <>
      {title.slice(0, hit[0])}
      <strong>{title.slice(hit[0], hit[1])}</strong>
      {title.slice(hit[1])}
    </>
  );
}

interface ListProps {
  panelRef: RefObject<HTMLDivElement | null>;
  place: TextBoxCommands["place"];
  listId: string;
  optionId: (i: number) => string;
  entries: CardMatch[];
  looking: boolean;
  highlight: number;
  onPick: (match: CardMatch) => void;
  onHover: (i: number) => void;
}

/**
 * The list itself: a `listbox` of `option`s, each a card's title with its matched letters in bold, its lane and the
 * first 8 characters of its id, muted; Looking… while the answer is on its way; and the keys. A row picks on
 * mousedown, so the box keeps the focus.
 */
export function CardList({ panelRef, place, listId, optionId, entries, looking, highlight, onPick, onHover }: ListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.children[highlight];
    if (!list || looking || !(row instanceof HTMLElement)) return;
    keepInView(list, row);
  }, [highlight, entries, looking]);

  return (
    <div ref={panelRef} className={panel.panel} data-place={place}>
      <ul ref={listRef} className={panel.list} role="listbox" id={listId} aria-label="Cards" aria-busy={looking || undefined}>
        {looking ? (
          <li className={panel.looking} role="option" aria-disabled="true" aria-selected="false">
            Looking…
          </li>
        ) : (
          entries.map((match, i) => (
            <li
              key={match.card.id}
              id={optionId(i)}
              className={`${panel.option} ${styles.row}`}
              role="option"
              aria-selected={i === highlight}
              onMouseDown={(event) => {
                event.preventDefault();
                onPick(match);
              }}
              onMouseMove={() => onHover(i)}
            >
              <span className={styles.title}>
                <Title title={match.card.title} hit={match.hit} />
              </span>
              <span className={styles.lane}>{laneName(match.card.lane)}</span>
              <span className={styles.id}>{match.card.id.slice(0, 8)}</span>
            </li>
          ))
        )}
      </ul>
      <p className={panel.keys}>↑ ↓ to move · Enter or Tab to pick · Esc to name it in your words</p>
    </div>
  );
}
