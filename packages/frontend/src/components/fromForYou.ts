// Whether the card page was opened from a For you entry (docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md).
// The memory is React Router location state on the history entry: it never shows in the URL, so a typed or pasted
// address and the board never carry it, while a reload of the card page or browser Back to it keeps it.
import { useCallback, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router";
import { useBackend } from "./backendScope";
import { useForYou } from "./forYou";

/** The location state For you's entry link passes to the card page. */
export const FROM_FOR_YOU = { from: "for-you" } as const;

/** True only for a location state that says it came from For you; anything else, including no state, is false. */
export function cameFromForYou(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { from?: unknown }).from === FROM_FOR_YOU.from;
}

/**
 * Back to Home once something you did to the card went through: a lane action other than Stop, or Park from the card's
 * ☰ (docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md, Back to Home). It does nothing unless the card was opened
 * from Home. It reloads Home's list first, so the card you just moved on is gone from it when you land, and goes only
 * while the page still shows `cardId`, the card the thing was done to: an answer that arrives after you moved on to
 * another page or card mustn't pull you away. The card the page shows is the route's `:id`, so it's used under a card's
 * route only.
 */
export function useBackToHome(cardId: string | undefined, fromForYou: boolean): () => void {
  const navigate = useNavigate();
  const { reload } = useForYou();
  // The card page sits in its backend's scope, so only that backend's entries are read again.
  const { backend } = useBackend();
  const { id: routeId } = useParams();
  // The card the page shows, cleared when it goes.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = routeId ?? null;
    return () => {
      shown.current = null;
    };
  }, [routeId]);
  return useCallback(() => {
    if (!fromForYou || !cardId || shown.current !== cardId) return;
    void reload(backend).then(() => {
      if (shown.current === cardId) void navigate("/");
    });
  }, [fromForYou, cardId, reload, backend, navigate]);
}
