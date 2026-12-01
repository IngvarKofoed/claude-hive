import { useOutletContext } from "react-router";
import type { Lane } from "@hive/shared";
import type { CardLive } from "./cardState";

/**
 * The card's four pages, which share one route frame: its lane view (the index route), History, Sessions and Tokens
 * (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
 */
export type CardPage = "lane" | "history" | "sessions" | "tokens";

/** What the frame hands the page below the band. It lives here, not in CardFrame.tsx, so the pages never import it. */
export interface CardFrameContext {
  /** The card, kept current by the frame's one useCardLive. */
  live: CardLive;
  /** Read the card again. */
  reload: () => Promise<void>;
  /** The card was deleted, here or in another tab. */
  gone: boolean;
  /** The finished lane being looked back at, from `?lane=`, or null for the card's current lane. */
  viewing: Lane | null;
  /**
   * The card was opened from Home: read from the location state when the frame mounted or its card changed, and kept
   * while it stays mounted (docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md).
   */
  fromForYou: boolean;
}

/** The frame's context, for a page rendered in its outlet. */
export function useCardFrame(): CardFrameContext {
  return useOutletContext<CardFrameContext>();
}
