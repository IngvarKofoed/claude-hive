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
  starts: { tokens: null, tester: null, smallBugs: null, seeder: null, tests: null, ...starts },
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
    expect(merged?.starts).toEqual({ tokens: "2026-11-20", tester: "2026-12-05", smallBugs: null, seeder: "2026-12-09", tests: null });
  });

  it("has no weeks when none has any", () => {
    expect(mergeStats([view([], []), view([], [])])?.weeks).toEqual([]);
    void emptyCost;
  });

  it("reads a backend without test fields as not recorded, and adds Ship's tests", () => {
    const current = cell("a", "2026-12-14");
    current.hive.cost = { ...emptyCost(), turns: 2, ms: 100, testMs: 40 };
    current.roles.developer = { ...emptyCost(), turns: 2, ms: 100, testMs: 40 };
    current.shipTests = { runs: 2, ms: 500 };
    const old = cell("b", "2026-12-14");
    const strip = (c: Record<string, unknown>) => {
      const { testMs: _a, testMissing: _b, ...rest } = c;
      return rest;
    };
    old.hive.cost = strip({ ...emptyCost(), turns: 3, ms: 90 }) as never;
    old.roles.developer = strip({ ...emptyCost(), turns: 3, ms: 90 }) as never;
    old.reviewer.cost = strip({ ...emptyCost(), turns: 1 }) as never;
    delete (old as Partial<StatsCell>).shipTests;
    const merged = mergeStats([view(["2026-12-14"], [current]), view(["2026-12-14"], [old])])!;
    const sum = sumCells(merged.cells);
    expect(sum.hive.cost.testMs).toBe(40);
    expect(sum.hive.cost.testMissing).toBe(3);
    expect(sum.roles.developer!.testMissing).toBe(3);
    expect(sum.reviewer.cost.testMissing).toBe(1);
    expect(sum.shipTests).toEqual({ runs: 2, ms: 500 });
    expect(merged.starts.tests).toBeNull();
  });
});
