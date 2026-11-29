import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { countdownText, nextReadText, resetText, useCountdownNow } from "./usageTime";

// Local Date values, so the tests pass in any timezone.
const local = (y: number, mo: number, d: number, h: number, mi: number, s = 0, ms = 0) =>
  new Date(y, mo - 1, d, h, mi, s, ms);

const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;
const D = 24 * H;

describe("countdownText", () => {
  // A whole second: Sunday 29 Nov 2026, 13:30:00 local.
  const now = local(2026, 11, 29, 13, 30).getTime();
  const at = (ms: number) => new Date(now + ms).toISOString();

  it("is null for no time or an unreadable one", () => {
    expect(countdownText(null, now)).toBeNull();
    expect(countdownText("not a date", now)).toBeNull();
  });

  it("says now for a passed reset, and for under a second left", () => {
    expect(countdownText(at(-MIN), now)).toBe("now");
    expect(countdownText(at(0), now)).toBe("now");
    // From a whole-second reset, 999 ms before it: under a second counts as passed.
    expect(countdownText(at(0), now - 999)).toBe("now");
  });

  it("shows the two largest units, floored, with the second padded and the first never", () => {
    expect(countdownText(at(45 * S), now)).toBe("45s");
    expect(countdownText(at(12 * MIN + 5 * S), now)).toBe("12m 05s");
    expect(countdownText(at(59 * MIN + 59 * S), now)).toBe("59m 59s");
    expect(countdownText(at(4 * H + 30 * S), now)).toBe("4h 00m");
    expect(countdownText(at(20 * H + 5 * MIN), now)).toBe("20h 05m");
    expect(countdownText(at(23 * H + 59 * MIN + 59 * S), now)).toBe("23h 59m");
    expect(countdownText(at(47 * H + 30 * MIN), now)).toBe("1d 23h");
    expect(countdownText(at(6 * D + 4 * H), now)).toBe("6d 04h");
    expect(countdownText(at(5 * S), now)).toBe("5s");
    expect(countdownText(at(MIN), now)).toBe("1m 00s");
    expect(countdownText(at(H), now)).toBe("1h 00m");
    expect(countdownText(at(D), now)).toBe("1d 00h");
    expect(countdownText(at(10 * D + 9 * H), now)).toBe("10d 09h");
  });

  it("rounds a reset with milliseconds to the whole second", () => {
    expect(countdownText(at(600), now)).toBe("1s");
    expect(countdownText(at(400), now)).toBe("now");
    expect(countdownText(at(12 * MIN + 4 * S + 731), now)).toBe("12m 05s");
  });
});

describe("resetText", () => {
  it("writes the date and clock time as before, then the header's countdown", () => {
    const sixPm = local(2026, 11, 29, 18, 0).toISOString();
    expect(resetText(sixPm, local(2026, 11, 29, 17, 59, 15).getTime())).toBe("Resets today at 18:00 · in 45s");
    expect(resetText(sixPm, local(2026, 11, 29, 17, 47, 55).getTime())).toBe("Resets today at 18:00 · in 12m 05s");
    expect(resetText(local(2026, 11, 30, 3, 0).toISOString(), local(2026, 11, 29, 6, 55).getTime())).toBe(
      "Resets tomorrow at 03:00 · in 20h 05m",
    );
    // Sunday afternoon, with the weekly reset on Tuesday at 13:00: 47½ hours away.
    expect(resetText(local(2026, 12, 1, 13, 0).toISOString(), local(2026, 11, 29, 13, 30).getTime())).toBe(
      "Resets Tue 1 Dec at 13:00 · in 1d 23h",
    );
  });

  it("says Resetting now for a passed reset or under a second left, and unknown for no or an unreadable time", () => {
    const now = local(2026, 11, 29, 13, 30).getTime();
    expect(resetText(new Date(now - MIN).toISOString(), now)).toBe("Resetting now");
    expect(resetText(new Date(now + 400).toISOString(), now)).toBe("Resetting now");
    expect(resetText(new Date(now).toISOString(), now - 999)).toBe("Resetting now");
    expect(resetText(null, now)).toBe("Reset time unknown");
    expect(resetText("garbage", now)).toBe("Reset time unknown");
  });

  it("ends with the header's countdown, character for character, at every offset", () => {
    const offsets = [
      ...[1, 5, 30, 45, 59].map((n) => n * S),
      ...[1, 5, 12, 30, 59, 60].map((n) => n * MIN),
      ...[1, 4, 12, 20, 23, 24, 47].map((n) => n * H),
      ...[1, 2, 6, 7, 10].map((n) => n * D),
      12 * MIN + 5 * S,
      59 * MIN + 59 * S,
      4 * H + 30 * S,
      23 * H + 59 * MIN + 59 * S,
      47 * H + 30 * MIN,
      6 * D + 4 * H,
    ];
    // Whole-second and odd nows, and resets with and without milliseconds.
    for (const now of [local(2026, 11, 29, 13, 30).getTime(), local(2026, 11, 29, 13, 30, 0, 300).getTime()]) {
      for (const offset of offsets) {
        for (const extra of [0, 1, 299, 499, 500, 731, 999]) {
          const iso = new Date(now + offset + extra).toISOString();
          const header = countdownText(iso, now)!;
          const page = resetText(iso, now);
          // Under a second left (a 1 s offset from an odd now, rounded down) is passed in both.
          if (header === "now") expect(page, `${iso} from ${now}`).toBe("Resetting now");
          else expect(page.split(" · in ")[1], `${iso} from ${now}`).toBe(header);
        }
      }
    }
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

describe("useCountdownNow", () => {
  // Off the whole second, as a real page's first render almost always is.
  const start = Date.parse("2026-11-29T10:00:00.300Z");
  const iso = (ms: number) => new Date(start + ms).toISOString();

  function clock(resetsAt: (string | null)[]) {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(start);
    return renderHook(({ list }) => useCountdownNow(list), { initialProps: { list: resetsAt } });
  }
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  afterEach(() => vi.useRealTimers());

  it.each([
    ["nothing", []],
    ["no time", [null]],
    ["an unreadable time", ["garbage"]],
    ["a passed reset", [iso(-5 * S)]],
    ["a reset 2 hours out", [iso(2 * H)]],
  ])("ticks every 30 s with %s to count down to", (_name, list) => {
    const { result } = clock(list as (string | null)[]);
    expect(result.current).toBe(start);
    advance(29_999);
    expect(result.current).toBe(start);
    advance(1);
    expect(result.current).toBe(start + 30_000);
    advance(29_999);
    expect(result.current).toBe(start + 30_000);
    advance(1);
    expect(result.current).toBe(start + 60_000);
  });

  it("ticks just after every whole second while a reset is under 61 minutes away", () => {
    const { result } = clock([iso(2 * H), iso(30 * MIN)]);
    advance(704);
    expect(result.current).toBe(start);
    advance(1);
    expect(result.current).toBe(Date.parse("2026-11-29T10:00:01.005Z"));
    for (let k = 2; k <= 10; k++) {
      advance(999);
      expect(result.current).toBe(Date.parse("2026-11-29T10:00:00.005Z") + (k - 1) * S);
      advance(1);
      expect(result.current).toBe(Date.parse("2026-11-29T10:00:00.005Z") + k * S);
    }
  });

  it("goes live when a 30 s tick brings a reset under 61 minutes, and back to 30 s once it has passed", () => {
    // 61 min 10 s out: not live at first, live after the first 30 s tick.
    const reset = Date.parse("2026-11-29T11:01:10Z");
    const { result } = clock([new Date(reset).toISOString()]);
    advance(29_999);
    expect(result.current).toBe(start);
    advance(1);
    expect(result.current).toBe(start + 30_000);
    // Now live: the next tick lands just after the next whole second, and every second after that.
    advance(705);
    expect(result.current).toBe(Date.parse("2026-11-29T10:00:31.005Z"));
    advance(1_000);
    expect(result.current).toBe(Date.parse("2026-11-29T10:00:32.005Z"));
    // Tick by tick up to the reset: every one a second after the last.
    let last = result.current;
    while (result.current <= reset) {
      act(() => {
        vi.advanceTimersToNextTimer();
      });
      expect(result.current - last).toBe(1_000);
      last = result.current;
    }
    expect(last).toBe(reset + 5);
    // Passed: back to every 30 s.
    advance(29_999);
    expect(result.current).toBe(last);
    advance(1);
    expect(result.current).toBe(last + 30_000);
  });

  it("follows a new list: a reset added under an hour away catches a stale now up at once, then ticks by the second", () => {
    const { result, rerender } = clock([iso(2 * H)]);
    advance(10_000);
    expect(result.current).toBe(start);
    // The state's now is 10 s old, and the reset is live from it: the 30 s timer is replaced by one that fires at once.
    rerender({ list: [iso(2 * H), iso(10 * MIN)] });
    advance(0);
    expect(result.current).toBe(start + 10_000);
    advance(704);
    expect(result.current).toBe(start + 10_000);
    advance(1);
    expect(result.current).toBe(Date.parse("2026-11-29T10:00:11.005Z"));
  });

  it("times the first live tick from the rendered now, so a commit in a later second skips nothing", () => {
    // Rendered at X.980, but the effect runs at X+1.010, after a slow render and commit.
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const rendered = Date.parse("2026-11-29T10:00:00.980Z");
    const reset = new Date(rendered + 12 * MIN + 5_020).toISOString(); // 10:12:06, a whole second
    vi.setSystemTime(rendered);
    let slow = true;
    const { result } = renderHook(() => {
      const now = useCountdownNow([reset]);
      if (slow) {
        slow = false;
        vi.setSystemTime(Date.parse("2026-11-29T10:00:01.010Z"));
      }
      return now;
    });
    const shown = [countdownText(reset, result.current)];
    expect(shown[0]).toBe("12m 05s");
    // The X+1.005 tick is already due: it fires at once and shows 12m 04s, not 2 s later as 12m 03s.
    advance(0);
    expect(result.current).toBe(Date.parse("2026-11-29T10:00:01.010Z"));
    shown.push(countdownText(reset, result.current));
    for (let i = 0; i < 3; i++) {
      advance(1_000);
      shown.push(countdownText(reset, result.current));
    }
    expect(shown).toEqual(["12m 05s", "12m 04s", "12m 03s", "12m 02s", "12m 01s"]);
  });

  it("from a now exactly on a whole second, ticks 5 ms later and skips nothing", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const whole = Date.parse("2026-11-29T10:00:00.000Z");
    vi.setSystemTime(whole);
    const reset = new Date(whole + 12 * MIN + 5_000).toISOString();
    const { result } = renderHook(() => useCountdownNow([reset]));
    const shown = [countdownText(reset, result.current)];
    advance(4);
    expect(result.current).toBe(whole);
    advance(1);
    expect(result.current).toBe(whole + 5);
    shown.push(countdownText(reset, result.current));
    for (let i = 0; i < 3; i++) {
      advance(1_000);
      shown.push(countdownText(reset, result.current));
    }
    expect(shown).toEqual(["12m 05s", "12m 04s", "12m 03s", "12m 02s", "12m 01s"]);
  });
});
