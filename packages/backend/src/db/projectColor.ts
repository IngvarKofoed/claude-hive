import { PROJECT_COLORS, type ProjectColor } from "@hive/shared";

/** A palette key, as the projects table stores it. */
export function isProjectColor(value: unknown): value is ProjectColor {
  return typeof value === "string" && PROJECT_COLORS.some((c) => c.id === value);
}

/**
 * The color a new project gets (docs/specs/2026-11-28-project-colors-on-a-new-projects-page.md, Picked automatically):
 * the first palette color nobody uses, and once all 8 are taken, the least-used one, earliest in palette order on a tie.
 * `taken` holds every color already in use, once per project that uses it.
 */
export function nextProjectColor(taken: readonly ProjectColor[]): ProjectColor {
  const uses = new Map<ProjectColor, number>(PROJECT_COLORS.map((c) => [c.id, 0]));
  for (const color of taken) if (uses.has(color)) uses.set(color, uses.get(color)! + 1);
  let best: ProjectColor = PROJECT_COLORS[0].id;
  for (const { id } of PROJECT_COLORS) if (uses.get(id)! < uses.get(best)!) best = id;
  return best;
}
