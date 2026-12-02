// The order of projects (docs/specs/2026-12-02-project-sorting-order.md, The route). One rule for both sides: the
// server fits a move into the stored order with it, and Home fits a drop into the order it shows.

/**
 * Fits `shown`, the projects a page shows in their new order, into the places those projects hold in `order`. Ids in
 * `shown` that aren't in `order` are dropped, and so are repeats. Then each place in `order` that holds a named id takes
 * the next named id, and every other id stays at its index, so a project the page didn't show keeps its place.
 */
export function fillSlots(order: string[], shown: string[]): string[] {
  const known = new Set(order);
  const seen = new Set<string>();
  const named: string[] = [];
  for (const id of shown) {
    if (!known.has(id) || seen.has(id)) continue;
    seen.add(id);
    named.push(id);
  }
  let next = 0;
  return order.map((id) => (seen.has(id) ? (named[next++] ?? id) : id));
}
