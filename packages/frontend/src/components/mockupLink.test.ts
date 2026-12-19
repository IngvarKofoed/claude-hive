// Open the mockup ↗'s href, shared by the card page's Mockup panel and the Mockup entry on For you
// (docs/specs/2026-11-30-mockup-entry-on-for-you-links-to-the-moc.md).
import { describe, expect, it } from "vitest";
import { api } from "../api/client";
import { OPEN_MOCKUP, openMockupHref } from "./mockupLink";

describe("openMockupHref", () => {
  it("is null for no mockup, and for one the designer hasn't named yet", () => {
    expect(openMockupHref(api, "c1", null)).toBeNull();
    expect(openMockupHref(api, "c1", { folder: "docs/mockups/x", current: null })).toBeNull();
  });

  it("opens a page through the hive's mockup route, with the folder cut off", () => {
    expect(openMockupHref(api, "c1", { folder: "docs/mockups/x", current: { kind: "pages", page: "docs/mockups/x/index.html" } }))
      .toBe("/api/cards/c1/mockup/index.html");
  });

  it("encodes each segment of a page's path but keeps the slashes", () => {
    const current = { kind: "pages" as const, page: "docs/mockups/x/a b/c#d.html" };
    expect(openMockupHref(api, "c1", { folder: "docs/mockups/x", current })).toBe("/api/cards/c1/mockup/a%20b/c%23d.html");
  });

  it("opens a link as it is", () => {
    const current = { kind: "link" as const, url: "https://claude.ai/design/abc" };
    expect(openMockupHref(api, "c1", { folder: "docs/mockups/x", current })).toBe("https://claude.ai/design/abc");
  });

  it("says Open the mockup ↗", () => {
    expect(OPEN_MOCKUP).toBe("Open the mockup ↗");
  });
});
