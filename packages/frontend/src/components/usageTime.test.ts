import { describe, expect, it } from "vitest";
import { nextReadText, resetText } from "./usageTime";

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
