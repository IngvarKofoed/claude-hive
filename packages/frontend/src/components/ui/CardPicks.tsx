// The card list after `/hive:read` (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The card list;
// docs/specs/2026-12-15-hive-read-card-list-newest-first-with-da.md). `TextBox` runs `useCardPicks` when its
// `commands` carry `cards`, and draws `CardList` beside the other two lists; the keys go through the hook's `keyDown`,
// after the `/` list's and before the @ list's. The panel is the @ list's (FileMentions.module.css), and above 40rem it
// may grow past its box, up to `--card-list-max-width`, into a room the hook measures; the rows are its own.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { LANES } from "@hive/shared";
import { useBackend } from "../backendScope";
import { usePhone, useRevealAboveKeyboard } from "../phone";
import { fullWhen, shortWhen } from "../when";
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

/** A left and right edge, in the window's CSS pixels. */
export interface Edges {
  left: number;
  right: number;
}

/**
 * Where the card list may grow: the window less `gutter` on each side, narrowed to `clip`, the inside of the nearest
 * ancestor that would clip it (one whose overflow isn't visible), when there is one.
 */
export function cardListRoom(windowWidth: number, gutter: number, clip: Edges | null): Edges {
  const left = Math.max(gutter, clip?.left ?? -Infinity);
  const right = Math.min(windowWidth - gutter, clip?.right ?? Infinity);
  return { left, right: Math.max(left, right) };
}

/**
 * The room's width, which the panel's CSS caps at `--card-list-max-width` and never lets fall under the box's width,
 * and how far the panel, `panelWidth` wide once that width applies, moves left of the box's wrapper at `wrapLeft` so
 * it ends inside the room: just enough, and never so far that it starts before the room's left edge.
 */
export function cardListPlace(p: { roomLeft: number; roomRight: number; wrapLeft: number; panelWidth: number }): {
  room: number;
  shift: number;
} {
  const room = Math.max(0, p.roomRight - p.roomLeft);
  const over = p.wrapLeft + p.panelWidth - p.roomRight;
  const most = Math.max(0, p.wrapLeft - p.roomLeft);
  return { room, shift: Math.min(Math.max(0, over), most) };
}

/** An overflow that clips what sticks out; "" is a computed style the browser doesn't fill in, as in a test. */
const clips = (overflow: string) => overflow !== "" && overflow !== "visible";

/** The inside of the nearest ancestor from `from` up whose overflow isn't visible, below `<body>`; null when none is. */
function clipEdges(from: Element | null): Edges | null {
  for (let el = from; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (clips(style.overflowX) || clips(style.overflowY)) {
      const left = el.getBoundingClientRect().left + el.clientLeft;
      return { left, right: left + el.clientWidth };
    }
  }
  return null;
}

/**
 * Sets the wide card list's room and shift on its panel, as `--card-list-room` and `--card-list-shift`, from the box's
 * wrapper's place: once the room is set, the panel's width follows from CSS and is measured for the shift.
 */
function placeCardList(panelEl: HTMLElement, box: HTMLElement) {
  const wrap = box.parentElement;
  if (!wrap) return;
  const gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--space-8")) || 0;
  const room = cardListRoom(document.documentElement.clientWidth, gutter, clipEdges(wrap.parentElement));
  panelEl.style.setProperty("--card-list-room", `${Math.max(0, room.right - room.left)}px`);
  const wrapLeft = wrap.getBoundingClientRect().left;
  const panelWidth = panelEl.getBoundingClientRect().width;
  const { shift } = cardListPlace({ roomLeft: room.left, roomRight: room.right, wrapLeft, panelWidth });
  panelEl.style.setProperty("--card-list-shift", `${shift}px`);
}

/**
 * The card list's state for one box. Inert without `commands.cards`. Active while the box has focus, isn't disabled,
 * the cursor is in the word after any `/hive:read` and Esc hasn't closed it for that word. Each time it becomes active it
 * asks `api.readableCards` once and keeps the answer while it stays active, with a ticket counter that drops a late
 * one; the page matches as you type, keeping the answer's order, newest first. Until the answer comes it shows
 * Looking…, and Enter and Tab do nothing. A failed read, or a query nothing matches, closes it, and the word is plain
 * text. Above 40rem the panel is wide: its room and shift are measured as it opens and on every window resize while
 * it's open, not as the rows change, so it doesn't jump as you type.
 */
export function useCardPicks(
  commands: TextBoxCommands | undefined,
  disabled: boolean,
  value: unknown,
  boxRef: RefObject<HTMLTextAreaElement | null>,
): CardPicksState {
  const { api } = useBackend();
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
  }, [active, sourceKey, api]);

  useEffect(() => setHighlight(0), [word?.query, answer]);

  useRevealAboveKeyboard(open && commands?.place === "below" && (phone || !!commands.reveal), panelRef, boxRef, entries);

  const wide = !phone;
  useLayoutEffect(() => {
    const panelEl = panelRef.current;
    const box = boxRef.current;
    if (!open || !panelEl || !box) return;
    if (!wide) {
      panelEl.style.removeProperty("--card-list-room");
      panelEl.style.removeProperty("--card-list-shift");
      return;
    }
    const place = () => placeCardList(panelEl, box);
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, wide, boxRef]);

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
        wide={wide}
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
  /** Above 40rem: the panel may grow past its box (`data-wide`), into the room `useCardPicks` sets on it. */
  wide: boolean;
  listId: string;
  optionId: (i: number) => string;
  entries: CardMatch[];
  looking: boolean;
  highlight: number;
  onPick: (match: CardMatch) => void;
  onHover: (i: number) => void;
}

/**
 * The list itself: a `listbox` of `option`s in the order given, each a card's title with its matched letters in bold
 * (the whole title its tooltip), its lane, and a short time in a `<time>`, muted, with the full date as its tooltip:
 * when a Done card landed on main, or when any other card was made. The id isn't shown; a pick writes it. Looking…
 * while the answer is on its way; and the keys. A row picks on mousedown, so the box keeps the focus.
 */
export function CardList({ panelRef, place, wide, listId, optionId, entries, looking, highlight, onPick, onHover }: ListProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const now = Date.now();

  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.children[highlight];
    if (!list || looking || !(row instanceof HTMLElement)) return;
    keepInView(list, row);
  }, [highlight, entries, looking]);

  return (
    <div ref={panelRef} className={`${panel.panel} ${styles.panel}`} data-place={place} data-wide={wide || undefined}>
      <ul ref={listRef} className={`${panel.list} ${styles.list}`} role="listbox" id={listId} aria-label="Cards" aria-busy={looking || undefined}>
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
              title={match.card.title}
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
              <time
                className={styles.time}
                dateTime={match.card.at}
                title={`${match.card.lane === "done" ? "Landed on main" : "Made"} ${fullWhen(match.card.at)}`}
              >
                {shortWhen(match.card.at, now)}
              </time>
            </li>
          ))
        )}
      </ul>
      <p className={panel.keys}>↑ ↓ to move · Enter or Tab to pick · Esc to name it in your words</p>
    </div>
  );
}
