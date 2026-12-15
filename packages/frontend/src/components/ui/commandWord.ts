// The `/` word a box's command list follows, anywhere in its text, and how the list matches it
// (docs/specs/2026-12-14-commands-in-all-chats.md, The `/` word and The list). Pure, like `mentionAt`.
import { HIVE_READ_COMMAND, type ClaudeCommand, type ReadableCards } from "@hive/shared";

/** The `/` word the cursor is in: `start` is the `/`, `end` where the word ends, `query` what lies between `/` and the cursor. */
export interface CommandWord {
  start: number;
  end: number;
  query: string;
}

const isSpace = (char: string) => /\s/.test(char);

/**
 * The `/` word the cursor is in, anywhere in the text, or null. The word is the run of non-whitespace around the cursor,
 * so it starts at the start of the text or right after whitespace; it must start with `/`, the cursor must be after the
 * `/`, and what lies between them may hold only the characters a command name does. A selection that isn't empty is none.
 */
export function commandAt(value: string, caret: number, selectionEnd: number = caret): CommandWord | null {
  if (selectionEnd !== caret) return null;
  let start = caret;
  while (start > 0 && !isSpace(value[start - 1]!)) start -= 1;
  let end = caret;
  while (end < value.length && !isSpace(value[end]!)) end += 1;
  if (value[start] !== "/" || caret <= start) return null;
  const query = value.slice(start + 1, caret);
  if (!/^[A-Za-z0-9_.:-]*$/.test(query)) return null;
  return { start, end, query };
}

/** Whether the whole trimmed text is one `/` word: `/acc` is, `/acc it broke` and the empty text are not. */
export function onlyCommandWord(text: string): boolean {
  return /^\s*\/\S*\s*$/.test(text);
}

/** One of the hive's own entries in a box's `/` list: a lane action of the place, or a project chat's draft. */
export type HiveCommand = {
  /** With the `hive:`, without the `/`. */
  name: string;
  /** The button's label, shown as the entry's description. */
  label: string;
  enabled: boolean;
  /** Why it's greyed, shown in place of the description. */
  reason: string | null;
} & (
  | {
      /** What picking it does: the place's own press. */
      press: () => void;
    }
  | {
      /** Picking it writes `/<name> ` into the box, as a Claude command's pick does, and presses nothing. */
      insert: true;
      argumentHint?: string;
    }
);

/** A row of the list: one entry, and which letters of its name matched. */
export interface CommandEntry {
  kind: "hive" | "yours" | "claude";
  /** With no `/`. */
  name: string;
  description: string;
  argumentHint: string;
  /** The matched letters of `name`, as `[from, to)`, or null. */
  hit: [number, number] | null;
  enabled: boolean;
  reason: string | null;
  hive?: HiveCommand;
}

const KIND_RANK = { hive: 0, yours: 1, claude: 2 } as const;
const HIVE_PREFIX = "hive:";

interface Candidate {
  entry: CommandEntry;
  names: string[];
}

/** Where `query` matched in a name, by tier: 0 equals, 1 starts with, 2 a part after `-` or `:` starts with, 3 contains. */
function locate(name: string, query: string): { tier: number; at: number } | null {
  const n = name.toLowerCase();
  if (n === query) return { tier: 0, at: 0 };
  if (n.startsWith(query)) return { tier: 1, at: 0 };
  for (let i = 1; i < n.length; i += 1) {
    if ((n[i - 1] === "-" || n[i - 1] === ":") && n.startsWith(query, i)) return { tier: 2, at: i };
  }
  const at = n.indexOf(query);
  return at >= 0 ? { tier: 3, at } : null;
}

/**
 * The entries that match `query`, best first, case-insensitive. A hive entry also matches on its name without `hive:`,
 * and aliases count as names. The tiers, in order: the name equals the query, starts with it, a part after `-` or `:`
 * starts with it, contains it, or the description contains it. Ties go Hive, Yours, Claude Code, then the shorter name,
 * then alphabetically. A bare `/` lists the hive entries first, in their order, then the rest alphabetically. An entry
 * that matches nothing is left out.
 */
export function matchCommands(query: string, hive: readonly HiveCommand[], claude: readonly ClaudeCommand[]): CommandEntry[] {
  const q = query.toLowerCase();
  const candidates: Candidate[] = [
    ...hive.map((h) => ({
      entry: {
        kind: "hive" as const,
        name: h.name,
        description: h.label,
        argumentHint: "insert" in h ? (h.argumentHint ?? "") : "",
        hit: null,
        enabled: h.enabled,
        reason: h.reason,
        hive: h,
      },
      names: h.name.startsWith(HIVE_PREFIX) ? [h.name, h.name.slice(HIVE_PREFIX.length)] : [h.name],
    })),
    ...claude.map((c) => ({
      entry: {
        kind: c.builtin ? ("claude" as const) : ("yours" as const),
        name: c.name,
        description: c.description,
        argumentHint: c.argumentHint,
        hit: null,
        enabled: true,
        reason: null,
      },
      names: [c.name, ...c.aliases],
    })),
  ];

  if (q === "") {
    const rest = candidates.filter((c) => c.entry.kind !== "hive").map((c) => c.entry);
    rest.sort((a, b) => a.name.localeCompare(b.name));
    return [...candidates.filter((c) => c.entry.kind === "hive").map((c) => c.entry), ...rest];
  }

  const ranked: { entry: CommandEntry; tier: number }[] = [];
  for (const { entry, names } of candidates) {
    let tier = 4;
    let hit = null as [number, number] | null;
    names.forEach((name, i) => {
      const found = locate(name, q);
      if (found && found.tier < tier) {
        tier = found.tier;
        // Only the name as shown carries letters to bold: its own, or its tail when `hive:` was left off, and never an alias.
        const shown = i === 0 ? 0 : i === 1 && entry.kind === "hive" ? entry.name.length - name.length : -1;
        hit = shown >= 0 ? [shown + found.at, shown + found.at + q.length] : null;
      }
    });
    if (tier === 4 && !entry.description.toLowerCase().includes(q)) continue;
    ranked.push({ entry: { ...entry, hit }, tier });
  }
  ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      KIND_RANK[a.entry.kind] - KIND_RANK[b.entry.kind] ||
      a.entry.name.length - b.entry.name.length ||
      a.entry.name.localeCompare(b.entry.name),
  );
  return ranked.map((r) => r.entry);
}

/** The card word the cursor is in: like `CommandWord`, `start` is its first character, there is no `/`. */
export interface CardWord {
  start: number;
  end: number;
  query: string;
}

/**
 * The word the cursor is in, when the word before it is exactly `/hive:read` (any case), or null: each `/hive:read` in
 * the text has its own. The cursor right after the whitespace that follows `/hive:read` counts, with an empty query. A
 * selection, a cursor inside a run of whitespace and a word that starts with `@` or `/` (the other lists') are none.
 */
export function cardWordAt(value: string, caret: number, selectionEnd: number = caret): CardWord | null {
  if (selectionEnd !== caret) return null;
  let start = caret;
  while (start > 0 && !isSpace(value[start - 1]!)) start -= 1;
  let end = caret;
  while (end < value.length && !isSpace(value[end]!)) end += 1;
  if (start === end && caret < value.length && isSpace(value[caret]!)) return null;
  let b = start;
  while (b > 0 && isSpace(value[b - 1]!)) b -= 1;
  if (b === start) return null;
  let a = b;
  while (a > 0 && !isSpace(value[a - 1]!)) a -= 1;
  if (value.slice(a, b).toLowerCase() !== `/${HIVE_READ_COMMAND}`) return null;
  if (value[start] === "@" || value[start] === "/") return null;
  return { start, end, query: value.slice(start, caret) };
}

/** A card of the list, as `api.readableCards` answers. */
export type ReadableCard = ReadableCards["cards"][number];

/** A row of the card list: the card, and which letters of its title matched, as `[from, to)`, or null (an id match). */
export interface CardMatch {
  card: ReadableCard;
  hit: [number, number] | null;
}

/**
 * The cards that match `query`, best first, case-insensitive: the title starts with it, a word of the title starts
 * with it, the title contains it, then the id starts with it. Ties keep the input order; a card that matches nothing is
 * left out, and an empty query keeps every card.
 */
export function matchCards(query: string, cards: readonly ReadableCard[]): CardMatch[] {
  const q = query.toLowerCase();
  if (q === "") return cards.map((card) => ({ card, hit: null }));
  const ranked: { match: CardMatch; tier: number; order: number }[] = [];
  cards.forEach((card, order) => {
    const title = card.title.toLowerCase();
    let tier = -1;
    let at = 0;
    if (title.startsWith(q)) tier = 0;
    else {
      for (let i = 1; i < title.length; i += 1) {
        if (/\s/.test(title[i - 1]!) && title.startsWith(q, i)) {
          tier = 1;
          at = i;
          break;
        }
      }
      if (tier < 0 && title.includes(q)) {
        tier = 2;
        at = title.indexOf(q);
      }
    }
    if (tier >= 0) ranked.push({ match: { card, hit: [at, at + q.length] }, tier, order });
    else if (card.id.toLowerCase().startsWith(q)) ranked.push({ match: { card, hit: null }, tier: 3, order });
  });
  ranked.sort((a, b) => a.tier - b.tier || a.order - b.order);
  return ranked.map((r) => r.match);
}
