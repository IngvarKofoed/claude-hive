import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CardSummary, ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { byLane, inProgress } from "./cardBadge";
import { useProjectFilter } from "./projectFilterContext";

export interface ProgressGroup {
  project: ProjectSummary;
  /** The project's cards from Refine through Ship, in lane order. */
  cards: CardSummary[];
}

export interface CardsInProgress {
  /** The shown projects that have a card in progress, in board order. */
  groups: ProgressGroup[];
  /** The cards across `groups`. */
  count: number;
  /** The first load has settled, either way. */
  loaded: boolean;
  /** The last load failed; the next one that succeeds clears it. */
  error: boolean;
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((x) => x.id === item.id);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
}

/**
 * Every card in progress in the projects shown, for For you's In progress column
 * (docs/specs/2026-11-29-cards-in-progress-beside-for-you.md). It loads the board when the page mounts and again when
 * the event stream reopens, and keeps it current from the card and project events as the Board page does.
 */
export function useCardsInProgress(): CardsInProgress {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [cards, setCards] = useState<CardSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const { isShown } = useProjectFilter();
  // A load that a newer one overtook is dropped, whichever way it ends.
  const counter = useRef(0);

  const load = useCallback(async () => {
    const mine = ++counter.current;
    try {
      const board = await api.board();
      if (mine !== counter.current) return;
      setProjects(board.projects);
      setCards(board.cards);
      setError(false);
      setLoaded(true);
    } catch {
      if (mine !== counter.current) return;
      setError(true);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Refetch whatever changed while the stream was down.
  useStreamOpen(() => void load());

  useHiveEvents((event) => {
    if (event.type === "project.updated") setProjects((prev) => upsert(prev, event.project));
    else if (event.type === "project.deleted") {
      setProjects((prev) => prev.filter((project) => project.id !== event.projectId));
      setCards((prev) => prev.filter((card) => card.projectId !== event.projectId));
    } else if (event.type === "card.updated") setCards((prev) => upsert(prev, event.card));
    else if (event.type === "card.deleted") setCards((prev) => prev.filter((card) => card.id !== event.cardId));
  });

  const groups = useMemo(
    () =>
      projects
        .filter((project) => isShown(project.id))
        .map((project) => ({
          project,
          cards: byLane(cards.filter((card) => card.projectId === project.id && inProgress(card))),
        }))
        .filter((group) => group.cards.length > 0),
    [projects, cards, isShown],
  );
  const count = useMemo(() => groups.reduce((sum, group) => sum + group.cards.length, 0), [groups]);

  return { groups, count, loaded, error };
}
