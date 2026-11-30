import { describe, expect, it } from "vitest";
import { limitWords, resetWords } from "./index";

describe("limitWords", () => {
  it("names each limit Claude Code reports, and anything else as the usage limit", () => {
    expect(limitWords("five_hour")).toBe("5-hour limit");
    expect(limitWords("seven_day")).toBe("weekly limit");
    expect(limitWords("seven_day_opus")).toBe("weekly Opus limit");
    expect(limitWords("seven_day_sonnet")).toBe("weekly Sonnet limit");
    expect(limitWords("overage")).toBe("usage limit");
    expect(limitWords(null)).toBe("usage limit");
  });
});

describe("resetWords", () => {
  // Local times, so the test reads the same in any time zone. 2025, where 6 Dec is the spec's Saturday.
  const now = new Date(2025, 10, 30, 14, 38);

  it("writes a reset later today as its 24-hour time", () => {
    expect(resetWords(new Date(2025, 10, 30, 15, 50).toISOString(), now)).toBe("15:50");
    expect(resetWords(new Date(2025, 10, 30, 3, 5).toISOString(), now)).toBe("03:05");
  });

  it("writes a reset on another day with its weekday, date and month", () => {
    expect(resetWords(new Date(2025, 11, 6, 3, 0).toISOString(), now)).toBe("Sat 6 Dec 03:00");
    expect(resetWords(new Date(2025, 11, 1, 0, 0).toISOString(), now)).toBe("Mon 1 Dec 00:00");
  });

  it("reads an unreadable time as nothing", () => {
    expect(resetWords("not a time", now)).toBe("");
  });
});
