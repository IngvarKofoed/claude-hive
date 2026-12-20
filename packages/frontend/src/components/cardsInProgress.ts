import { useCallback, useMemo, useRef, useState } from "react";
import {
  fillSlots,
  type BoardResponse,
  type CardSummary,
  type HiveEvent,
  type ProjectChatSummary,
  type ProjectSummary,
} from "@hive/shared";
import { ownBackend, type Backend } from "../api/backend";
import { apiFor } from "../api/client";
import type { Reach } from "./backendReach";
import { byLane, inProgress } from "./cardBadge";
import { sliceOf, useEveryBackend } from "./everyBackend";
import { applyProjectEvent } from "./projectList";
import { useProjectFilter } from "./projectFilterContext";

export interface ProgressGroup {
  project: ProjectSummary;
  /** The backend that owns the project: its tiles and heading links go there, and a drag stays among its projects. */
  backend: Backend;
  /** The project's cards from Refine through Ship, in lane order; empty for a project with none in progress. */
  cards: CardSummary[];
  /** How many of the project's cards are in Ideas: the heading's Ideas count. */
  ideas: number;
  /** The project's chats: the heading's Chat shows ● while one of them asks. */
  chats: ProjectChatSummary[];
}

/** One backend's part of the column (docs/specs/2026-12-19-several-backends-in-one-page.md, Machine groups). */
export interface MachineProgress {
  backend: Backend;
  /** The backend's shown projects, in its order. */
  groups: ProgressGroup[];
  /** The backend has answered since load; until then its heading and one line are all the column shows of it. */
  answered: boolean;
  /** Its first load is still under way, and it hasn't read as unreachable: the heading alone, no line yet. */
  loading: boolean;
  reach: Reach;
}

export interface CardsInProgress {
  /** Every project the Projects filter shows, machine by machine (the page's own first), each in board order. */
  groups: ProgressGroup[];
  /** The same, one entry per backend, answered or not. */
  machines: MachineProgress[];
  /** The cards across `groups`. */
  count: number;
  /** The own backend's first load has settled, either way, or it reads as unreachable. */
  loaded: boolean;
  /**
   * Every backend's last load failed; the next one that succeeds clears it. With several backends a machine that can't
   * be reached, or hasn't been read yet, says so in its own group, so only one that reads ok counts as failed
   * (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md).
   */
  error: boolean;
  /**
   * Home's drop (docs/specs/2026-12-02-project-sorting-order.md, Home: saving): the shown projects' new order, every
   * machine's together. Each backend whose projects moved shows it at once and saves its own part, one save at a
   * time.
   */
  reorder: (visibleIds: string[]) => void;
  /** The server's words when the last save of the order failed; the next save that works clears it. */
  saveError: string | null;
}

/**
 * The order the column draws: `override` while a save runs or waits, else `confirmed`, the order a save's answer gave
 * before its event came, else the order the backend lists. A project the order doesn't name, such as one added
 * meanwhile, goes last, and one that's gone is skipped.
 */
function shownOrder(projects: ProjectSummary[], first: string[] | null | undefined): string[] {
  const listed = projects.map((project) => project.id);
  if (!first) return listed;
  const present = new Set(listed);
  const named = new Set(first);
  return [...first.filter((id) => present.has(id)), ...listed.filter((id) => !named.has(id))];
}

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index]);
const orderKey = (projects: ProjectSummary[] | undefined) => (projects ?? []).map((p) => p.id).join(",");

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((x) => x.id === item.id);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
}

/** What the column's and the Board's events do to one backend's board: the one the page keeps current from its stream. */
export function applyBoardEvent(board: BoardResponse, event: HiveEvent): BoardResponse {
  if (event.type === "project.updated" || event.type === "projects.reordered") {
    const projects = applyProjectEvent(board.projects, event);
    return projects === board.projects ? board : { ...board, projects };
  }
  if (event.type === "project.deleted") {
    return {
      projects: applyProjectEvent(board.projects, event),
      cards: board.cards.filter((card) => card.projectId !== event.projectId),
      chats: board.chats.filter((chat) => chat.projectId !== event.projectId),
    };
  }
  if (event.type === "card.updated") return { ...board, cards: upsert(board.cards, event.card) };
  if (event.type === "card.deleted") return { ...board, cards: board.cards.filter((card) => card.id !== event.cardId) };
  if (event.type === "projectChat.updated") return { ...board, chats: upsert(board.chats, event.chat) };
  if (event.type === "projectChat.deleted") return { ...board, chats: board.chats.filter((chat) => chat.id !== event.chatId) };
  return board;
}

const NO_EVENTS = () => false;

/** One backend's save of its order: one at a time, with the latest drop that waits for it. */
interface Save {
  saving: boolean;
  waiting: string[] | null;
  /** The backend's order when the save was sent: an event or load that changed it is as new as the save's answer. */
  sentKey: string;
}

/**
 * Every project shown, with its cards in progress, its number of ideas and its chats, for Home's In progress column
 * (docs/specs/2026-11-29-cards-in-progress-beside-for-you.md, docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md),
 * machine by machine. It loads each backend's board when the page mounts and again when its stream reopens, and keeps
 * it current from the card, project and project chat events as the Board page does.
 */
export function useCardsInProgress(): CardsInProgress {
  const slices = useEveryBackend<BoardResponse>((api) => api.board(), NO_EVENTS, { apply: applyBoardEvent });
  const latest = useRef(slices);
  latest.current = slices;
  // Each backend's shown order while a save runs or waits, keyed by its base; absent while it shows its confirmed one.
  const [overrides, setOverrides] = useState<Record<string, string[]>>({});
  const overridesRef = useRef(overrides);
  // The order a save's answer gave, good for as long as the backend's own list still has the order it was sent over.
  const [confirmed, setConfirmed] = useState<Record<string, { over: string; ids: string[] }>>({});
  const confirmedRef = useRef(confirmed);
  confirmedRef.current = confirmed;
  const [saveError, setSaveError] = useState<string | null>(null);
  const { isShown } = useProjectFilter();
  const saves = useRef(new Map<string, Save>());

  const setOverride = useCallback((base: string, next: string[] | null) => {
    const copy = { ...overridesRef.current };
    if (next) copy[base] = next;
    else delete copy[base];
    overridesRef.current = copy;
    setOverrides(copy);
  }, []);

  const projectsOf = (backend: Backend) => latest.current.find((s) => s.backend.base === backend.base)?.data?.projects;

  const send = useCallback(
    (backend: Backend, visibleIds: string[]) => {
      const base = backend.base;
      const state = saves.current.get(base)!;
      state.saving = true;
      state.sentKey = orderKey(projectsOf(backend));
      let failure: string | null = null;
      apiFor(backend)
        .reorderProjects(visibleIds)
        .then(
          (answer) => {
            // An event or a load that changed the order meanwhile is as new as this answer, or newer.
            if (orderKey(projectsOf(backend)) !== state.sentKey) return;
            const over = state.sentKey;
            const ids = answer.projects.map((project) => project.id);
            setConfirmed((prev) => ({ ...prev, [base]: { over, ids } }));
          },
          (err: unknown) => {
            failure = (err instanceof Error ? err.message : "Unknown error").replace(/\.\s*$/, "");
          },
        )
        .finally(() => {
          state.saving = false;
          if (failure === null) setSaveError(null);
          const next = state.waiting;
          if (next) {
            // The latest drop names every shown project of the backend, so it covers this save, failed or not.
            state.waiting = null;
            send(backend, next);
            return;
          }
          setOverride(base, null);
          if (failure !== null) setSaveError(failure);
        });
    },
    [setOverride],
  );

  // What each backend's column shows, before the Projects filter.
  const orderOf = useCallback(
    (backend: Backend, projects: ProjectSummary[], confirmedNow: typeof confirmed, overridesNow: typeof overrides) => {
      const made = confirmedNow[backend.base];
      const confirmedIds = made && made.over === orderKey(projects) ? made.ids : null;
      return shownOrder(projects, overridesNow[backend.base] ?? confirmedIds);
    },
    [],
  );

  const reorder = useCallback(
    (visibleIds: string[]) => {
      for (const slice of latest.current) {
        const projects = slice.data?.projects;
        if (!projects) continue;
        const mine = new Set(projects.map((project) => project.id));
        const ids = visibleIds.filter((id) => mine.has(id));
        if (ids.length === 0) continue;
        // The refs and the state agree between renders; the state of this render is what a drop in it saw.
        const shown = orderOf(slice.backend, projects, confirmedRef.current, overridesRef.current);
        const next = fillSlots(shown, ids);
        if (sameOrder(next, shown)) continue;
        setOverride(slice.backend.base, next);
        let state = saves.current.get(slice.backend.base);
        if (!state) {
          state = { saving: false, waiting: null, sentKey: "" };
          saves.current.set(slice.backend.base, state);
        }
        if (state.saving) state.waiting = ids;
        else send(slice.backend, ids);
      }
    },
    [send, setOverride, orderOf],
  );
  const machines = useMemo(
    () =>
      slices.map((slice): MachineProgress => {
        const board = slice.data;
        const groups = board
          ? orderOf(slice.backend, board.projects, confirmed, overrides)
              .map((id) => board.projects.find((project) => project.id === id)!)
              .filter((project) => isShown(project.id))
              .map((project) => ({
                project,
                backend: slice.backend,
                cards: byLane(board.cards.filter((card) => card.projectId === project.id && inProgress(card))),
                ideas: board.cards.filter((card) => card.projectId === project.id && card.lane === "ideas").length,
                chats: board.chats.filter((chat) => chat.projectId === project.id),
              }))
          : [];
        const loading = board === null && !slice.settled;
        return { backend: slice.backend, groups, answered: board !== null, loading, reach: slice.reach };
      }),
    [slices, orderOf, confirmed, overrides, isShown],
  );
  const groups = useMemo(() => machines.flatMap((machine) => machine.groups), [machines]);
  const count = useMemo(() => groups.reduce((sum, group) => sum + group.cards.length, 0), [groups]);

  const own = sliceOf(slices, ownBackend());
  return {
    groups,
    machines,
    count,
    loaded: own?.settled ?? false,
    error:
      slices.length > 0 &&
      slices.every((slice) => slice.error !== null && (slices.length === 1 || slice.reach === "ok")),
    reorder,
    saveError,
  };
}
