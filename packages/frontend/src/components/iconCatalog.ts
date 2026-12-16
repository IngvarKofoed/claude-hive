import type { ProjectIconCatalog } from "@hive/shared";
import { api } from "../api/client";

let pending: Promise<ProjectIconCatalog> | null = null;

/**
 * The picker's catalog (docs/specs/2026-12-15-icons-for-projects.md, The picker): one fetch for the page's life,
 * shared through one module-level promise. A failure clears it, so Try again fetches anew.
 */
export function loadIconCatalog(): Promise<ProjectIconCatalog> {
  if (!pending) {
    const attempt = api.projectIcons();
    pending = attempt;
    attempt.catch(() => {
      if (pending === attempt) pending = null;
    });
  }
  return pending;
}

/** For tests: forget the kept promise. */
export function resetIconCatalog() {
  pending = null;
}
