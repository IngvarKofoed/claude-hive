import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UsageInfo } from "@hive/shared";
import {
  clockResets,
  countdownText,
  limitResetShort,
  readWhen,
  resetSinceRead,
  resetText,
  retryAt,
  retryText,
  typeWords,
  useCountdownNow,
} from "./usageTime";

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

describe("retryText", () => {
  const now = local(2026, 11, 29, 13, 30).getTime();
  const at = (ms: number) => new Date(now + ms).toISOString();

  it("says Tries again in, with the reset countdowns' text and a full stop", () => {
    expect(retryText(at(5 * MIN - 600), now)).toBe("Tries again in 4m 59s.");
    expect(retryText(at(29 * S), now)).toBe("Tries again in 29s.");
    expect(retryText(at(30 * S), now)).toBe("Tries again in 30s.");
    expect(retryText(at(S), now)).toBe("Tries again in 1s.");
  });

  it("says Trying again… at zero, under a second out, and for a passed time", () => {
    expect(retryText(at(0), now)).toBe("Trying again…");
    expect(retryText(at(400), now)).toBe("Trying again…");
    expect(retryText(at(-MIN), now)).toBe("Trying again…");
  });

  it("is empty for no time or an unreadable one", () => {
    expect(retryText(null, now)).toBe("");
    expect(retryText("garbage", now)).toBe("");
  });

  it("is the reset countdown's text in a sentence, character for character, at every offset", () => {
    for (const base of [now, now + 300]) {
      for (const offset of [0, S, 30 * S, 59 * S, MIN, 5 * MIN, 59 * MIN + 59 * S, 4 * H, 2 * D]) {
        for (const extra of [0, 1, 299, 499, 500, 731, 999]) {
          const iso = new Date(base + offset + extra).toISOString();
          const text = countdownText(iso, base)!;
          const expected = text === "now" ? "Trying again…" : `Tries again in ${text}.`;
          expect(retryText(iso, base), `${iso} from ${base}`).toBe(expected);
        }
      }
    }
  });
});

describe("retryAt", () => {
  const usage = (status: UsageInfo["status"], nextReadAt: string | null): UsageInfo => ({
    status,
    windows: [],
    tips: null,
    readAt: null,
    error: null,
    nextReadAt,
    limit: null,
    account: null,
    others: [],
  });
  it("is nextReadAt only while the read has failed", () => {
    const next = "2026-11-29T10:00:30Z";
    expect(retryAt(usage("failed", next))).toBe(next);
    expect(retryAt(usage("failed", null))).toBeNull();
    for (const status of ["ok", "reading", "no-limits"] as const) expect(retryAt(usage(status, next))).toBeNull();
  });
});

describe("useCountdownNow", () => {
  // Off the whole second, as a real page's first render almost always is.
  const start = Date.parse("2026-11-29T10:00:00.300Z");
  const iso = (ms: number) => new Date(start + ms).toISOString();

  function clock(resetsAt: (string | null)[], retry: string | null = null) {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(start);
    return renderHook(({ list, retry }) => useCountdownNow(list, retry), {
      initialProps: { list: resetsAt, retry: retry as string | null },
    });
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
    rerender({ list: [iso(2 * H), iso(10 * MIN)], retry: null });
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

  describe("with a retry time", () => {
    const TICK = Date.parse("2026-11-29T10:00:00.005Z");

    it("ticks by the second while a retry is up to 5 minutes out and not passed, then every 30 s", () => {
      const { result } = clock([], iso(30 * S));
      advance(704);
      expect(result.current).toBe(start);
      advance(1);
      expect(result.current).toBe(Date.parse("2026-11-29T10:00:01.005Z"));
      for (let k = 2; k <= 30; k++) {
        advance(999);
        expect(result.current).toBe(TICK + (k - 1) * S);
        advance(1);
        expect(result.current).toBe(TICK + k * S);
      }
      // The 10:00:30.005 tick is 295 ms before the retry (10:00:30.300), so it ticks once more, then every 30 s.
      advance(1_000);
      const last = result.current;
      expect(last).toBe(TICK + 31 * S);
      advance(29_999);
      expect(result.current).toBe(last);
      advance(1);
      expect(result.current).toBe(last + 30_000);
    });

    it("reads Date.now() in the same render a new retry arrives in, then ticks at the next whole second", () => {
      const { result, rerender } = clock([iso(2 * H)]);
      advance(10_000);
      expect(result.current).toBe(start);
      const nowAtRender = Date.now();
      rerender({ list: [iso(2 * H)], retry: new Date(nowAtRender + 30 * S).toISOString() });
      expect(result.current).toBe(nowAtRender);
      expect(retryText(new Date(nowAtRender + 30 * S).toISOString(), result.current)).toBe("Tries again in 29s.");
      advance(704);
      expect(result.current).toBe(nowAtRender);
      advance(1);
      expect(result.current).toBe(Date.parse("2026-11-29T10:00:11.005Z"));
    });

    it("refreshes now again for a second, different retry time after the first has passed", () => {
      const { result, rerender } = clock([], iso(5 * S));
      advance(10_000);
      advance(10_000); // the retry passed; on 30 s ticks again
      const before = result.current;
      advance(5_000);
      expect(result.current).toBe(before);
      const next = new Date(Date.now() + 5 * MIN).toISOString();
      rerender({ list: [], retry: next });
      expect(result.current).toBe(Date.now());
      expect(result.current).toBeGreaterThan(before);
    });

    it("keeps now for the same retry again, a retry turning null, and one that has merely passed", () => {
      const retry = iso(3 * S);
      const { result, rerender } = clock([iso(2 * H)], retry);
      for (let i = 0; i < 5; i++) advance(1_000); // the retry passes; the clock is back on 30 s ticks
      const now = result.current;
      expect(retryText(retry, now)).toBe("Trying again…");
      rerender({ list: [iso(2 * H)], retry });
      expect(result.current).toBe(now);
      rerender({ list: [iso(2 * H)], retry: null });
      expect(result.current).toBe(now);
      // A passed retry gives no extra second ticks: nothing moves until the 30 s tick.
      advance(10_000);
      expect(result.current).toBe(now);
      advance(30_000);
      expect(result.current).toBeGreaterThan(now);
    });
  });
});

describe("resetSinceRead", () => {
  const read = "2026-11-29T10:00:00Z";
  const reset = "2026-11-29T11:00:00Z";
  const ms = (iso: string) => Date.parse(iso);

  it("is true only when the reset came after the read and has passed", () => {
    expect(resetSinceRead(reset, read, ms("2026-11-29T11:00:00Z"))).toBe(true);
    expect(resetSinceRead(reset, read, ms("2026-11-29T12:00:00Z"))).toBe(true);
  });

  it("is false before the reset, and when the reset is not after the read", () => {
    expect(resetSinceRead(reset, read, ms("2026-11-29T10:59:59Z"))).toBe(false);
    expect(resetSinceRead(read, read, ms("2026-11-29T12:00:00Z"))).toBe(false);
    expect(resetSinceRead("2026-11-29T09:00:00Z", read, ms("2026-11-29T12:00:00Z"))).toBe(false);
  });

  it("is false for unreadable or missing times", () => {
    const now = ms("2026-11-29T12:00:00Z");
    expect(resetSinceRead("nonsense", read, now)).toBe(false);
    expect(resetSinceRead(reset, "nonsense", now)).toBe(false);
    expect(resetSinceRead(null, read, now)).toBe(false);
    expect(resetSinceRead(reset, null, now)).toBe(false);
  });
});

describe("clockResets", () => {
  const w = (resetsAt: string | null) => ({ kind: "session", label: "S", percent: 1, resetsAt, severity: "normal" });
  it("lists the held windows' resets and every other subscription's", () => {
    const usage: UsageInfo = {
      status: "ok",
      windows: [w("a"), w(null)],
      tips: null,
      readAt: null,
      error: null,
      nextReadAt: null,
      limit: null,
      account: null,
      others: [
        { organization: "X", subscriptionType: null, email: null, readAt: "r", windows: [w("b")] },
        { organization: "Y", subscriptionType: null, email: null, readAt: "r", windows: [w("c"), w("d")] },
      ],
    };
    expect(clockResets(usage)).toEqual(["a", null, "b", "c", "d"]);
  });
});

describe("readWhen and typeWords", () => {
  const now = local(2025, 12, 6, 15, 0).getTime();
  it("gives the read's day in words and its time", () => {
    expect(readWhen(local(2025, 12, 6, 13, 5).toISOString(), now)).toBe("today at 13:05");
    expect(readWhen(local(2025, 12, 5, 13, 5).toISOString(), now)).toBe("Fri 5 Dec at 13:05");
    expect(readWhen("nonsense", now)).toBe("");
  });
  it("capitalises the first letter only", () => {
    expect(typeWords("max")).toBe("Max");
    expect(typeWords("Claude Team")).toBe("Claude Team");
    expect(typeWords("")).toBe("");
  });
});

describe("limitResetShort", () => {
  it("gives the clock alone on the reset's own local day", () => {
    const now = local(2026, 12, 5, 9, 12).getTime(); // Saturday morning
    expect(limitResetShort(local(2026, 12, 5, 15, 50).toISOString(), now)).toBe("15:50");
    expect(limitResetShort(local(2026, 12, 5, 23, 59).toISOString(), now)).toBe("23:59");
  });

  it("gives the weekday and clock on any other day, tomorrow included", () => {
    const now = local(2026, 12, 5, 9, 12).getTime(); // Saturday morning
    expect(limitResetShort(local(2026, 12, 6, 3, 0).toISOString(), now)).toBe("Sun 03:00");
    expect(limitResetShort(local(2026, 12, 9, 23, 0).toISOString(), now)).toBe("Wed 23:00");
    expect(limitResetShort(local(2026, 12, 12, 3, 0).toISOString(), now)).toBe("Sat 03:00");
  });

  it("gives an empty string for no or an unreadable time", () => {
    const now = local(2026, 12, 5, 9, 12).getTime();
    expect(limitResetShort(null, now)).toBe("");
    expect(limitResetShort("garbage", now)).toBe("");
  });
});
