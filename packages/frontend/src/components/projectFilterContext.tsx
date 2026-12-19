import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BoardResponse, HiveEvent, ProjectSummary } from "@hive/shared";
import type { Backend } from "../api/backend";
import type { Reach } from "./backendReach";
import { useEveryBackend } from "./everyBackend";
import { bucketOf, tallyCounts, type ProjectCounts } from "./projectCounts";
import { applyProjectEvent } from "./projectList";

/**
 * Where this browser remembers the Projects filter (docs/specs/2026-11-28-project-filter-in-the-header.md): a JSON
 * array of the ids you've *hidden*, so a project added later is shown because nobody hid it.
 */
export const PROJECT_FILTER_KEY = "hive.projectFilter";

/** One backend's part of the project list (docs/specs/2026-12-19-several-backends-in-one-page.md, Machine groups). */
export interface ProjectGroup {
  backend: Backend;
  /** The backend's projects, in its own order; empty until it first answers. */
  projects: ProjectSummary[];
  /** The backend has answered since load. Until then its group is its heading and one line. */
  answered: boolean;
  /** Its first load is still under way, and it hasn't read as unreachable: the heading alone, no line yet. */
  loading: boolean;
  reach: Reach;
}

export interface ProjectFilterValue {
  /** Every project, in board order: the page's own backend's, then each other's in list order. */
  projects: ProjectSummary[];
  /** Every backend's projects, in that order; one group per backend, answered or not. */
  groups: ProjectGroup[];
  /** The backend that owns a project, or undefined for an id no backend lists. */
  backendOf: (projectId: string) => Backend | undefined;
  /** The list has loaded at least once, so an empty `projects` means there are none. */
  loaded: boolean;
  isShown: (projectId: string) => boolean;
  /** At least one existing project is hidden. */
  filtered: boolean;
  /** "All projects" · a project's name · "3 projects" · "Projects" once the list has loaded with none */
  label: string;
  showAll: () => void;
  toggle: (projectId: string) => void;
}

const ALL_PROJECTS = "All projects";
const NO_PROJECTS = "Projects";

const EVERYTHING: ProjectFilterValue = {
  projects: [],
  groups: [],
  backendOf: () => undefined,
  loaded: false,
  isShown: () => true,
  filtered: false,
  label: ALL_PROJECTS,
  showAll: () => {},
  toggle: () => {},
};

const ProjectFilterContext = createContext<ProjectFilterValue>(EVERYTHING);

const NONE: ProjectSummary[] = [];
const NO_COUNTS: ReadonlyMap<string, ProjectCounts> = new Map();
// Its own context, so the many readers of useProjectFilter() don't render again on every card event
// (docs/specs/2026-12-01-ideas-and-in-progress-counts-in-the-proj.md).
const ProjectCountsContext = createContext<ReadonlyMap<string, ProjectCounts>>(NO_COUNTS);

/** Each project's ideas and cards in progress, hidden projects included. Empty outside a provider. */
export function useProjectCounts(): ReadonlyMap<string, ProjectCounts> {
  return useContext(ProjectCountsContext);
}

/** Which projects the page shows. Outside a provider it shows everything and does nothing. */
export function useProjectFilter(): ProjectFilterValue {
  return useContext(ProjectFilterContext);
}

// Storage can be missing, refuse or hold something else: then nothing is filtered, and the filter still works for the
// visit.
function readHidden(): Set<string> {
  try {
    const raw = localStorage.getItem(PROJECT_FILTER_KEY);
    if (raw === null) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((id) => typeof id === "string")) return new Set(parsed);
  } catch {
    // No filter.
  }
  return new Set();
}

function storeHidden(ids: string[]) {
  try {
    localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(ids));
  } catch {
    // Remembered for this visit only.
  }
}

/** What a project's events do to one backend's board: the lists the filter and its counts read. */
function applyBoardEvent(board: BoardResponse, event: HiveEvent): BoardResponse {
  if (event.type === "project.updated" || event.type === "projects.reordered") {
    const projects = applyProjectEvent(board.projects, event);
    return projects === board.projects ? board : { ...board, projects };
  }
  if (event.type === "project.deleted") {
    const projects = applyProjectEvent(board.projects, event);
    const cards = board.cards.filter((c) => c.projectId !== event.projectId);
    return projects === board.projects && cards.length === board.cards.length ? board : { ...board, projects, cards };
  }
  if (event.type === "card.updated") {
    const old = board.cards.find((c) => c.id === event.card.id);
    // Only a card's project and bucket count here, so an update that changes neither leaves the board as it is.
    if (old && old.projectId === event.card.projectId && bucketOf(old) === bucketOf(event.card)) return board;
    const cards = old ? board.cards.map((c) => (c.id === old.id ? event.card : c)) : [...board.cards, event.card];
    return { ...board, cards };
  }
  if (event.type === "card.deleted") {
    if (!board.cards.some((c) => c.id === event.cardId)) return board;
    return { ...board, cards: board.cards.filter((c) => c.id !== event.cardId) };
  }
  return board;
}

/** `next` while it differs from the last value in content, else that last value, so readers don't render for nothing. */
function useStable<T>(next: T, same: (a: T, b: T) => boolean): T {
  const last = useRef(next);
  if (last.current !== next && !same(last.current, next)) last.current = next;
  return last.current;
}

const sameList = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

const NO_EVENTS = () => false;

export function ProjectFilterProvider({ children }: { children: ReactNode }) {
  // Every backend's board, kept current from its own events; a backend's last answer stays while it's unreachable.
  const slices = useEveryBackend<BoardResponse>((api) => api.board(), NO_EVENTS, { apply: applyBoardEvent });
  const [hidden, setHidden] = useState<Set<string>>(readHidden);

  const answeredAny = slices.some((s) => s.data !== null);
  const unanswered = slices.some((s) => s.data === null);
  // Settled for every backend, so a slow machine doesn't hold the filter back for ever: it counts once answered.
  const loaded = answeredAny && slices.every((s) => s.loaded || s.data !== null);

  const groups = useStable(
    slices.map((s): ProjectGroup => ({
      backend: s.backend,
      projects: s.data?.projects ?? NONE,
      answered: s.data !== null,
      loading: s.data === null && !s.loaded && s.reach !== "unreachable",
      reach: s.reach,
    })),
    (a, b) =>
      a.length === b.length &&
      a.every(
        (g, i) =>
          g.backend === b[i]!.backend && g.projects === b[i]!.projects && g.answered === b[i]!.answered && g.loading === b[i]!.loading && g.reach === b[i]!.reach,
      ),
  );
  const projects = useStable(
    useMemo(() => groups.flatMap((g) => g.projects), [groups]),
    sameList,
  );
  const owner = useMemo(() => {
    const map = new Map<string, Backend>();
    for (const g of groups) for (const p of g.projects) map.set(p.id, g.backend);
    return map;
  }, [groups]);
  const backendOf = useCallback((projectId: string) => owner.get(projectId), [owner]);

  const records = useMemo(
    () => slices.flatMap((s) => (s.data ? s.data.cards.map((c) => ({ projectId: c.projectId, bucket: bucketOf(c) })) : [])),
    [slices],
  );
  const counts = useStable(
    useMemo(() => tallyCounts(records), [records]),
    (a, b) =>
      a.size === b.size && [...a].every(([id, c]) => b.get(id)?.ideas === c.ideas && b.get(id)?.inProgress === c.inProgress),
  );

  // The hidden ids that count. Before the list has loaded that's the stored set as it is, so the board doesn't flash
  // unfiltered. After, only existing projects count, and a set that would hide every project hides none.
  const effective = useMemo(() => {
    if (!loaded) return hidden;
    const existing = new Set(projects.filter((p) => hidden.has(p.id)).map((p) => p.id));
    return existing.size === projects.length ? new Set<string>() : existing;
  }, [loaded, hidden, projects]);

  // Once the list has loaded, a hidden set that leaves no existing project shown is All projects, and is cleared for
  // good, in state and storage. Left in place, it would come back into force when a project is added, and show only
  // that one. It's reached when the last shown project is removed, here or while the page was closed. A backend that
  // hasn't answered may still hold projects, so nothing is cleared while one is out.
  useEffect(() => {
    if (!loaded || unanswered || hidden.size === 0) return;
    if (projects.every((p) => hidden.has(p.id))) {
      setHidden(new Set());
      storeHidden([]);
    }
  }, [loaded, unanswered, hidden, projects]);

  const isShown = useCallback((projectId: string) => !effective.has(projectId), [effective]);
  const filtered = loaded && effective.size > 0;

  const label = useMemo(() => {
    if (loaded && projects.length === 0) return NO_PROJECTS;
    if (!filtered) return ALL_PROJECTS;
    const shown = projects.filter((p) => !effective.has(p.id));
    return shown.length === 1 ? shown[0]!.name : `${shown.length} projects`;
  }, [loaded, filtered, projects, effective]);

  // Besides the clearing above, only the actions write, and each write keeps only the ids of projects that exist, and
  // of any project an unanswered backend may still hold.
  const commit = useCallback(
    (next: Set<string>) => {
      setHidden(next);
      const known = new Set(projects.map((p) => p.id));
      storeHidden([...next].filter((id) => known.has(id) || unanswered));
    },
    [projects, unanswered],
  );

  const showAll = useCallback(() => {
    if (loaded) commit(new Set());
  }, [loaded, commit]);

  // Ticking picks what to include: from All projects, a tick shows only that project; unticking the last shown
  // project, or showing the last hidden one, is All projects again.
  const toggle = useCallback(
    (projectId: string) => {
      if (!loaded || !projects.some((p) => p.id === projectId)) return;
      let next: Set<string>;
      if (effective.size === 0) {
        next = new Set(projects.filter((p) => p.id !== projectId).map((p) => p.id));
      } else if (effective.has(projectId)) {
        next = new Set(effective);
        next.delete(projectId);
      } else {
        next = new Set(effective);
        next.add(projectId);
        if (projects.every((p) => next.has(p.id))) next = new Set();
      }
      commit(next);
    },
    [loaded, projects, effective, commit],
  );

  const value = useMemo(
    () => ({ projects, groups, backendOf, loaded, isShown, filtered, label, showAll, toggle }),
    [projects, groups, backendOf, loaded, isShown, filtered, label, showAll, toggle],
  );
  return (
    <ProjectCountsContext.Provider value={counts}>
      <ProjectFilterContext.Provider value={value}>{children}</ProjectFilterContext.Provider>
    </ProjectCountsContext.Provider>
  );
}
