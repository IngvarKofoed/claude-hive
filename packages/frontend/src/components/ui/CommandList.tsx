// A box's `/` list: the hive's own actions and Claude Code's commands that match the `/` word the cursor is in
// (docs/specs/2026-12-14-commands-in-all-chats.md, The list). `TextBox` runs `useCommands` when it's given `commands`,
// and draws `CommandList` over or under its textarea; the keys go through the hook's `keyDown` first, so Enter on a
// highlighted entry picks and can't also send (docs/specs/2026-12-15-list-anywhere-in-the-text.md, Keys partway). The
// panel is the @ list's (FileMentions.module.css); only the rows differ.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { HIVE_LIST_COMMAND, HIVE_READ_COMMAND, hiddenCommand, type ClaudeCommand, type CommandSource } from "@hive/shared";
import { useBackend } from "../backendScope";
import { usePhone, useRevealAboveKeyboard } from "../phone";
import { commandAt, matchCommands, type CommandEntry, type CommandWord, type HiveCommand } from "./commandWord";
import { keepInView } from "./FileMentions";
import { insertPick, type PickedText } from "./fileMention";
import panel from "./FileMentions.module.css";
import styles from "./CommandList.module.css";

export type { HiveCommand } from "./commandWord";

/** `TextBox`'s `commands`: the hive's entries, which folder's Claude Code commands to list, and where the list opens. */
export interface TextBoxCommands {
  /** The place's own actions, in its order. */
  hive: HiveCommand[];
  /** Whose commands Claude Code reports; null lists the hive's entries alone (Try it's feedback). */
  claude: CommandSource | null;
  /** Over the box (a chat's box), under it (a form's box), or over the phone's dock, spanning it. */
  place: "above" | "below" | "dock";
  /** The project the key line names for a project's commands ("Commands for flux"). */
  from?: string;
  /**
   * Whose cards `/hive:list` and `/hive:read` and the card list after the latter are about. When set, the `/` list adds
   * those two entries after `hive`, and the box runs the card list (`useCardPicks`).
   */
  cards?: CommandSource;
  /** A `"below"` list kept in view on every width, as `TextBoxFiles.reveal`. */
  reveal?: boolean;
}

/** The `/` word, and whether other text than whitespace comes before it: partway, nothing is highlighted until ↑ or ↓. */
type SlashWord = CommandWord & { partway: boolean };

/** The highlight of a list with none: a partway word's, until ↑ or ↓. */
const NONE = -1;

const sameWord = (a: SlashWord | null, b: SlashWord | null) =>
  a === b || (!!a && !!b && a.start === b.start && a.end === b.end && a.query === b.query && a.partway === b.partway);

const KIND_WORDS: Record<CommandEntry["kind"], string> = { hive: "Hive", yours: "Yours", claude: "Claude Code" };

export interface CommandsState {
  open: boolean;
  /** Claude Code's list hasn't come back: only the hive's entries show, with Looking… under them. */
  looking: boolean;
  takesEscape: boolean;
  boxAria: Record<string, string | boolean | undefined>;
  readCaret: () => void;
  setFocused: (focused: boolean) => void;
  keyDown: (event: KeyboardEvent<HTMLTextAreaElement>, touch: boolean) => boolean;
  list: ReactNode;
}

/** What a pick of a Claude command writes over the `/` word: `/<name> `, or the name alone when a space already follows. */
function pickedText(value: string, word: CommandWord, name: string): PickedText {
  const after = value.slice(word.end);
  const spaced = after.startsWith(" ");
  const replacement = `/${name}${spaced ? "" : " "}`;
  return {
    replacement,
    text: value.slice(0, word.start) + replacement + after,
    caret: word.start + replacement.length + (spaced ? 1 : 0),
  };
}

/**
 * The `/` list's state for one box. Inert without `commands`. The list is active while the box has focus, the cursor
 * is in a `/` word, anywhere in the text, the box isn't disabled, Esc hasn't closed it for that word, and the word
 * doesn't name a hidden command. A word with other text before it is partway: nothing is highlighted until ↑ or ↓, so
 * Enter goes to the box, and Tab picks the best match. Picking a hive button removes its word (and the whitespace
 * beside it) and presses it; the rest of the box stays. Each time
 * it becomes active it asks `api.commands` once and keeps the answer while it stays active, with the same ticket counter
 * as the @ list; the page matches as you type. It shows while it has entries to show, so a word nothing matches is plain
 * text.
 */
export function useCommands(
  commands: TextBoxCommands | undefined,
  disabled: boolean,
  value: unknown,
  boxRef: RefObject<HTMLTextAreaElement | null>,
): CommandsState {
  const { api } = useBackend();
  const [word, setWord] = useState<SlashWord | null>(null);
  const [focused, setFocusedState] = useState(false);
  // Esc closes the list for one `/` word, by its start: moving out of the word, or typing a new one, opens it again.
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [answer, setAnswer] = useState<{ key: string; commands: ClaudeCommand[] } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const latest = useRef(0);
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const phone = usePhone();

  const claude = commands?.claude ?? null;
  const claudeKey = claude ? ("cardId" in claude ? `card:${claude.cardId}` : `project:${claude.projectId}`) : null;
  const claudeRef = useRef(claude);
  claudeRef.current = claude;

  // A word that names a hidden command, `/clear` typed out, is plain text: Enter sends it, for the server to refuse with
  // its reason, rather than picking another command whose description holds the word.
  const active =
    commands !== undefined && focused && !disabled && word !== null && dismissed !== word.start && !hiddenCommand(word.query);
  const fetching = active && claudeKey !== null;
  const looking = fetching && answer?.key !== claudeKey;
  const claudeList = fetching && answer?.key === claudeKey ? answer.commands : EMPTY;
  const placeHive = commands?.hive ?? EMPTY_HIVE;
  const withCards = !!commands?.cards;
  const hive = useMemo(() => (withCards ? [...placeHive, ...CARD_ENTRIES] : placeHive), [placeHive, withCards]);
  const entries = useMemo(
    () => (active ? matchCommands(word.query, hive, claudeList) : EMPTY_ENTRIES),
    // `word` is read for its query, which is all a match depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, word?.query, hive, claudeList],
  );
  const open = active && (looking || entries.length > 0);

  function readCaret() {
    const box = boxRef.current;
    if (!box || !commands) return;
    const found = commandAt(box.value, box.selectionStart, box.selectionEnd);
    const next = found ? { ...found, partway: /\S/.test(box.value.slice(0, found.start)) } : null;
    setWord((now) => (sameWord(now, next) ? now : next));
    setDismissed((was) => (was !== null && next?.start === was ? was : null));
  }

  // A value the caller changes itself, such as a box emptied after a send, moves the cursor too.
  useLayoutEffect(() => {
    if (focusedRef.current) readCaret();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // One read each time the list opens, kept while it stays open; a late answer for an earlier opening is dropped.
  useEffect(() => {
    if (!fetching) {
      latest.current += 1;
      setAnswer(null);
      return;
    }
    const ticket = ++latest.current;
    const key = claudeKey!;
    api.commands(claudeRef.current!).then(
      (found) => {
        if (ticket === latest.current) setAnswer({ key, commands: found.commands });
      },
      () => {
        if (ticket === latest.current) setAnswer({ key, commands: [] });
      },
    );
  }, [fetching, claudeKey, api]);

  // A new query, a new word or the answer arriving starts the highlight at the best match, or at none partway. Before
  // paint, so a partway word never shows a row picked for a frame.
  const partway = word?.partway ?? false;
  useLayoutEffect(() => setHighlight(partway ? NONE : 0), [word?.query, word?.start, partway, answer]);

  useRevealAboveKeyboard(open && commands?.place === "below" && (phone || !!commands.reveal), panelRef, boxRef, entries);

  const picked = highlight >= 0 ? entries[Math.min(highlight, entries.length - 1)] : undefined;

  function pick(entry: CommandEntry) {
    const box = boxRef.current;
    if (!box || !entry.enabled) return;
    const now = commandAt(box.value, box.selectionStart, box.selectionEnd) ?? word;
    if (!now) return;
    if (entry.hive && "press" in entry.hive) {
      // The word goes, with the whitespace after it, and with the whitespace before it when nothing else follows; the
      // rest of the box stays, and then the place's own press.
      let { start, end } = now;
      while (end < box.value.length && /\s/.test(box.value[end]!)) end += 1;
      if (end >= box.value.length) while (start > 0 && /\s/.test(box.value[start - 1]!)) start -= 1;
      const text = box.value.slice(0, start) + box.value.slice(end);
      insertPick(box, { ...now, start, end }, { replacement: "", text, caret: start });
      readCaret();
      entry.hive.press();
      return;
    }
    insertPick(box, now, pickedText(box.value, now, entry.name));
    readCaret();
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>, touch: boolean): boolean {
    if (!open || !word) return false;
    // An input method is picking a word: its keys are its own.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return false;
    const modified = event.altKey || event.ctrlKey || event.metaKey;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (modified || event.shiftKey) return false;
        event.preventDefault();
        const count = entries.length;
        if (count > 0) {
          setHighlight((h) =>
            h === NONE
              ? event.key === "ArrowDown"
                ? 0
                : count - 1
              : event.key === "ArrowDown"
                ? (h + 1) % count
                : (h - 1 + count) % count,
          );
        }
        return true;
      }
      case "Enter":
      case "Tab": {
        // Shift+Enter is a new line, and Shift+Tab moves back; on touch, Return makes a new line as it always does.
        if (event.shiftKey || touch) return false;
        if (event.key === "Tab" && modified) return false;
        // Nothing highlighted (partway): Enter is the box's own, and Tab picks the best match.
        if (event.key === "Enter" && highlight === NONE) return false;
        event.preventDefault();
        const target = picked ?? (highlight === NONE ? entries[0] : undefined);
        // While Claude Code's list is on its way, only a hive entry can be picked.
        if (target && (!looking || target.kind === "hive")) pick(target);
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

  const listId = `${id}-commands`;
  const optionId = (i: number) => `${id}-command-${i}`;
  const from = !commands?.claude
    ? null
    : commands.from
      ? `Commands for ${commands.from}`
      : "cardId" in commands.claude
        ? "Commands for this card's worktree"
        : "Commands for the project's checkout";

  return {
    open,
    looking,
    takesEscape: open,
    boxAria: commands
      ? {
          role: "combobox",
          "aria-autocomplete": "list",
          "aria-expanded": open,
          "aria-controls": listId,
          "aria-activedescendant": open && picked ? optionId(Math.min(highlight, entries.length - 1)) : undefined,
        }
      : {},
    readCaret,
    setFocused: setFocusedState,
    keyDown,
    list: open ? (
      <CommandList
        panelRef={panelRef}
        place={commands!.place}
        listId={listId}
        optionId={optionId}
        entries={entries}
        looking={looking}
        highlight={highlight}
        from={from}
        onPick={pick}
        onHover={(i) => setHighlight((h) => (h === NONE ? NONE : i))}
      />
    ) : null,
  };
}

const EMPTY: ClaudeCommand[] = [];
const EMPTY_HIVE: HiveCommand[] = [];
/** `/hive:list` and `/hive:read`: they write themselves into the box and press nothing. */
const CARD_ENTRIES: HiveCommand[] = [
  { name: HIVE_LIST_COMMAND, label: "List the project's cards", enabled: true, reason: null, insert: true },
  { name: HIVE_READ_COMMAND, label: "Read one of the project's cards", enabled: true, reason: null, insert: true, argumentHint: "<card>" },
];
const EMPTY_ENTRIES: CommandEntry[] = [];

/** An idea text box's `commands`: `/hive:list` and `/hive:read` alone, about these cards; none without a source. */
export function ideaCommands(cards: CommandSource | null): TextBoxCommands | undefined {
  return cards ? { hive: EMPTY_HIVE, claude: null, cards, place: "below" } : undefined;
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

interface ListProps {
  panelRef: RefObject<HTMLDivElement | null>;
  place: TextBoxCommands["place"];
  listId: string;
  optionId: (i: number) => string;
  entries: CommandEntry[];
  looking: boolean;
  highlight: number;
  /** The key line's last words, or null with no Claude Code list. */
  from: string | null;
  onPick: (entry: CommandEntry) => void;
  onHover: (i: number) => void;
}

/**
 * The list itself: a `listbox` of `option`s, each `/name` with its matched letters in bold, the argument hint muted, a
 * kind chip, and the description on one line (a greyed hive entry's reason instead); then, while Claude Code's list is
 * on its way, a Looking… row; and on a wide window the keys. A row picks on mousedown, so the box keeps the focus.
 */
export function CommandList({ panelRef, place, listId, optionId, entries, looking, highlight, from, onPick, onHover }: ListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.children[highlight];
    if (!list || !(row instanceof HTMLElement)) return;
    keepInView(list, row);
  }, [highlight, entries]);

  return (
    <div ref={panelRef} className={panel.panel} data-place={place}>
      <ul ref={listRef} className={panel.list} role="listbox" id={listId} aria-label="Commands" aria-busy={looking || undefined}>
        {entries.map((entry, i) => {
          const text = entry.enabled ? entry.description : (entry.reason ?? entry.description);
          return (
            <li
              key={`${entry.kind}:${entry.name}`}
              id={optionId(i)}
              className={`${panel.option} ${styles.row}`}
              role="option"
              aria-selected={i === highlight}
              aria-disabled={!entry.enabled || undefined}
              onMouseDown={(event) => {
                // The box keeps the focus, and a greyed entry can't be picked.
                event.preventDefault();
                if (entry.enabled) onPick(entry);
              }}
              onMouseMove={() => onHover(i)}
            >
              <span className={styles.name}>
                /<Name name={entry.name} hit={entry.hit} />
              </span>
              {entry.argumentHint ? <span className={styles.hint}>{entry.argumentHint}</span> : null}
              <span className={styles.kind} data-kind={entry.kind}>
                {KIND_WORDS[entry.kind]}
              </span>
              <span className={styles.description} title={entry.description || undefined}>
                {text}
              </span>
            </li>
          );
        })}
        {looking ? (
          <li className={panel.looking} role="option" aria-disabled="true" aria-selected="false">
            Looking…
          </li>
        ) : null}
      </ul>
      <p className={panel.keys}>↑ ↓ to move · Enter or Tab to pick · Esc to close{from ? ` · ${from}` : ""}</p>
    </div>
  );
}
