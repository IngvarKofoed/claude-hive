import { describe, expect, it } from "vitest";
import { dollars, type TokenCounts } from "./prices";
import {
  addCost,
  addDays,
  dollarsOf,
  emptyCell,
  emptyCost,
  emptyFigures,
  gapOf,
  levelsTotal,
  mondayOf,
  perCatch,
  SPEND_ROLES,
  sumCells,
  tokensOf,
  type Cost,
  type StatsCell,
} from "./stats";

const counts = (input: number, cacheWrite: number, cacheRead: number, output: number, cacheWrite1h = 0): TokenCounts => ({
  input,
  cacheWrite,
  cacheWrite1h,
  cacheRead,
  output,
});

const cost = (over: Partial<Cost> = {}): Cost => ({ ...emptyCost(), ...over });

/** A cell with every number set to `n`, and the given cost on every role. */
function fullCell(projectId: string, week: string, n: number, c: Cost): StatsCell {
  const cell = emptyCell(projectId, week);
  const levels = { minor: n, signoff: n, severe: n, notJudged: n };
  cell.reviewer = { cost: c, rounds: n, failedRounds: n, bugs: n, smallBugs: n, smallMissing: n, issues: { ...levels } };
  cell.tester = {
    cost: c,
    outcomes: { checked: n, "no-page": n, "setup-failed": n, "app-failed": n, "didnt-finish": n, "nothing-to-check": n },
    before: n,
    passed: n,
    failed: n,
    cantVerify: n,
    issues: { ...levels },
  };
  cell.seeder = { cost: c, inCheck: c };
  cell.specReview = { cost: c, reviews: n, fixes: n, decisions: n, nothing: n };
  cell.missed = { sendBacks: n, read: n, bugs: n };
  cell.hive = { cost: c };
  cell.roles = { developer: c, "spec-keeper": c };
  return cell;
}

describe("sumCells", () => {
  it("adds every field, levels and outcomes key by key, and models model by model", () => {
    const a = fullCell("p1", "2026-12-14", 1, cost({
      turns: 2, ms: 1000, timeMissing: 1, tokensMissing: 1, models: { "claude-opus-5-5": counts(10, 0, 0, 5) },
    }));
    const b = fullCell("p2", "2026-12-07", 2, cost({
      turns: 3, ms: 500, timeMissing: 0, tokensMissing: 2,
      models: { "claude-opus-5-5": counts(1, 2, 3, 4, 1), "claude-sonnet-5-5": counts(7, 0, 0, 0) },
    }));
    const sum = sumCells([a, b]);
    const want = cost({
      turns: 5, ms: 1500, timeMissing: 1, tokensMissing: 3,
      models: { "claude-opus-5-5": counts(11, 2, 3, 9, 1), "claude-sonnet-5-5": counts(7, 0, 0, 0) },
    });
    for (const c of [sum.reviewer.cost, sum.tester.cost, sum.seeder.cost, sum.seeder.inCheck, sum.specReview.cost, sum.hive.cost]) {
      expect(c).toEqual(want);
    }
    expect(sum.reviewer).toMatchObject({ rounds: 3, failedRounds: 3, bugs: 3, smallBugs: 3, smallMissing: 3 });
    expect(sum.reviewer.issues).toEqual({ minor: 3, signoff: 3, severe: 3, notJudged: 3 });
    expect(sum.tester.outcomes).toEqual({
      checked: 3, "no-page": 3, "setup-failed": 3, "app-failed": 3, "didnt-finish": 3, "nothing-to-check": 3,
    });
    expect(sum.tester).toMatchObject({ before: 3, passed: 3, failed: 3, cantVerify: 3 });
    expect(sum.tester.issues).toEqual({ minor: 3, signoff: 3, severe: 3, notJudged: 3 });
    expect(sum.specReview).toMatchObject({ reviews: 3, fixes: 3, decisions: 3, nothing: 3 });
    expect(sum.missed).toEqual({ sendBacks: 3, read: 3, bugs: 3 });
    expect(sum.roles).toEqual({ developer: want, "spec-keeper": want });
  });

  it("adds roles key by key, a key only one cell has counting as an empty cost on the other", () => {
    const a = emptyCell("p1", "2026-12-14");
    const b = emptyCell("p2", "2026-12-14");
    const one = cost({ turns: 1, ms: 100, tokensMissing: 1 });
    const two = cost({ turns: 2, ms: 50, timeMissing: 1, models: { "claude-opus-5-5": counts(3, 0, 0, 1) } });
    a.roles = { developer: one, planner: one };
    b.roles = { developer: two, manager: two };
    const sum = sumCells([a, b]);
    expect(sum.roles).toEqual({ developer: addCost(one, two), planner: one, manager: two });
    expect(a.roles).toEqual({ developer: one, planner: one });
  });

  it("gives empty figures for no cells, and leaves its inputs as they were", () => {
    const empty = sumCells([]);
    expect(empty.reviewer.cost).toEqual(emptyCost());
    expect(empty.roles).toEqual({});
    expect(emptyFigures().roles).toEqual({});
    expect(empty.missed).toEqual({ sendBacks: 0, read: 0, bugs: 0 });
    const a = fullCell("p1", "2026-12-14", 1, cost({ models: { "claude-opus-5-5": counts(1, 0, 0, 0) } }));
    sumCells([a, a]);
    expect(a.reviewer.cost.models["claude-opus-5-5"]).toEqual(counts(1, 0, 0, 0));
    expect(a.reviewer.rounds).toBe(1);
  });
});

describe("SPEND_ROLES", () => {
  it("lists the 15 rows in lane order", () => {
    expect(SPEND_ROLES).toEqual([
      "product-owner", "setup", "designer", "spec-writer", "spec-reviewer", "review-findings", "planner", "developer",
      "reviewer", "tester", "seeder", "spec-keeper", "feedback-reader", "spec-amender", "committer",
    ]);
  });
});

describe("addCost, dollarsOf and tokensOf", () => {
  it("adds costs and prices them with the Tokens page's table", () => {
    const models = { "claude-opus-5-5": counts(1_000_000, 0, 0, 1_000_000), "claude-mystery-1": counts(5, 0, 0, 0) };
    const c = addCost(cost({ models }), cost({ turns: 1 }));
    expect(c.turns).toBe(1);
    expect(dollarsOf(c)).toBe(dollars(models));
    expect(dollarsOf(c)).toBeCloseTo(24);
    expect(tokensOf(c)).toBe(2_000_005);
    expect(tokensOf(emptyCost())).toBe(0);
  });

  it("levelsTotal counts every level, not judged included", () => {
    expect(levelsTotal({ minor: 1, signoff: 2, severe: 3, notJudged: 4 })).toBe(10);
  });
});

describe("gapOf", () => {
  it("says none, some or all", () => {
    expect(gapOf(0, 0)).toBe("none");
    expect(gapOf(4, 0)).toBe("none");
    expect(gapOf(4, 1)).toBe("some");
    expect(gapOf(4, 4)).toBe("all");
    expect(gapOf(1, 1)).toBe("all");
  });
});

describe("mondayOf and addDays", () => {
  it("maps every day of a week to its Monday", () => {
    for (const day of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]) {
      expect(mondayOf(day)).toBe("2026-12-14");
    }
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
  });

  it("crosses a month end and a year end", () => {
    expect(mondayOf("2026-12-01")).toBe("2026-11-30");
    expect(mondayOf("2027-01-03")).toBe("2026-12-28");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
    expect(mondayOf("2026-03-29")).toBe("2026-03-23"); // a DST Sunday in Europe
    expect(addDays("2026-12-28", 6)).toBe("2027-01-03");
    expect(addDays("2026-12-07", -7)).toBe("2026-11-30");
  });

  it("refuses what isn't a date", () => {
    expect(() => mondayOf("2026-12-17T10:00:00Z")).toThrow();
  });
});

describe("perCatch", () => {
  const opus = (output: number) => ({ "claude-opus-5-5": counts(0, 0, 0, output) });
  const cell = (week: string, c: Cost, bugs: number, smallMissing = 0): StatsCell => {
    const x = emptyCell("p1", week);
    x.reviewer = { ...x.reviewer, cost: c, bugs, smallMissing };
    return x;
  };
  const pickBugs = (c: StatsCell) => ({ cost: c.reviewer.cost, catches: c.reviewer.bugs, complete: c.reviewer.smallMissing === 0 });

  it("sums dollars and catches over the cells where both were recorded", () => {
    const cells = [
      cell("2026-12-14", cost({ turns: 1, models: opus(1_000_000) }), 2), // $20, 2 bugs
      cell("2026-12-07", cost({ turns: 1, models: opus(500_000) }), 3), // $10, 3 bugs
    ];
    expect(perCatch(cells, pickBugs)).toEqual({ dollars: 6, used: 2, spans: 2 });
  });

  it("leaves out a cell with an unrecorded token count, or whose catches aren't complete", () => {
    const cells = [
      cell("2026-12-14", cost({ turns: 1, models: opus(1_000_000) }), 2),
      cell("2026-12-07", cost({ turns: 2, tokensMissing: 1, models: opus(1_000_000) }), 10),
      cell("2026-11-30", cost({ turns: 1, models: opus(1_000_000) }), 10, 1),
    ];
    const p = perCatch(cells, pickBugs);
    expect(p.dollars).toBeCloseTo(10);
    expect(p).toMatchObject({ used: 1, spans: 3 });
  });

  it("returns null dollars with no catches", () => {
    const cells = [cell("2026-12-14", cost({ turns: 1, models: opus(1_000_000) }), 0)];
    expect(perCatch(cells, pickBugs)).toEqual({ dollars: null, used: 1, spans: 1 });
    expect(perCatch([], pickBugs)).toEqual({ dollars: null, used: 0, spans: 0 });
  });

  it("uses a cell with nothing for the role", () => {
    const cells = [cell("2026-12-14", cost({ turns: 1, models: opus(1_000_000) }), 4), emptyCell("p2", "2026-12-14")];
    expect(perCatch(cells, pickBugs)).toEqual({ dollars: 5, used: 2, spans: 2 });
  });
});
