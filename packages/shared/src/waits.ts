// Ideas that wait for another card (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, The link).
// What both sides read: the link as a summary carries it, whether it still waits, Start's reason, and the chain of
// ideas that wait for a card, directly or through other ideas.
import type { Lane } from "./index";

/**
 * What an idea waits for, built from the named card as it is now. Title and lane are null once that card is deleted,
 * which only a card on main can be without its waiting ideas, so a gone card always means one that landed.
 */
export interface WaitLink {
  id: string;
  title: string | null;
  lane: Lane | null;
}

/** The idea still waits: the card it names exists and isn't in Done. A null link never waits. */
export function stillWaits(link: WaitLink | null | undefined): boolean {
  return !!link && link.title !== null && link.lane !== null && link.lane !== "done";
}

/** Start's reason while an idea waits: the greyed button and the server's 409 both say it. */
export function startWaitReason(title: string): string {
  return `Start waits until “${title}” is on main.`;
}

/** One idea in a card's chain: the idea it waits through, or null when it waits for the card itself. */
export interface ChainEntry {
  id: string;
  title: string;
  through: { id: string; title: string } | null;
}

/** What `waitingChain` reads of a card: backend rows (`waitsFor` an id) and page summaries (a WaitLink) both fit. */
export interface ChainCard {
  id: string;
  title: string;
  lane: Lane;
  waitsFor: string | { id: string } | null;
}

const linkId = (waitsFor: ChainCard["waitsFor"]): string | null =>
  waitsFor == null ? null : typeof waitsFor === "string" ? waitsFor : waitsFor.id;

/**
 * Every idea that waits for `cardId`, directly or through other ideas, breadth-first and in input order within a
 * level. Only ideas can be in a chain: Start is refused while an idea still waits, and Done is final. A card in Done
 * has no chain, since its ideas no longer wait.
 */
export function waitingChain(cardId: string, cards: readonly ChainCard[]): ChainEntry[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  if (byId.get(cardId)?.lane === "done") return [];
  const chain: ChainEntry[] = [];
  const seen = new Set<string>([cardId]);
  let level: string[] = [cardId];
  while (level.length > 0) {
    const next: string[] = [];
    for (const parent of level) {
      for (const card of cards) {
        if (card.lane !== "ideas" || seen.has(card.id) || linkId(card.waitsFor) !== parent) continue;
        seen.add(card.id);
        const through = parent === cardId ? null : { id: parent, title: byId.get(parent)?.title ?? "" };
        chain.push({ id: card.id, title: card.title, through });
        next.push(card.id);
      }
    }
    level = next;
  }
  return chain;
}

/** One card an idea may wait for, as GET /api/projects/:id/wait-options lists it. `loop`: picking it is refused. */
export interface WaitOption {
  id: string;
  title: string;
  lane: Lane;
  loop: boolean;
}

/** GET /api/projects/:id/wait-options?for=<cardId>: the project's cards an idea may wait for, in board lane order. */
export interface WaitOptions {
  options: WaitOption[];
}
