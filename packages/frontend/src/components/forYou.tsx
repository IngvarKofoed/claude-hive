import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ForYouItem } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { useProjectFilter } from "./projectFilterContext";

export interface ForYouValue {
  items: ForYouItem[];
  loaded: boolean;
  error: string | null;
  /**
   * Fetch the list again, after you pressed something that moves a card. The promise resolves once the newest load has
   * settled, even when a later load (an event's) supersedes this one, so the list is then the one For you shows. It
   * never rejects: a failed load sets `error`. Outside a provider it resolves at once and fetches nothing.
   */
  reload: () => Promise<void>;
}

const EMPTY: ForYouValue = { items: [], loaded: false, error: null, reload: async () => {} };
const ForYouContext = createContext<ForYouValue>(EMPTY);

/**
 * Everything waiting for you in the projects the Projects filter shows, kept fresh from the event stream. Outside a
 * provider it is empty and quiet.
 */
export function useForYou(): ForYouValue {
  return useContext(ForYouContext);
}

export function ForYouProvider({ children }: { children: ReactNode }) {
  const [allItems, setAllItems] = useState<ForYouItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counter = useRef(0);
  // The newest load's promise: a load that a newer one supersedes settles with it, not on its own stale response.
  const latest = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback((): Promise<void> => {
    const mine = ++counter.current;
    const run = (async (): Promise<void> => {
      try {
        const response = await api.forYou();
        if (mine !== counter.current) return latest.current;
        setAllItems(response.items);
        setError(null);
      } catch (err) {
        if (mine !== counter.current) return latest.current;
        setError(err instanceof Error ? err.message : "Could not load what is waiting for you.");
      } finally {
        if (mine === counter.current) setLoaded(true);
      }
    })();
    latest.current = run;
    return run;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Each card's last app.updated, as its appStopped and each process's state: a Try it entry's app line changes only
  // with those, while output alone fires app.updated up to once a second
  // (docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md, Keeping it live). Events for cards the list doesn't
  // show in Try it count too: a card's first `running` can arrive before the load that lists it.
  const appKeys = useRef(new Map<string, string>());

  useStreamOpen(() => void load());
  useHiveEvents((event) => {
    if (event.type === "app.updated") {
      const key = JSON.stringify([event.appStopped, event.apps.map((a) => [a.what, a.port, a.state])]);
      if (appKeys.current.get(event.cardId) === key) return;
      appKeys.current.set(event.cardId, key);
      void load();
      return;
    }
    if (event.type === "card.deleted") appKeys.current.delete(event.cardId);
    if (
      // A Try it entry's app line: a setup that starts or ends.
      event.type === "setup.updated" ||
      event.type === "card.updated" ||
      event.type === "card.deleted" ||
      event.type === "pending.updated" ||
      // A recolored or removed project changes the dot and name on its entries.
      event.type === "project.updated" ||
      event.type === "project.deleted" ||
      event.type === "spec.updated" ||
      // A Mockup entry's link follows the designer's set_mockup, Good and Keep it after all, which can come with no card.updated.
      event.type === "mockup.updated" ||
      // An error line can arrive on a card that already needs you, with no card.updated: it's the entry's new line.
      (event.type === "chat.message" && event.item.kind === "error")
    )
      void load();
  });

  // Hidden means hidden: the count and the list both cover the shown projects only.
  const { isShown } = useProjectFilter();
  const items = useMemo(() => allItems.filter((item) => isShown(item.card.projectId)), [allItems, isShown]);

  const value = useMemo(() => ({ items, loaded, error, reload: load }), [items, loaded, error, load]);
  return <ForYouContext.Provider value={value}>{children}</ForYouContext.Provider>;
}
