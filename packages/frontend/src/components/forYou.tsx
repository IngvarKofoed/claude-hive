import { createContext, useCallback, useContext, useMemo, useRef, type ReactNode } from "react";
import type { ForYouChat, ForYouItem, HiveEvent } from "@hive/shared";
import { ownBackend, type Backend } from "../api/backend";
import type { Reach } from "./backendReach";
import { sliceOf, useEveryBackend } from "./everyBackend";
import { useProjectFilter } from "./projectFilterContext";

/**
 * One waiting entry and the backend it came from: its lane actions and links go there. A card's, or a project chat's
 * whose question waits (docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md).
 */
export type ForYouEntryOf =
  | { kind: "card"; item: ForYouItem; backend: Backend }
  | { kind: "chat"; chat: ForYouChat; backend: Backend };

const sinceOf = (entry: ForYouEntryOf): string => (entry.kind === "card" ? entry.item.since : entry.chat.since);

export interface ForYouValue {
  /** The cards that wait for you in the projects shown, across every backend. */
  items: ForYouItem[];
  /** The project chats whose question waits, in the projects shown, across every backend. */
  chats: ForYouChat[];
  /** Home's count: every entry, cards and chats, which the header, both badges and Home's empty state read. */
  count: number;
  /**
   * Cards and chats together, with each entry's backend, oldest first by `since`, ties cards first, then in list order
   * (docs/specs/2026-12-19-several-backends-in-one-page.md, Home).
   */
  entries: ForYouEntryOf[];
  /** Each backend's state, in list order: whether it has answered, and whether it can be reached (the app badge reads it). */
  backends?: { backend: Backend; answered: boolean; reach: Reach }[];
  /** The page's own backend has answered or failed once; the others' entries arrive when they do. */
  loaded: boolean;
  /** The page's own backend's last load failure. */
  error: string | null;
  /**
   * Fetch the list again, after you pressed something that moves a card: one backend's with its `backend`, every
   * backend's without. The promise resolves once the newest load has settled, even when a later load (an event's)
   * supersedes this one, so the list is then the one For you shows. It never rejects: a failed load sets `error`.
   * Outside a provider it resolves at once and fetches nothing.
   */
  reload: (backend?: Backend) => Promise<void>;
}

const EMPTY: ForYouValue = { items: [], chats: [], count: 0, entries: [], loaded: false, error: null, reload: async () => {} };
const ForYouContext = createContext<ForYouValue>(EMPTY);

/**
 * Everything waiting for you in the projects the Projects filter shows, kept fresh from the event stream. Outside a
 * provider it is empty and quiet.
 */
export function useForYou(): ForYouValue {
  return useContext(ForYouContext);
}

export function ForYouProvider({ children }: { children: ReactNode }) {
  // Each card's last app.updated, as its appStopped and each process's state: a Try it entry's app line changes only
  // with those, while output alone fires app.updated up to once a second
  // (docs/specs/2026-11-29-accept-and-the-app-s-link-on-for-you.md, Keeping it live). Events for cards the list doesn't
  // show in Try it count too: a card's first `running` can arrive before the load that lists it. Cards are unique
  // across backends, so one map serves them all.
  const appKeys = useRef(new Map<string, string>());

  const refetchOn = useCallback((event: HiveEvent): boolean => {
    if (event.type === "app.updated") {
      const key = JSON.stringify([event.appStopped, event.apps.map((a) => [a.what, a.port, a.state])]);
      if (appKeys.current.get(event.cardId) === key) return false;
      appKeys.current.set(event.cardId, key);
      return true;
    }
    if (event.type === "card.deleted") appKeys.current.delete(event.cardId);
    return (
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
      (event.type === "chat.message" && event.item.kind === "error") ||
      // A project chat's question is set and cleared with projectChat.pending; its title or its delete come with the others.
      event.type === "projectChat.pending" ||
      event.type === "projectChat.updated" ||
      event.type === "projectChat.deleted"
    );
  }, []);

  const slices = useEveryBackend((api) => api.forYou(), refetchOn);

  // Hidden means hidden: the count and the list both cover the shown projects only.
  const { isShown } = useProjectFilter();
  const entries = useMemo(() => {
    const cards = slices.flatMap((slice) =>
      (slice.data?.items ?? [])
        .filter((item) => isShown(item.card.projectId))
        .map((item): ForYouEntryOf => ({ kind: "card", item, backend: slice.backend })),
    );
    // A backend on an older version answers without chats: none.
    const chats = slices.flatMap((slice) =>
      (slice.data?.chats ?? [])
        .filter((chat) => isShown(chat.chat.projectId))
        .map((chat): ForYouEntryOf => ({ kind: "chat", chat, backend: slice.backend })),
    );
    // Oldest first across cards and chats; the sort is stable, so ties keep cards first, then list order.
    return [...cards, ...chats].sort((a, b) => Date.parse(sinceOf(a)) - Date.parse(sinceOf(b)));
  }, [slices, isShown]);
  const items = useMemo(() => entries.flatMap((e) => (e.kind === "card" ? [e.item] : [])), [entries]);
  const chats = useMemo(() => entries.flatMap((e) => (e.kind === "chat" ? [e.chat] : [])), [entries]);
  const count = entries.length;

  // One function for the provider's life, reading the newest slices when it's called.
  const latest = useRef(slices);
  latest.current = slices;
  const reload = useCallback(async (backend?: Backend): Promise<void> => {
    const targets = backend ? latest.current.filter((s) => s.backend.base === backend.base) : latest.current;
    await Promise.all(targets.map((s) => s.reload()));
  }, []);

  const own = sliceOf(slices, ownBackend());
  // With several backends the page's own is down like any other (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md):
  // Home is loaded once it has settled or read unreachable, and its failure shows only while it answers; a machine that
  // is down is already shown as such. With only its own, it's as it always was.
  const several = slices.length > 1;
  const loaded = (several ? own?.settled : own?.loaded) ?? false;
  const error = (several && own?.reach !== "ok" ? null : own?.error) ?? null;
  const states = slices.map((s) => `${s.backend.base}|${s.data !== null}|${s.reach}`).join(";");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const backends = useMemo(() => slices.map((s) => ({ backend: s.backend, answered: s.data !== null, reach: s.reach })), [states]);
  const value = useMemo(
    () => ({ items, chats, count, entries, backends, loaded, error, reload }),
    [items, chats, count, entries, backends, loaded, error, reload],
  );
  return <ForYouContext.Provider value={value}>{children}</ForYouContext.Provider>;
}
