// Park: a card control in the card's ☰ that sends a card back to Ideas, keeping its work on its branch
// (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md).
// It isn't a lane action. The server's own guard, laneAfter(lane, "park") in backend board/moves.ts, has the last word;
// a backend unit test checks the two agree for every lane.
import type { Lane } from "./index";

/** The lanes a card can be parked from: Refine through Try it. */
export const PARK_LANES: readonly Lane[] = ["refine", "mockup", "spec", "plan", "build", "check", "tryit"];

/** Whether the card's ☰ lists Park for a card in this lane. */
export function canPark(lane: Lane): boolean {
  return PARK_LANES.includes(lane);
}

/** Park's question, naming the branch the work is kept on; "its branch" when the card has none. */
export function parkQuestion(branch: string | null): string {
  const kept = branch ? branch : "its branch";
  return `Park this card? It goes back to Ideas, and its work is kept on ${kept}. Start begins again from the latest main.`;
}
