// What an idea may wait for (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Choosing what an idea
// waits for). One check that the add, the edit, Make it phases' Add and the picker's options all read, so the greyed
// option and the 409 can't disagree.
import { waitingChain } from "@hive/shared";
import type { CardRow } from "../db";

export const GONE = "That card is gone.";
export const OTHER_PROJECT = "An idea can only wait for a card of its own project.";
export const ON_MAIN = "That card is on main already.";
export const LOOP = "That would make the ideas wait for each other.";

export interface PickContext {
  /** The idea that would wait; null for a new one, which nothing can wait for yet. */
  ideaId: string | null;
  projectId: string;
  /** Every card, as the database holds them now. */
  cards: readonly CardRow[];
  /** Cards being deleted, which are gone to every pick. */
  deleting: ReadonlySet<string>;
}

/**
 * Why the idea may not wait for `pickId`, first match winning, or null when it may: a gone card, a card of another
 * project, one on main already, or the idea itself or an idea in its chain, which would make the ideas wait for each
 * other.
 */
export function waitPickRefusal(pickId: string, ctx: PickContext): string | null {
  const pick = ctx.cards.find((card) => card.id === pickId);
  if (!pick || ctx.deleting.has(pickId)) return GONE;
  if (pick.projectId !== ctx.projectId) return OTHER_PROJECT;
  if (pick.lane === "done") return ON_MAIN;
  if (ctx.ideaId === null) return null;
  if (pickId === ctx.ideaId || waitingChain(ctx.ideaId, ctx.cards).some((entry) => entry.id === pickId)) return LOOP;
  return null;
}

/**
 * The card Park sets as the idea's Waits for, from a plan's wait that names it
 * (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Park): the named card, or null when it's gone, being
 * deleted, of another project, or would make the ideas wait for each other. A card that landed meanwhile still counts,
 * so the idea reads ready at once. The wait line's link, Park's question, its note and what it sets all follow this.
 */
export function parkWaitTarget(pickId: string, ctx: PickContext): CardRow | null {
  const refusal = waitPickRefusal(pickId, ctx);
  if (refusal !== null && refusal !== ON_MAIN) return null;
  return ctx.cards.find((card) => card.id === pickId) ?? null;
}
