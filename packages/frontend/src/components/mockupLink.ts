// Open the mockup ↗: one label and one href for the card page's Mockup panel and the Mockup entry on For you, so the
// two links can't drift apart (docs/specs/2026-11-30-mockup-entry-on-for-you-links-to-the-moc.md).
import type { MockupInfo } from "@hive/shared";
import type { Api } from "../api/client";

export const OPEN_MOCKUP = "Open the mockup ↗";

/** Where Open the mockup goes: a link as it is, pages through the hive's mockup route; null before any set_mockup. */
export function openMockupHref(
  api: Pick<Api, "mockupPageHref">,
  cardId: string,   mockup: Pick<MockupInfo, "folder" | "current"> | null,
): string | null {
  const current = mockup?.current ?? null;
  if (!mockup || !current) return null;
  return current.kind === "link" ? current.url : api.mockupPageHref(cardId, mockup, current.page);
}
