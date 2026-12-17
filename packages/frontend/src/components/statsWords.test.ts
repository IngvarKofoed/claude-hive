import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TESTER_OUTCOMES } from "@hive/shared";
import {
  TESTER_OUTCOME_WORDS,
  THIS_WEEK,
  coverageLine,
  gapWords,
  nBeforeTester,
  sendBacksRead,
  startLine,
  weekLabel,
} from "./statsWords";

describe("week labels", () => {
  const was = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = "America/Los_Angeles";
  });
  afterEach(() => {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  });

  it("is a day range within a month", () => {
    expect(weekLabel("2026-12-14")).toBe("14–20 Dec");
  });

  it("names both months across a month, and across a year", () => {
    expect(weekLabel("2026-12-28")).toBe("28 Dec – 3 Jan");
    expect(weekLabel("2026-11-30")).toBe("30 Nov – 6 Dec");
  });

  it("names this week", () => {
    expect(THIS_WEEK).toBe("This week, so far");
  });
});

describe("start lines", () => {
  it("says what began and when", () => {
    expect(startLine("tokens", "2026-11-29")).toBe("Token counts from 29 Nov");
    expect(startLine("tester", "2026-12-02")).toBe("Tester from 2 Dec");
    expect(startLine("smallBugs", "2026-12-03")).toBe("Small bugs from 3 Dec");
    expect(startLine("seeder", "2026-12-04")).toBe("Seeder from 4 Dec");
  });
});

describe("gap words", () => {
  it("has none for none, and words for some and all", () => {
    expect(gapWords("none")).toBeNull();
    expect(gapWords("some")).toBe("some not recorded");
    expect(gapWords("all")).toBe("Not recorded");
    expect(nBeforeTester(3)).toBe("3 before the tester");
  });
});

describe("coverage lines", () => {
  it("uses the unit of what the row spans", () => {
    expect(coverageLine("project", 9, 12)).toBe("from 9 of 12 weeks");
    expect(coverageLine("week", 3, 4)).toBe("from 3 of 4 projects");
    expect(coverageLine("all", 20, 26)).toBe("from 20 of 26 project-weeks");
  });
  it("is absent when every cell was used", () => {
    expect(coverageLine("all", 5, 5)).toBeNull();
  });
});

describe("other words", () => {
  it("counts Send backs read", () => {
    expect(sendBacksRead(2, 3)).toBe("2 of 3 Send backs read");
  });
  it("words every tester outcome", () => {
    for (const o of TESTER_OUTCOMES) expect(TESTER_OUTCOME_WORDS[o]).toBeTruthy();
  });
});
