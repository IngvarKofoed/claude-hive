import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dayShort, fullWhen, hm, shortWhen } from "./when";

/** A local time as an ISO string, the way the server sends `at`. */
const iso = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).toISOString();
const ms = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).getTime();

describe("shortWhen", () => {
  const now = ms(2026, 12, 15, 17, 0);

  it("gives the clock time for today", () => {
    expect(shortWhen(iso(2026, 12, 15, 14, 32), now)).toBe("14:32");
    expect(shortWhen(iso(2026, 12, 15, 0, 5), now)).toBe("00:05");
  });

  it("says Yesterday with the clock time for yesterday", () => {
    expect(shortWhen(iso(2026, 12, 14, 9, 10), now)).toBe("Yesterday 09:10");
  });

  it("gives the day and month for earlier this year", () => {
    expect(shortWhen(iso(2026, 12, 12, 16, 5), now)).toBe("12 Dec 16:05");
    expect(shortWhen(iso(2026, 1, 3, 8, 0), now)).toBe("3 Jan 08:00");
  });

  it("adds the year for another year", () => {
    expect(shortWhen(iso(2025, 11, 28, 16, 5), now)).toBe("28 Nov 2025 16:05");
  });

  it("counts 23:59 yesterday as Yesterday at 00:01 today", () => {
    expect(shortWhen(iso(2026, 12, 14, 23, 59), ms(2026, 12, 15, 0, 1))).toBe("Yesterday 23:59");
  });

  it("counts 31 Dec as Yesterday on 1 Jan, not a date with a year", () => {
    expect(shortWhen(iso(2025, 12, 31, 22, 15), ms(2026, 1, 1, 9, 0))).toBe("Yesterday 22:15");
    expect(shortWhen(iso(2025, 12, 30, 22, 15), ms(2026, 1, 1, 9, 0))).toBe("30 Dec 2025 22:15");
  });

  it("gives nothing for a time that isn't one", () => {
    expect(shortWhen("not a time", now)).toBe("");
    expect(fullWhen("not a time")).toBe("");
  });

  describe("across a daylight-saving change", () => {
    const tz = process.env.TZ;
    beforeAll(() => {
      // Copenhagen's clocks go forward on 29 March 2026, so that day is 23 hours long.
      process.env.TZ = "Europe/Copenhagen";
    });
    afterAll(() => {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    });

    it("keeps yesterday the day before, not 24 hours before", () => {
      // 24 hours before 00:30 on 30 March is 23:30 on 28 March, but 29 March is still yesterday.
      expect(shortWhen(iso(2026, 3, 29, 10, 0), ms(2026, 3, 30, 0, 30))).toBe("Yesterday 10:00");
      expect(shortWhen(iso(2026, 3, 28, 23, 45), ms(2026, 3, 30, 0, 30))).toBe("28 Mar 23:45");
      // and on the 25-hour day in October
      expect(shortWhen(iso(2026, 10, 25, 0, 10), ms(2026, 10, 26, 23, 50))).toBe("Yesterday 00:10");
    });
  });
});

describe("fullWhen", () => {
  it("gives the day, month, year and clock time", () => {
    expect(fullWhen(iso(2026, 12, 12, 16, 5))).toBe("12 Dec 2026, 16:05");
  });
});

describe("History's helpers", () => {
  it("write the same text as before", () => {
    const t = new Date(2026, 10, 30, 9, 12);
    expect(hm(t)).toBe("09:12");
    expect(dayShort(t)).toBe("30 Nov");
  });
});
