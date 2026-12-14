import type { ChainEntry, Lane } from "@hive/shared";

/**
 * What Delete asks before it goes, naming what's lost (docs/specs/2026-11-27-delete-a-card.md, docs/specs/2026-12-14-bin-for-deleted-cards.md). The tile has less room,
 * so its card question is shorter; an idea has no git, and a landed card's commit stays on main.
 */
export function deleteQuestion(
  card: CardWords,
  place: "page" | "tile",
  chain: readonly ChainEntry[] = [],
): string {
  const question = cardQuestion(card, place);
  if (chain.length === 0) return question;
  return `${question} ${
    chain.length === 1 ? "This idea waits for it, and goes to the bin with it:" : `These ${chain.length} ideas wait for it, and go to the bin with it:`
  }`;
}

/** The ideas a Delete question lists under it: each marked with the idea it waits through, when that isn't the card. */
export function chainItems(chain: readonly ChainEntry[]): string[] {
  return chain.map((e) => (e.through ? `${e.title} (waits for ${e.through.title})` : e.title));
}

/** What a card's Delete question can read: the page has `parks`, the tile and the Ideas entry only `parkCount`. */
export interface CardWords {
  lane: Lane;
  branch?: string | null;
  /** "working" opens a tile's question with the turn that stops. */
  state?: string;
  parkCount?: number;
  parks?: readonly { branch: string }[];
}

/** "hive/x", "hive/x and hive/y", "hive/x, hive/y and hive/z". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const TO_BIN = "It goes to the bin for an hour, where you can restore it.";

function cardQuestion(card: CardWords, place: "page" | "tile"): string {
  const parked = (card.parkCount ?? card.parks?.length ?? 0) > 0;
  // Each Park keeps a branch, and a restart names a new one, so the old names are the distinct ones.
  const kept = [...new Set(card.parks?.map((p) => p.branch) ?? [])];
  // A started card names its current branch itself, so only the others are old; an idea has no current branch.
  const old = card.lane === "ideas" ? kept : kept.filter((b) => b !== card.branch);
  if (card.lane === "ideas") {
    if (place === "tile" || !card.parks) {
      return parked
        ? `Delete this idea and its old branch? ${TO_BIN} Work that isn't on main is lost.`
        : `Delete this idea? ${TO_BIN}`;
    }
    if (old.length === 0) return `Delete this idea? ${TO_BIN}`;
    const branches = old.length === 1 ? `Its old branch ${old[0]} is` : `Its old branches ${joinNames(old)} are`;
    return `Delete this idea? ${TO_BIN} ${branches} removed too. Work that isn't on main is lost.`;
  }
  if (card.lane === "done") return `Delete this card's history? ${TO_BIN} Its commit on main stays.`;
  if (place === "tile") {
    // A ▶ working card's question says its turn stops first.
    const bin = card.state === "working" ? "Its turn stops, and it goes to the bin for an hour, where you can restore it." : TO_BIN;
    const opening = `Delete this card${parked ? " and its branches" : ""}? ${bin}`;
    return parked
      ? `${opening} Then it's deleted for good, and work that isn't on main is lost.`
      : `${opening} Then it's deleted for good.`;
  }
  const names = old.length > 0 ? `the branches ${joinNames(card.branch ? [card.branch, ...old] : old)}` : card.branch ? `the branch ${card.branch}` : "its branch";
  return `Delete this card? ${TO_BIN} After that, its worktree and ${names} are removed and its history is deleted: work that isn't on main is lost.`;
}
