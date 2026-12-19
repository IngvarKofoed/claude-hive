import { useCallback, useEffect, useRef, useState } from "react";
import type { CardDetail, HiveEvent } from "@hive/shared";
import { useBackend } from "./backendScope";
import { onStreamOpen, subscribe } from "../api/events";
import { applyCardEvent, type CardLive } from "./cardState";

/**
 * The card page's live state. It subscribes to the event stream before it fetches the card and holds whatever
 * arrives meanwhile, then applies it on top of the fetched card (chat items the fetch already has are skipped by
 * id). It refetches when the stream (re)connects and when the card changes lane, because the chat and the panels
 * belong to the lane.
 */
export function useCardLive(id: string | undefined) {
  const { api, backend } = useBackend();
  const [live, setLive] = useState<CardLive | null>(null);
  /** The card was deleted, here or elsewhere. */
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const liveRef = useRef<CardLive | null>(null);
  const bufferRef = useRef<HiveEvent[] | null>(null);
  const latestLoad = useRef(0);
  /** Set with `gone`: a card deleted together with its waiting ideas gets their card.deleted too, and mustn't refetch. */
  const goneRef = useRef(false);

  const load = useCallback(async () => {
    if (!id) return;
    const mine = ++latestLoad.current;
    const buffer: HiveEvent[] = [];
    bufferRef.current = buffer;
    try {
      const detail: CardDetail = await api.card(id);
      if (mine !== latestLoad.current) return;
      let next: CardLive = { detail, streaming: "", activity: null, activityWait: false };
      for (const event of buffer) next = applyCardEvent(next, event);
      bufferRef.current = null;
      liveRef.current = next;
      setLive(next);
      setError(null);
    } catch (err) {
      if (mine !== latestLoad.current) return;
      bufferRef.current = null;
      setError(err instanceof Error ? err.message : "Could not load the card.");
    }
  }, [id, api]);

  useEffect(() => {
    liveRef.current = null;
    setLive(null);
    setError(null);
    setGone(false);
    goneRef.current = false;
    const unsubscribe = subscribe((event) => {
      if (goneRef.current) return;
      // Checked before buffering: a delete during a load would otherwise be dropped with the buffer, or replayed onto a
      // card that no longer exists.
      if (event.type === "card.deleted" && event.cardId === id) {
        goneRef.current = true;
        setGone(true);
        return;
      }
      // A card that waits for this one: its chain (waitedBy) may have changed, which only a fetch tells. So may an idea
      // that now waits for this card, or for an idea in its chain: it joins the chain, and Delete must name it. Only an
      // idea can be in a chain, so a started card that once waited for this one doesn't refetch on every update.
      const concerned = (cardId: string | undefined) =>
        !!cardId && !!liveRef.current?.detail.waitedBy?.some((entry) => entry.id === cardId);
      const joins = (card: Extract<HiveEvent, { type: "card.updated" }>["card"]) =>
        card.lane === "ideas" && !!card.waitsFor && (card.waitsFor.id === id || concerned(card.waitsFor.id));
      if (
        (event.type === "card.deleted" && concerned(event.cardId)) ||
        (event.type === "card.updated" && event.card.id !== id && (concerned(event.card.id) || joins(event.card)))
      ) {
        void load();
        return;
      }
      if (bufferRef.current) {
        bufferRef.current.push(event);
        return;
      }
      const prev = liveRef.current;
      if (!prev) return;
      const next = applyCardEvent(prev, event);
      liveRef.current = next;
      setLive(next);
      if (event.type === "card.updated" && event.card.id === prev.detail.id && event.card.lane !== prev.detail.lane) {
        void load();
      }
      // No event carries the amendment's takenOver, and it turns true with a hive note in the chat (you wrote, or the
      // writer ended waiting): load again, but only on an amendment's own untaken, unsigned Spec visit.
      const amendment = prev.detail.amendment;
      if (
        event.type === "chat.message" && event.cardId === prev.detail.id &&
        event.item.kind === "message" && event.item.from === "hive" &&
        prev.detail.lane === "spec" && amendment && !amendment.takenOver && amendment.signedOff === null
      ) {
        void load();
      }
    }, backend);
    // Whatever happened while the stream was down (a hive restart, a slow connect) is in the card itself.
    const unsubscribeOpen = onStreamOpen(() => void load(), backend);
    void load();
    return () => {
      unsubscribe();
      unsubscribeOpen();
      latestLoad.current++;
      bufferRef.current = null;
    };
  }, [id, load, backend]);

  return { live, error, reload: load, gone };
}
