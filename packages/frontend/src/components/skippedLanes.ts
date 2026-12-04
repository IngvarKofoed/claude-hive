import { LANES, type CardDetail, type Lane } from "@hive/shared";

/**
 * The lanes a card passed without entering, in lane order. Mockup: a card past it with no `mockup` went from Refine
 * straight to Spec (docs/specs/2026-11-28-mockup-lane-and-designer-role.md). Try it: a card in Ship or Done with
 * `skippedTryIt` set went from Check straight to Ship (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md).
 */
export function skippedLanes(detail: Pick<CardDetail, "lane" | "mockup" | "skippedTryIt">): Lane[] {
  const index = (lane: Lane) => LANES.findIndex((l) => l.id === lane);
  const skipped: Lane[] = [];
  if (index(detail.lane) > index("mockup") && detail.mockup === null) skipped.push("mockup");
  if (index(detail.lane) > index("tryit") && detail.skippedTryIt !== null) skipped.push("tryit");
  return skipped;
}
