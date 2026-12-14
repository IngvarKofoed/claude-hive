// The `/` word a box's command list follows, and how the list matches it
// (docs/specs/2026-12-14-commands-in-all-chats.md, The `/` word and The list). Pure, like `mentionAt`.
import type { ClaudeCommand } from "@hive/shared";

/** The `/` word the cursor is in: `start` is the `/`, `end` where the word ends, `query` what lies between `/` and the cursor. */
export interface CommandWord {
  start: number;
  end: number;
  query: string;
}

const isSpace = (char: string) => /\s/.test(char);

/**
 * The box's first word, when it starts with `/` and the cursor is inside it (after the `/`, up to the word's end), or
 * null. Whitespace may come before it. A later `/` word is none, and neither is a selection that isn't empty.
 */
export function commandAt(value: string, caret: number, selectionEnd: number = caret): CommandWord | null {
  if (selectionEnd !== caret) return null;
  let start = 0;
  while (start < value.length && isSpace(value[start]!)) start += 1;
  if (value[start] !== "/") return null;
  let end = start;
  while (end < value.length && !isSpace(value[end]!)) end += 1;
  if (caret <= start || caret > end) return null;
  return { start, end, query: value.slice(start + 1, caret) };
}

/** Whether the whole trimmed text is one `/` word: `/acc` is, `/acc it broke` and the empty text are not. */
export function onlyCommandWord(text: string): boolean {
  return /^\s*\/\S*\s*$/.test(text);
}

/** One of the hive's own entries in a box's `/` list: a lane action of the place, or a project chat's draft. */
export interface HiveCommand {
  /** With the `hive:`, without the `/`. */
  name: string;
  /** The button's label, shown as the entry's description. */
  label: string;
  enabled: boolean;
  /** Why it's greyed, shown in place of the description. */
  reason: string | null;
  /** What picking it does: the place's own press. */
  press: () => void;
}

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
        argumentHint: "",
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
