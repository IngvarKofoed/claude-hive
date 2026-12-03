import type { ChainEntry, Lane } from "@hive/shared";

/**
 * What Delete asks before it goes, naming what's lost (docs/specs/2026-11-27-delete-a-card.md). The tile has less room,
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
    chain.length === 1 ? "This idea waits for it, and is deleted too:" : `These ${chain.length} ideas wait for it, and are deleted too:`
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
  parkCount?: number;
  parks?: readonly { branch: string }[];
}

/** "hive/x", "hive/x and hive/y", "hive/x, hive/y and hive/z". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function cardQuestion(card: CardWords, place: "page" | "tile"): string {
  const parked = (card.parkCount ?? card.parks?.length ?? 0) > 0;
  // Each Park keeps a branch, and a restart names a new one, so the old names are the distinct ones.
  const kept = [...new Set(card.parks?.map((p) => p.branch) ?? [])];
  // A started card names its current branch itself, so only the others are old; an idea has no current branch.
  const old = card.lane === "ideas" ? kept : kept.filter((b) => b !== card.branch);
  if (card.lane === "ideas") {
    if (place === "tile" || !card.parks) {
      return parked ? "Delete this idea and its old branch? Work that isn't on main is lost." : "Delete this idea?";
    }
    if (old.length === 0) return "Delete this idea?";
    const branches = old.length === 1 ? `Its old branch ${old[0]} is` : `Its old branches ${joinNames(old)} are`;
    return `Delete this idea? ${branches} removed too. Work that isn't on main is lost.`;
  }
  if (card.lane === "done") return "Delete this card's history? Its commit on main stays.";
  if (place === "tile") {
    return parked
      ? "Delete this card and its branches? Work that isn't on main is lost."
      : "Delete this card and its branch? Work that isn't on main is lost.";
  }
  if (old.length > 0) {
    const names = joinNames(card.branch ? [card.branch, ...old] : old);
    return `Delete this card? Its worktree and the branches ${names} are removed, and its history is deleted. Work that isn't on main is lost.`;
  }
  const branch = card.branch ? `the branch ${card.branch}` : "its branch";
  return `Delete this card? Its worktree and ${branch} are removed, and its history is deleted. Work that isn't on main is lost.`;
}
