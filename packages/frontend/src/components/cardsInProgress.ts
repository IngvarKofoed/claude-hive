import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fillSlots, type CardSummary, type ProjectChatSummary, type ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { byLane, inProgress } from "./cardBadge";
import { applyProjectEvent } from "./projectList";
import { useProjectFilter } from "./projectFilterContext";

export interface ProgressGroup {
  project: ProjectSummary;
  /** The project's cards from Refine through Ship, in lane order; empty for a project with none in progress. */
  cards: CardSummary[];
  /** How many of the project's cards are in Ideas: the heading's Ideas count. */
  ideas: number;
  /** The project's chats: the heading's Chat shows ● while one of them asks. */
  chats: ProjectChatSummary[];
}

export interface CardsInProgress {
  /** Every project the Projects filter shows, in board order, with or without a card in progress. */
  groups: ProgressGroup[];
  /** The cards across `groups`. */
  count: number;
  /** The first load has settled, either way. */
  loaded: boolean;
  /** The last load failed; the next one that succeeds clears it. */
  error: boolean;
  /**
   * Home's drop (docs/specs/2026-12-02-project-sorting-order.md, Home: saving): the shown projects in their new order.
   * The column shows it at once and saves it, one save at a time.
   */
  reorder: (visibleIds: string[]) => void;
  /** The server's words when the last save of the order failed; the next save that works clears it. */
  saveError: string | null;
}

/**
 * The order the column draws: `override` while a save runs or waits, the confirmed order otherwise. A project the
 * override doesn't name, such as one added meanwhile, goes last, and one that's gone is skipped.
 */
function shownOrder(projects: ProjectSummary[], override: string[] | null): string[] {
  const confirmed = projects.map((project) => project.id);
  if (!override) return confirmed;
  const present = new Set(confirmed);
  const named = new Set(override);
  return [...override.filter((id) => present.has(id)), ...confirmed.filter((id) => !named.has(id))];
}

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((x) => x.id === item.id);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
}

/**
 * Every project shown, with its cards in progress, its number of ideas and its chats, for Home's In progress column
 * (docs/specs/2026-11-29-cards-in-progress-beside-for-you.md, docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md).
 * It loads the board when the page mounts and again when the event stream reopens, and keeps it current from the card,
 * project and project chat events as the Board page does.
 */
export function useCardsInProgress(): CardsInProgress {
  // The projects in the confirmed order: the last order the hive is known to hold, from the last load, the last
  // `projects.reordered` or the last save's answer. The ref is the truth, so a drop reads it at once.
  const [projects, setProjectsState] = useState<ProjectSummary[]>([]);
  const projectsRef = useRef(projects);
  // The shown order while a save runs or waits; null while the column shows the confirmed order.
  const [override, setOverrideState] = useState<string[] | null>(null);
  const overrideRef = useRef(override);
  const [cards, setCards] = useState<CardSummary[]>([]);
  const [chats, setChats] = useState<ProjectChatSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { isShown } = useProjectFilter();
  // A load that a newer one overtook is dropped, whichever way it ends.
  const counter = useRef(0);
  // One save at a time: whether one runs, the latest drop that waits for it, and whether a `projects.reordered`
  // arrived since it was sent, which is as new as its answer or newer.
  const saving = useRef(false);
  const waitingDrop = useRef<string[] | null>(null);
  const reorderedSinceSend = useRef(false);

  const setProjects = useCallback((next: (prev: ProjectSummary[]) => ProjectSummary[]) => {
    projectsRef.current = next(projectsRef.current);
    setProjectsState(projectsRef.current);
  }, []);
  const setOverride = useCallback((next: string[] | null) => {
    overrideRef.current = next;
    setOverrideState(next);
  }, []);

  const load = useCallback(async () => {
    const mine = ++counter.current;
    try {
      const board = await api.board();
      if (mine !== counter.current) return;
      // While a save runs or waits, the override keeps the column as you dropped it.
      setProjects(() => board.projects);
      setCards(board.cards);
      setChats(board.chats);
      setError(false);
      setLoaded(true);
    } catch {
      if (mine !== counter.current) return;
      setError(true);
      setLoaded(true);
    }
  }, [setProjects]);

  useEffect(() => {
    void load();
  }, [load]);

  // Refetch whatever changed while the stream was down.
  useStreamOpen(() => void load());

  useHiveEvents((event) => {
    if (event.type === "project.updated" || event.type === "projects.reordered") {
      if (event.type === "projects.reordered") reorderedSinceSend.current = true;
      setProjects((prev) => applyProjectEvent(prev, event));
    } else if (event.type === "project.deleted") {
      setProjects((prev) => applyProjectEvent(prev, event));
      setCards((prev) => prev.filter((card) => card.projectId !== event.projectId));
      setChats((prev) => prev.filter((chat) => chat.projectId !== event.projectId));
    } else if (event.type === "card.updated") setCards((prev) => upsert(prev, event.card));
    else if (event.type === "card.deleted") setCards((prev) => prev.filter((card) => card.id !== event.cardId));
    else if (event.type === "projectChat.updated") setChats((prev) => upsert(prev, event.chat));
    else if (event.type === "projectChat.deleted") setChats((prev) => prev.filter((chat) => chat.id !== event.chatId));
  });

  const send = useCallback(
    (visibleIds: string[]) => {
      saving.current = true;
      reorderedSinceSend.current = false;
      let failure: string | null = null;
      api.reorderProjects(visibleIds).then(
        (answer) => {
          if (!reorderedSinceSend.current) {
            const projectIds = answer.projects.map((project) => project.id);
            setProjects((prev) => applyProjectEvent(prev, { type: "projects.reordered", projectIds }));
          }
        },
        (err: unknown) => {
          failure = (err instanceof Error ? err.message : "Unknown error").replace(/\.\s*$/, "");
        },
      ).finally(() => {
        saving.current = false;
        if (failure === null) setSaveError(null);
        const next = waitingDrop.current;
        if (next) {
          // The latest drop names every shown project, so it covers this save, failed or not.
          waitingDrop.current = null;
          send(next);
          return;
        }
        setOverride(null);
        if (failure !== null) setSaveError(failure);
      });
    },
    [setProjects, setOverride],
  );

  const reorder = useCallback(
    (visibleIds: string[]) => {
      const shown = shownOrder(projectsRef.current, overrideRef.current);
      const next = fillSlots(shown, visibleIds);
      if (sameOrder(next, shown)) return;
      setOverride(next);
      if (saving.current) waitingDrop.current = visibleIds;
      else send(visibleIds);
    },
    [send, setOverride],
  );

  const groups = useMemo(() => {
    const byId = new Map(projects.map((project) => [project.id, project]));
    return shownOrder(projects, override)
      .map((id) => byId.get(id)!)
      .filter((project) => isShown(project.id))
      .map((project) => ({
        project,
        cards: byLane(cards.filter((card) => card.projectId === project.id && inProgress(card))),
        ideas: cards.filter((card) => card.projectId === project.id && card.lane === "ideas").length,
        chats: chats.filter((chat) => chat.projectId === project.id),
      }));
  }, [projects, override, cards, chats, isShown]);
  const count = useMemo(() => groups.reduce((sum, group) => sum + group.cards.length, 0), [groups]);

  return { groups, count, loaded, error, reorder, saveError };
}
