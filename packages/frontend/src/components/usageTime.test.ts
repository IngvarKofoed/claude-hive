import { describe, expect, it } from "vitest";
import { countdownText, nextReadText, resetText } from "./usageTime";

// Local Date values, so the tests pass in any timezone.
const local = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi);

describe("resetText", () => {
  const now = local(2025, 11, 29, 6, 19).getTime();

  it("says today, with the local clock time and the time left", () => {
    expect(resetText(local(2025, 11, 29, 11, 0).toISOString(), now)).toBe("Resets today at 11:00 · in 4 h 41 min");
  });

  it("names a later day, and counts whole days", () => {
    expect(resetText(local(2025, 12, 6, 3, 0).toISOString(), now)).toBe("Resets Sat 6 Dec at 03:00 · in 6 days");
  });

  it("says tomorrow, minutes, and a time that has passed", () => {
    expect(resetText(local(2025, 11, 30, 3, 0).toISOString(), now)).toBe("Resets tomorrow at 03:00 · in 20 h 41 min");
    expect(resetText(local(2025, 11, 29, 6, 40).toISOString(), now)).toBe("Resets today at 06:40 · in 21 min");
    expect(resetText(local(2025, 11, 29, 6, 0).toISOString(), now)).toBe("Resetting now");
    expect(resetText(null, now)).toBe("Reset time unknown");
  });
});

describe("nextReadText", () => {
  const now = Date.parse("2026-11-29T10:00:00Z");
  it("says seconds under a minute and minutes after", () => {
    expect(nextReadText("2026-11-29T10:00:30Z", now)).toBe("in 30 s");
    expect(nextReadText("2026-11-29T10:05:00Z", now)).toBe("in 5 min");
    expect(nextReadText("2026-11-29T09:59:00Z", now)).toBe("in a moment");
    expect(nextReadText(null, now)).toBe("");
  });
});

describe("countdownText", () => {
  const now = local(2025, 11, 29, 6, 19).getTime();
  const at = (ms: number) => new Date(now + ms).toISOString();
  const MIN = 60_000;
  const H = 60 * MIN;
  const D = 24 * H;

  it("is null for no time or an unreadable one", () => {
    expect(countdownText(null, now)).toBeNull();
    expect(countdownText("not a date", now)).toBeNull();
  });

  it("says now for a time that has passed", () => {
    expect(countdownText(at(-MIN), now)).toBe("now");
    expect(countdownText(at(0), now)).toBe("now");
  });

  it("counts minutes, hours and whole days", () => {
    expect(countdownText(at(30_000), now)).toBe("<1m");
    expect(countdownText(at(41 * MIN), now)).toBe("41m");
    expect(countdownText(at(4 * H), now)).toBe("4h");
    expect(countdownText(at(4 * H + 41 * MIN), now)).toBe("4h 41m");
    expect(countdownText(at(4 * H + 41 * MIN + 59_000), now)).toBe("4h 41m");
    expect(countdownText(at(23 * H + 59 * MIN), now)).toBe("23h 59m");
    expect(countdownText(at(D), now)).toBe("1d");
    expect(countdownText(at(6 * D + 15 * H + 30 * MIN), now)).toBe("6d");
  });

  it("has the same numbers as the Usage page's resetText", () => {
    // Each number with its unit's first letter: "4h 41m" and "in 4 h 41 min" both give ["4h", "41m"], "6d" and "in 6 days" ["6d"].
    const parts = (s: string) => [...s.matchAll(/(\d+)\s*([a-z])/g)].map(([, n, unit]) => `${n}${unit}`);
    for (const offset of [41 * MIN, 4 * H, 4 * H + 41 * MIN, 20 * H + 41 * MIN, D, 6 * D + 23 * H + 59 * MIN]) {
      const short = countdownText(at(offset), now)!;
      const long = resetText(at(offset), now).split(" · ")[1]!;
      expect(long.startsWith("in ")).toBe(true);
      expect(parts(short)).toEqual(parts(long));
    }
    expect(countdownText(at(4 * H + 41 * MIN), now)).toBe("4h 41m");
    expect(resetText(at(4 * H + 41 * MIN), now)).toContain("· in 4 h 41 min");
    expect(countdownText(at(6 * D + 23 * H + 59 * MIN), now)).toBe("6d");
    expect(resetText(at(6 * D + 23 * H + 59 * MIN), now)).toContain("· in 6 days");
  });
});
