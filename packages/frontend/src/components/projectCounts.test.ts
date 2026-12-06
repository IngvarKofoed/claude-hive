import { describe, expect, it } from "vitest";
import { LANES, type CardSummary } from "@hive/shared";
import { bucketOf, countsOf, countsWords, tallyCounts } from "./projectCounts";

const card = (lane: CardSummary["lane"], state: CardSummary["state"] = "working"): CardSummary => ({
  id: "c",
  projectId: "p",
  title: "c",
  lane,
  state,
  moveError: null,
  queuePlace: null,
  waiting: null,
  turnStatus: null,
  parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
});

describe("countsWords", () => {
  it("makes only idea singular", () => {
    expect(countsWords({ ideas: 2, inProgress: 3 })).toBe("2 ideas, 3 in progress");
    expect(countsWords({ ideas: 1, inProgress: 0 })).toBe("1 idea, 0 in progress");
    expect(countsWords({ ideas: 0, inProgress: 0 })).toBe("0 ideas, 0 in progress");
    expect(countsWords({ ideas: 0, inProgress: 1 })).toBe("0 ideas, 1 in progress");
  });
});

describe("bucketOf", () => {
  it("counts Ideas as ideas, Refine through Ship as in progress in any state, and Done in neither", () => {
    expect(bucketOf(card("ideas"))).toBe("ideas");
    expect(bucketOf(card("done"))).toBeNull();
    const middle = LANES.map((l) => l.id).filter((id) => id !== "ideas" && id !== "done");
    expect(middle.length).toBeGreaterThan(0);
    for (const lane of middle) {
      for (const state of ["working", "needs-you"] as const) expect(bucketOf(card(lane, state))).toBe("progress");
    }
  });
});

describe("tallyCounts and countsOf", () => {
  it("sums per project, leaves null out, and reads 0 · 0 for a project with no entry", () => {
    const map = tallyCounts([
      { projectId: "a", bucket: "ideas" },
      { projectId: "a", bucket: "ideas" },
      { projectId: "a", bucket: "progress" },
      { projectId: "a", bucket: null },
      { projectId: "b", bucket: "progress" },
      { projectId: "c", bucket: null },
    ]);
    expect(countsOf(map, "a")).toEqual({ ideas: 2, inProgress: 1 });
    expect(countsOf(map, "b")).toEqual({ ideas: 0, inProgress: 1 });
    expect(countsOf(map, "c")).toEqual({ ideas: 0, inProgress: 0 });
    expect(countsOf(map, "zzz")).toEqual({ ideas: 0, inProgress: 0 });
  });
});
