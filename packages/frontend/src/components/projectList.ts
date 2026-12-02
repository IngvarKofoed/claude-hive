import type { HiveEvent, ProjectSummary } from "@hive/shared";

/**
 * One project list kept current from the event stream (docs/specs/2026-12-02-project-sorting-order.md, The page's
 * lists). Any other event gives back the same array. `project.updated` replaces the project in place, or appends a new
 * one, which the server put last. `project.deleted` takes it out. `projects.reordered` sorts the list by the event's
 * ids, and a project missing from them keeps its relative place at the end.
 */
export function applyProjectEvent(list: ProjectSummary[], event: HiveEvent): ProjectSummary[] {
  if (event.type === "project.updated") {
    const index = list.findIndex((project) => project.id === event.project.id);
    if (index === -1) return [...list, event.project];
    const next = list.slice();
    next[index] = event.project;
    return next;
  }
  if (event.type === "project.deleted") {
    if (!list.some((project) => project.id === event.projectId)) return list;
    return list.filter((project) => project.id !== event.projectId);
  }
  if (event.type === "projects.reordered") {
    const rank = new Map(event.projectIds.map((id, index) => [id, index]));
    const placed = list.filter((project) => rank.has(project.id));
    placed.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    const rest = list.filter((project) => !rank.has(project.id));
    const next = [...placed, ...rest];
    return next.every((project, index) => project === list[index]) ? list : next;
  }
  return list;
}
