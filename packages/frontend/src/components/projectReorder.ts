// Home's project move, the parts with no DOM (docs/specs/2026-12-02-project-sorting-order.md, Home: moving a
// project): where a project goes, how a move follows live events, and what a screen reader hears.

/** `ids` with `id` taken out and put back at `index` of the result. An id that isn't there gives back `ids`. */
export function moveTo(ids: string[], id: string, index: number): string[] {
  const from = ids.indexOf(id);
  if (from === -1) return ids;
  const rest = ids.filter((other) => other !== id);
  const at = Math.max(0, Math.min(index, rest.length));
  if (at === from) return ids;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * `preview` with the members of one machine's group put in `groupOrder`, in the slots the group already held: a project
 * only moves among its own machine's projects, whatever else the column shows.
 */
export function placeGroup(preview: string[], inGroup: (id: string) => boolean, groupOrder: string[]): string[] {
  let next = 0;
  return preview.map((id) => (inGroup(id) ? groupOrder[next++]! : id));
}

/**
 * Where a lifted project goes among the other headings, in their order: before the first one whose middle is below the
 * lifted copy's middle, or last when none is.
 */
export function dropIndex(liftedMid: number, others: { id: string; mid: number }[]): number {
  const index = others.findIndex((other) => other.mid > liftedMid);
  return index === -1 ? others.length : index;
}

/**
 * A move's preview after the shown projects changed: its own order kept, projects added or shown again at the end,
 * removed or hidden ones taken out. `movedGone` says the moved project itself left, which ends the move as Esc would.
 * An unchanged preview comes back as the same array.
 */
export function followLive(
  preview: string[],
  visibleIds: string[],
  moved: string,
): { order: string[]; movedGone: boolean } {
  const visible = new Set(visibleIds);
  const kept = preview.filter((id) => visible.has(id));
  const inPreview = new Set(kept);
  const added = visibleIds.filter((id) => !inPreview.has(id));
  const order = kept.length === preview.length && added.length === 0 ? preview : [...kept, ...added];
  return { order, movedGone: !visible.has(moved) };
}

/** Every grip's `aria-describedby` line. */
export const REORDER_HELP =
  "Press Space to pick the project up, the up and down arrows to move it, Space to drop it, and Escape to put it back.";

/** What the live region says; `position` counts from 1, among the projects the column shows. */
export const spoken = {
  pickedUp: (name: string, position: number, of: number) => `Picked up ${name}, position ${position} of ${of}.`,
  moved: (name: string, position: number, of: number) => `${name}, position ${position} of ${of}.`,
  dropped: (name: string, position: number, of: number) => `Dropped ${name} at position ${position} of ${of}.`,
  back: (name: string, position: number, of: number) => `${name} is back at position ${position} of ${of}.`,
};
