import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ProjectSummary } from "@hive/shared";
import { api } from "../api/client";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { bucketOf, tallyCounts, type CountRecord, type ProjectCounts } from "./projectCounts";

/**
 * Where this browser remembers the Projects filter (docs/specs/2026-11-28-project-filter-in-the-header.md): a JSON
 * array of the ids you've *hidden*, so a project added later is shown because nobody hid it.
 */
export const PROJECT_FILTER_KEY = "hive.projectFilter";

export interface ProjectFilterValue {
  /** Every project, in board order. */
  projects: ProjectSummary[];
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
  loaded: false,
  isShown: () => true,
  filtered: false,
  label: ALL_PROJECTS,
  showAll: () => {},
  toggle: () => {},
};

const ProjectFilterContext = createContext<ProjectFilterValue>(EVERYTHING);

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

function upsert(list: ProjectSummary[], project: ProjectSummary): ProjectSummary[] {
  const index = list.findIndex((p) => p.id === project.id);
  if (index === -1) return [...list, project];
  const next = list.slice();
  next[index] = project;
  return next;
}

export function ProjectFilterProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [records, setRecords] = useState<ReadonlyMap<string, CountRecord>>(() => new Map());
  const [hidden, setHidden] = useState<Set<string>>(readHidden);
  const counter = useRef(0);

  const load = useCallback(async () => {
    const mine = ++counter.current;
    try {
      const board = await api.board();
      if (mine !== counter.current) return;
      setProjects(board.projects);
      setRecords(new Map(board.cards.map((c) => [c.id, { projectId: c.projectId, bucket: bucketOf(c) }])));
      setLoaded(true);
    } catch {
      // Until a load succeeds the stored ids alone decide, and nothing is written.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useStreamOpen(() => void load());
  // A removed project leaves the list. If it was the only one shown, the rest are all hidden: the effect below turns
  // that into All projects.
  useHiveEvents((event) => {
    if (event.type === "project.updated") setProjects((prev) => upsert(prev, event.project));
    else if (event.type === "project.deleted") {
      setProjects((prev) => prev.filter((p) => p.id !== event.projectId));
      setRecords((prev) => {
        if (![...prev.values()].some((r) => r.projectId === event.projectId)) return prev;
        return new Map([...prev].filter(([, r]) => r.projectId !== event.projectId));
      });
    } else if (event.type === "card.updated") {
      const record = { projectId: event.card.projectId, bucket: bucketOf(event.card) };
      setRecords((prev) => {
        const old = prev.get(event.card.id);
        if (old && old.projectId === record.projectId && old.bucket === record.bucket) return prev;
        return new Map(prev).set(event.card.id, record);
      });
    } else if (event.type === "card.deleted") {
      setRecords((prev) => {
        if (!prev.has(event.cardId)) return prev;
        const next = new Map(prev);
        next.delete(event.cardId);
        return next;
      });
    }
  });
  const counts = useMemo(() => tallyCounts(records.values()), [records]);

  // The hidden ids that count. Before the list has loaded that's the stored set as it is, so the board doesn't flash
  // unfiltered. After, only existing projects count, and a set that would hide every project hides none.
  const effective = useMemo(() => {
    if (!loaded) return hidden;
    const existing = new Set(projects.filter((p) => hidden.has(p.id)).map((p) => p.id));
    return existing.size === projects.length ? new Set<string>() : existing;
  }, [loaded, hidden, projects]);

  // Once the list has loaded, a hidden set that leaves no existing project shown is All projects, and is cleared for
  // good, in state and storage. Left in place, it would come back into force when a project is added, and show only
  // that one. It's reached when the last shown project is removed, here or while the page was closed.
  useEffect(() => {
    if (!loaded || hidden.size === 0) return;
    if (projects.every((p) => hidden.has(p.id))) {
      setHidden(new Set());
      storeHidden([]);
    }
  }, [loaded, hidden, projects]);

  const isShown = useCallback((projectId: string) => !effective.has(projectId), [effective]);
  const filtered = loaded && effective.size > 0;

  const label = useMemo(() => {
    if (loaded && projects.length === 0) return NO_PROJECTS;
    if (!filtered) return ALL_PROJECTS;
    const shown = projects.filter((p) => !effective.has(p.id));
    return shown.length === 1 ? shown[0]!.name : `${shown.length} projects`;
  }, [loaded, filtered, projects, effective]);

  // Besides the clearing above, only the actions write, and each write keeps only the ids of projects that exist.
  const commit = useCallback(
    (next: Set<string>) => {
      setHidden(next);
      storeHidden(projects.filter((p) => next.has(p.id)).map((p) => p.id));
    },
    [projects],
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
    () => ({ projects, loaded, isShown, filtered, label, showAll, toggle }),
    [projects, loaded, isShown, filtered, label, showAll, toggle],
  );
  return (
    <ProjectCountsContext.Provider value={counts}>
      <ProjectFilterContext.Provider value={value}>{children}</ProjectFilterContext.Provider>
    </ProjectCountsContext.Provider>
  );
}
