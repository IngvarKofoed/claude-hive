import { describe, expect, it } from "vitest";
import { emptyCost, sumCells, type StatsCell, type StatsView } from "@hive/shared";
import { mergeStats } from "./statsMerge";

const cell = (projectId: string, week: string): StatsCell => ({
  ...sumCells([]),
  projectId,
  week,
});
const view = (weeks: string[], cells: StatsCell[], starts: Partial<StatsView["starts"]> = {}): StatsView => ({
  weeks,
  cells,
  starts: { tokens: null, tester: null, smallBugs: null, seeder: null, ...starts },
});

describe("mergeStats", () => {
  it("is null for none and the view itself for one", () => {
    expect(mergeStats([])).toBeNull();
    const only = view(["2026-12-14"], []);
    expect(mergeStats([only])).toBe(only);
  });

  it("concatenates the cells", () => {
    const a = cell("a", "2026-12-14");
    const b = cell("b", "2026-12-14");
    expect(mergeStats([view(["2026-12-14"], [a]), view(["2026-12-14"], [b])])?.cells).toEqual([a, b]);
  });

  it("takes the union of the weeks, newest first, with the gaps filled", () => {
    const merged = mergeStats([view(["2026-12-14", "2026-12-07"], []), view(["2026-11-30", "2026-11-23", "2026-11-16"], [])]);
    expect(merged?.weeks).toEqual(["2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23", "2026-11-16"]);
    const gap = mergeStats([view(["2026-12-14"], []), view(["2026-11-30"], [])]);
    expect(gap?.weeks).toEqual(["2026-12-14", "2026-12-07", "2026-11-30"]);
  });

  it("keeps the earliest start of each kind", () => {
    const merged = mergeStats([
      view([], [], { tokens: "2026-12-01", tester: "2026-12-05" }),
      view([], [], { tokens: "2026-11-20", seeder: "2026-12-09" }),
    ]);
    expect(merged?.starts).toEqual({ tokens: "2026-11-20", tester: "2026-12-05", smallBugs: null, seeder: "2026-12-09" });
  });

  it("has no weeks when none has any", () => {
    expect(mergeStats([view([], []), view([], [])])?.weeks).toEqual([]);
    void emptyCost;
  });
});
