// Park: a card control in the card's ☰ that sends a card back to Ideas, keeping its work on its branch
// (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md).
// It isn't a lane action, except on a plan's wait line (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md),
// which offers it first. The server's own guard, laneAfter(lane, "park") in backend board/moves.ts, has the last word;
// a backend unit test checks the two agree for every lane.
import type { ChatItem, Lane } from "./index";
import type { WaitLink } from "./waits";

/** The lanes a card can be parked from: Refine through Try it. */
export const PARK_LANES: readonly Lane[] = ["refine", "mockup", "spec", "plan", "build", "check", "tryit"];

/** Whether the card's ☰ lists Park for a card in this lane. */
export function canPark(lane: Lane): boolean {
  return PARK_LANES.includes(lane);
}

/**
 * The card a Park would set as the idea's Waits for, as the page reads it: the card a plan's wait names, while the card is
 * in Plan, that wait is the lane's last line and no turn runs (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md,
 * Park). The hive has already dropped a card Park wouldn't set (`parkWaitTarget`), so a non-null card is one it sets.
 */
export function parkWaitCard(card: { lane: Lane; turnRunning: boolean; lastChat: ChatItem | null }): WaitLink | null {
  const last = card.lastChat;
  if (card.lane !== "plan" || card.turnRunning || last?.kind !== "error") return null;
  const named = last.wait?.card ?? null;
  return named && named.title !== null ? named : null;
}

/**
 * Park's question, naming the branch the work is kept on; "its branch" when the card has none. With the card a plan's
 * wait names, it says the idea waits for it, or reads ready to Start when that card is on main.
 */
export function parkQuestion(branch: string | null, waitsFor: WaitLink | null = null): string {
  const kept = branch ? branch : "its branch";
  if (waitsFor?.title) {
    if (waitsFor.lane === "done") {
      return `Park this card? It goes back to Ideas, ready to Start, since “${waitsFor.title}” is on main. Its work is kept on ${kept}. Start begins again from the latest main.`;
    }
    return `Park this card? It goes back to Ideas and waits for “${waitsFor.title}”. Its work is kept on ${kept}. Start begins again from the latest main.`;
  }
  return `Park this card? It goes back to Ideas, and its work is kept on ${kept}. Start begins again from the latest main.`;
}
