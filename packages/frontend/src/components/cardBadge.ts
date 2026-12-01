import { LANES, ordinal, stillWaits, type CardSummary } from "@hive/shared";
import type { BadgeTone } from "./ui/Badge";

export interface CardBadge {
  tone: BadgeTone;
  label: string;
  /** The badge's symbol alone (● ▶), shown by a Compact tile; null when the badge has no symbol. */
  symbol: string | null;
  /** The badge's words without the symbol. */
  text: string;
}

/**
 * The badge a card's tile shows, and the one rule the Board's "waiting for you" counts by
 * (docs/specs/2026-11-27-board-by-project.md): none in Ideas, which wait for Start rather than an answer, and none in
 * Done; otherwise the card's state. The exception is an idea whose card is on main: it waits for you to Start it, so it
 * is ● needs you and counts on the board's summary (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md).
 */
export function cardBadge(card: CardSummary): CardBadge | null {
  if (card.lane === "ideas" && card.waitsFor && !stillWaits(card.waitsFor)) {
    return { tone: "needs-you", label: "● needs you", symbol: "●", text: "needs you" };
  }
  if (card.lane === "ideas" || card.lane === "done") return null;
  return card.state === "working"
    ? { tone: "working", label: "▶ working", symbol: "▶", text: "working" }
    : { tone: "needs-you", label: "● needs you", symbol: "●", text: "needs you" };
}

/** "Queued · 2nd" for a card waiting its turn to land on main; null when it isn't queued. */
export function queueLabel(card: CardSummary): string | null {
  return card.queuePlace == null ? null : `Queued · ${ordinal(card.queuePlace)}`;
}

/** A card from Refine through Ship: neither an idea nor landed. */
export function inProgress(card: CardSummary): boolean {
  return card.lane !== "ideas" && card.lane !== "done";
}

const laneIndex = (card: CardSummary) => LANES.findIndex((lane) => lane.id === card.lane);

/**
 * The cards in lane order, as a new array: never by state, so a card moves only when it changes lane. The sort is
 * stable, so cards in one lane keep the order they came in (the board's: oldest first). The input is left as it is,
 * since callers pass React state.
 */
export function byLane(cards: CardSummary[]): CardSummary[] {
  return cards.slice().sort((a, b) => laneIndex(a) - laneIndex(b));
}

const needsYou = (card: CardSummary) => cardBadge(card)?.tone === "needs-you";

/**
 * The line under the Board title: "4 projects · 10 cards in progress · 7 waiting for you". With the Projects filter
 * on (fewer shown than there are), it counts the shown projects' cards only, and names the hidden projects' waiting
 * cards at the end when there are any: "2 of 5 projects shown · 4 cards in progress · 3 waiting for you · 1 waiting
 * in hidden projects".
 */
export function boardSummary(
  totalProjects: number,
  shownProjects: number,
  shownCards: CardSummary[],
  hiddenCards: CardSummary[],
): string {
  const going = shownCards.filter(inProgress).length;
  const waiting = shownCards.filter(needsYou).length;
  const projects =
    shownProjects !== totalProjects
      ? `${shownProjects} of ${totalProjects} projects shown`
      : totalProjects === 1
        ? "1 project"
        : `${totalProjects} projects`;
  const progress = going === 1 ? "1 card in progress" : `${going} cards in progress`;
  const you = waiting === 0 ? "nothing waiting for you" : `${waiting} waiting for you`;
  const line = `${projects} · ${progress} · ${you}`;
  const hiddenWaiting = shownProjects !== totalProjects ? hiddenCards.filter(needsYou).length : 0;
  return hiddenWaiting > 0 ? `${line} · ${hiddenWaiting} waiting in hidden projects` : line;
}
