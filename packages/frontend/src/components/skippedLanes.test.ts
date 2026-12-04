import { describe, expect, it } from "vitest";
import type { CardDetail } from "@hive/shared";
import { skippedLanes } from "./skippedLanes";

const mockup: CardDetail["mockup"] = { folder: "docs/mockups/x", current: null, kept: false, files: [] };

describe("skippedLanes", () => {
  it("is Mockup for a card past it with no mockup", () => {
    for (const lane of ["spec", "plan", "build", "check", "tryit", "ship", "done"] as const) {
      expect(skippedLanes({ lane, mockup: null, skippedTryIt: null })).toEqual(["mockup"]);
    }
  });

  it("is empty for a card that entered Mockup", () => {
    expect(skippedLanes({ lane: "spec", mockup, skippedTryIt: null })).toEqual([]);
  });

  it("is empty before and in Mockup, where the lane isn't past", () => {
    for (const lane of ["ideas", "refine", "mockup"] as const) {
      expect(skippedLanes({ lane, mockup: null, skippedTryIt: null })).toEqual([]);
    }
  });

  it("adds Try it for a card in Ship or Done with skippedTryIt, after Mockup", () => {
    const skippedTryIt = { reason: "Nothing to see.", movedOn: null };
    for (const lane of ["ship", "done"] as const) {
      expect(skippedLanes({ lane, mockup, skippedTryIt })).toEqual(["tryit"]);
      expect(skippedLanes({ lane, mockup: null, skippedTryIt })).toEqual(["mockup", "tryit"]);
    }
  });

  it("leaves Try it alone before Ship, or without the field", () => {
    const skippedTryIt = { reason: "Nothing to see.", movedOn: null };
    for (const lane of ["check", "tryit"] as const) {
      expect(skippedLanes({ lane, mockup, skippedTryIt })).toEqual([]);
    }
    expect(skippedLanes({ lane: "ship", mockup, skippedTryIt: null })).toEqual([]);
  });
});
