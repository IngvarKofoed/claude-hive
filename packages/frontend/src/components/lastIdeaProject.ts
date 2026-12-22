/**
 * The last idea project (docs/specs/2026-12-22-new-idea-opens-on-the-last-project-used.md): the project, with its
 * backend's base, of the last idea New idea added in this browser, kept like the theme and the last chat. No hook: the
 * form reads it once each time it opens, and writes it on a successful add. A value storage refused is kept in this
 * module for the rest of the visit, so the next open still finds it.
 */

export const LAST_IDEA_PROJECT_KEY = "hive.lastIdeaProject";

/** Where the last idea went: `backend` is the `Backend.base` whose list holds `projectId`. */
export interface LastIdeaProject {
  backend: string;
  projectId: string;
}

/** The value a refused write left behind for this visit, or null. A write storage takes clears it. */
let refused: LastIdeaProject | null = null;

// A missing key, a parse error, a storage that throws, or JSON that isn't an object with the two strings all read as
// nothing remembered, unless a value storage refused holds for the visit.
export function readLastIdeaProject(): LastIdeaProject | null {
  if (refused !== null) return refused;
  try {
    const raw = localStorage.getItem(LAST_IDEA_PROJECT_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const { backend, projectId } = parsed as Record<string, unknown>;
    if (typeof backend !== "string" || typeof projectId !== "string") return null;
    return { backend, projectId };
  } catch {
    return null;
  }
}

export function rememberIdeaProject(backend: string, projectId: string) {
  const current = readLastIdeaProject();
  if (current?.backend === backend && current.projectId === projectId) return;
  const next = { backend, projectId };
  try {
    localStorage.setItem(LAST_IDEA_PROJECT_KEY, JSON.stringify(next));
    refused = null;
  } catch {
    // Remembered for this visit only.
    refused = next;
  }
}
