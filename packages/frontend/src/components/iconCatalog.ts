import type { ProjectIconCatalog } from "@hive/shared";
import type { Api } from "../api/client";

/** One kept promise per backend: each hive has its own Lucide catalog, though in practice they match. */
const pending = new Map<string, Promise<ProjectIconCatalog>>();

/**
 * The picker's catalog (docs/specs/2026-12-15-icons-for-projects.md, The picker): one fetch per backend for the page's life,
 * shared through one module-level promise each. A failure clears it, so Try again fetches anew.
 */
export function loadIconCatalog(api: Pick<Api, "base" | "projectIcons">): Promise<ProjectIconCatalog> {
  const kept = pending.get(api.base);
  if (kept) return kept;
  const attempt = api.projectIcons();
  pending.set(api.base, attempt);
  attempt.catch(() => {
    if (pending.get(api.base) === attempt) pending.delete(api.base);
  });
  return attempt;
}

/** For tests: forget the kept promise. */
export function resetIconCatalog() {
  pending.clear();
}
