import { describe, expect, it } from "vitest";
import type { SubscriptionUsage, UsageInfo, UsageWindow } from "@hive/shared";
import { suggestionWords, suggestSubscription } from "./subscriptionPick";

// Mon 7 Dec 2026 10:00 local.
const NOW = new Date(2026, 11, 7, 10, 0).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const min = (n: number) => new Date(NOW - n * 60_000).toISOString();

const week = (percent: number, resetsAt: string | null): UsageWindow => ({
  kind: "weekly_all",
  label: "Current week (all models)",
  percent,
  resetsAt,
  severity: "normal",
});
const session = (percent: number, resetsAt: string | null): UsageWindow => ({
  kind: "session",
  label: "Current session",
  percent,
  resetsAt,
  severity: "normal",
});
const sub = (organization: string, windows: UsageWindow[], readAt = min(2)): SubscriptionUsage => ({
  organization,
  subscriptionType: null,
  email: null,
  windows,
  readAt,
});
const usage = (signed: SubscriptionUsage | null, others: SubscriptionUsage[], extra: Partial<UsageInfo> = {}): UsageInfo => ({
  status: "ok",
  account: signed ? { organization: signed.organization, subscriptionType: null, email: null } : null,
  windows: signed?.windows ?? [],
  tips: null,
  readAt: signed?.readAt ?? null,
  error: null,
  nextReadAt: null,
  limit: null,
  others,
  ...extra,
});

// The spec's worked example: Corvus 70/4.7 days = 15, Phoenix 90/5 = 18, Lyra week used up until today 12:59.
const corvus = () => sub("FOSS (Corvus)", [session(10, at(7, 14)), week(30, at(12, 2, 59))], min(2));
const phoenix = () => sub("FOSS (Phoenix)", [session(96, at(7, 9)), week(10, at(12, 10))], min(1080));
const lyra = () => sub("FOSS (Lyra)", [session(10, at(7, 14)), week(100, at(7, 12, 59))], min(300));

describe("room per day", () => {
  it("is (100 - week %) over max(1, days to reset), rounded", () => {
    const s = suggestSubscription(usage(corvus(), [phoenix()]), NOW);
    expect(s?.kind).toBe("stay");
    if (s?.kind === "stay") {
      expect(s.named.perDay).toBe(15);
      expect(s.next?.perDay).toBe(18);
    }
  });

  it("counts a week reset since its read as 100 over 7 days", () => {
    const s = suggestSubscription(usage(corvus(), [sub("A", [week(90, at(7, 9))], min(600))]), NOW);
    // A: 100/7 = 14 against Corvus 15.
    expect(s?.kind === "stay" && s.next).toMatchObject({ organization: "A", perDay: 14, room: 100, week: { kind: "since-read" } });
  });

  it("counts a week with no reset time as its percent over 7 days", () => {
    const s = suggestSubscription(usage(corvus(), [sub("A", [week(30, null)])]), NOW);
    expect(s?.kind === "stay" && s.next).toMatchObject({ perDay: 10, room: 70, week: { kind: "unknown" } });
  });

  it("floors the days at 1: 5% with 2 hours left is 5% a day", () => {
    const s = suggestSubscription(usage(sub("Own", [week(95, at(7, 12))]), [sub("A", [week(95, at(7, 12))])]), NOW);
    expect(s?.kind === "stay" && s.named.perDay).toBe(5);
  });
});

describe("room", () => {
  const own = (windows: UsageWindow[]) => sub("Own", windows);
  const ok = sub("Ok", [week(50, at(12, 10))]);

  it("a session at 80% or more has none, unless its reset passed since the read", () => {
    expect(suggestSubscription(usage(own([session(80, at(7, 14)), week(10, at(12, 10))]), [ok]), NOW)?.kind).toBe("switch");
    expect(suggestSubscription(usage(own([session(79, at(7, 14)), week(10, at(12, 10))]), [ok]), NOW)?.kind).toBe("stay");
    const old = sub("Own", [session(96, at(7, 9)), week(10, at(12, 10))], min(600));
    expect(suggestSubscription(usage(old, [ok]), NOW)?.kind).toBe("stay");
  });

  it("no session window counts as free", () => {
    expect(suggestSubscription(usage(own([week(10, at(12, 10))]), [ok]), NOW)?.kind).toBe("stay");
  });

  it("a used-up week has none", () => {
    expect(suggestSubscription(usage(own([week(100, at(12, 10))]), [ok]), NOW)).toMatchObject({ kind: "switch", why: { full: { by: "week" } } });
  });

  it("the hold takes room from the signed-in entry only, and is ignored without an account", () => {
    const limit = { name: "weekly Opus limit", resetsAt: at(7, 14), waiting: 1 };
    const held = suggestSubscription(usage(own([session(5, at(7, 14)), week(10, at(12, 10))]), [ok], { limit }), NOW);
    expect(held).toMatchObject({ kind: "switch", named: { organization: "Ok" }, why: { by: "full", full: { by: "limit", name: "weekly Opus limit" } } });
    const noAccount = suggestSubscription(usage(null, [ok, sub("Ok2", [week(60, at(12, 10))])], { limit }), NOW);
    expect(noAccount?.kind).toBe("best");
  });
});

describe("when nothing is shown", () => {
  it("is null while reading", () => {
    expect(suggestSubscription(usage(corvus(), [phoenix()], { status: "reading" }), NOW)).toBeNull();
  });

  it("is null with fewer than two entries with a weekly_all window", () => {
    expect(suggestSubscription(usage(corvus(), [sub("A", [session(1, null)])]), NOW)).toBeNull();
    expect(suggestSubscription(usage(sub("Own", [session(1, null)]), [sub("A", [week(1, at(12, 10))])]), NOW)).toBeNull();
    expect(suggestSubscription(usage(corvus(), []), NOW)).toBeNull();
  });
});

describe("the pick", () => {
  // Own at P% used resetting in exactly 5 days from 10:00 gives (100 - P)/5 a day.
  const reset = at(12, 10);
  const own = (percent: number) => sub("Own", [week(percent, reset)]);
  const other = (name: string, percent: number) => sub(name, [week(percent, reset)]);

  it("stays at 15 against 18, naming the next best", () => {
    const s = suggestSubscription(usage(own(25), [other("A", 10)]), NOW);
    expect(s).toMatchObject({ kind: "stay", next: { organization: "A", perDay: 18 } });
  });

  it("switches by pace at 21 and at 20 against 15", () => {
    // 84 / 4 days = 21.
    const a21 = sub("A", [week(16, at(11, 10))]);
    expect(suggestSubscription(usage(own(25), [a21]), NOW)).toMatchObject({
      kind: "switch",
      named: { organization: "A", perDay: 21 },
      why: { by: "pace", signedIn: { perDay: 15 } },
    });
    const s = suggestSubscription(usage(own(25), [other("A", 0)]), NOW);
    expect(s).toMatchObject({ kind: "switch", named: { organization: "A", perDay: 20 }, why: { by: "pace", signedIn: { perDay: 15 } } });
  });

  it("compares rounded numbers: 14.6 against 19.4 stays", () => {
    // 14.6 -> 15 and 19.4 -> 19.
    const s = suggestSubscription(usage(own(27), [other("A", 3)]), NOW);
    expect(s).toMatchObject({ kind: "stay", named: { perDay: 15 }, next: { perDay: 19 } });
  });

  it("a tie goes to the first in others order", () => {
    const s = suggestSubscription(usage(own(75), [other("B", 0), other("A", 0)]), NOW);
    expect(s).toMatchObject({ kind: "switch", named: { organization: "B" } });
  });

  it("ignores an others entry that duplicates the signed-in organization", () => {
    expect(suggestSubscription(usage(own(25), [other("Own", 0)]), NOW)).toBeNull();
  });

  it("signed-in session 85% is full by session; week used up is full by week", () => {
    const o = sub("Own", [session(85, at(7, 14)), week(10, reset)]);
    expect(suggestSubscription(usage(o, [other("A", 10)]), NOW)).toMatchObject({
      kind: "switch",
      why: { by: "full", organization: "Own", full: { by: "session", percent: 85 } },
    });
    expect(suggestSubscription(usage(other("Own", 100), [other("A", 10)]), NOW)).toMatchObject({ why: { full: { by: "week" } } });
  });

  it("a held signed-in entry with a low session never stays", () => {
    const limit = { name: "weekly Opus limit", resetsAt: null, waiting: 0 };
    const o = sub("Own", [session(5, at(7, 14)), week(0, reset)]);
    const s = suggestSubscription(usage(o, [other("A", 90)], { limit }), NOW);
    expect(s?.kind).toBe("switch");
  });

  it("no account is best right now", () => {
    expect(suggestSubscription(usage(null, [other("A", 10), other("B", 50)]), NOW)).toMatchObject({ kind: "best", named: { organization: "A" } });
  });

  it("account without a weekly_all window switches with no usage", () => {
    const u = usage(sub("Own", [session(1, null)]), [other("A", 10), other("B", 50)]);
    expect(suggestSubscription(u, NOW)).toMatchObject({ kind: "switch", why: { by: "full", organization: "Own", full: { by: "no-usage" } } });
  });
});

describe("none", () => {
  const full = (name: string, sessionReset: string | null, weekReset: string | null = at(12, 10), sessionPercent = 85) =>
    sub(name, [session(sessionPercent, sessionReset), week(10, weekReset)]);

  it("names the entry whose latest needed reset comes first", () => {
    const u = usage(full("Own", at(7, 14)), [full("A", at(7, 12)), full("B", at(7, 13))]);
    expect(suggestSubscription(u, NOW)).toMatchObject({ kind: "none", first: { organization: "A", freeAt: at(7, 12) } });
  });

  it("uses the later of the session's and the used-up week's reset", () => {
    const a = sub("A", [session(85, at(7, 11)), week(100, at(7, 15))]);
    const b = full("B", at(7, 13));
    const u = usage(sub("Own", [session(90, at(7, 14)), week(10, at(12, 10))]), [a, b]);
    expect(suggestSubscription(u, NOW)).toMatchObject({ first: { organization: "B" } });
  });

  it("adds the hold's reset for a held signed-in entry", () => {
    const limit = { name: "weekly Opus limit", resetsAt: at(7, 16), waiting: 0 };
    const own = sub("Own", [session(5, at(7, 14)), week(10, at(12, 10))]);
    const u = usage(own, [full("A", at(7, 13))], { limit });
    expect(suggestSubscription(u, NOW)).toMatchObject({ kind: "none", first: { organization: "A" } });
    expect(suggestSubscription(usage(own, [full("A", at(7, 18))], { limit }), NOW)).toMatchObject({ first: { organization: "Own", freeAt: at(7, 16) } });
  });

  it("skips entries with an unknown needed reset, and reports no known time", () => {
    const u = usage(full("Own", null), [full("A", at(7, 13))]);
    expect(suggestSubscription(u, NOW)).toMatchObject({ first: { organization: "A" } });
    expect(suggestSubscription(usage(full("Own", null), [full("A", null)]), NOW)).toMatchObject({ kind: "none", first: null });
  });
});

describe("suggestionWords", () => {
  const words = (u: UsageInfo) => {
    const s = suggestSubscription(u, NOW);
    if (!s) throw new Error("no suggestion");
    return suggestionWords(s, NOW);
  };

  it("the stay row, with the age line", () => {
    expect(words(usage(corvus(), [phoenix(), lyra()]))).toEqual({
      headline: "Stay on FOSS (Corvus)",
      reason: "70% of the week left, resets Sat 02:59 · 15% a day. Next best: FOSS (Phoenix), 18% a day.",
      age: "Read 2 min ago to 18 h ago.",
    });
  });

  it("the switch by pace row", () => {
    const c = sub("FOSS (Corvus)", [session(10, at(7, 14)), week(40, at(12, 10))]); // 12% a day
    expect(words(usage(c, [phoenix()]))).toMatchObject({
      headline: "Switch to FOSS (Phoenix)",
      reason: "90% of the week left, resets Sat 10:00 · 18% a day. FOSS (Corvus), signed in: 12% a day.",
    });
  });

  it("the signed-in full rows", () => {
    const c = sub("FOSS (Corvus)", [session(85, at(7, 14)), week(30, at(12, 2, 59))]);
    expect(words(usage(c, [phoenix()]))).toMatchObject({
      headline: "Switch to FOSS (Phoenix)",
      reason: "FOSS (Corvus)'s session is 85% used. FOSS (Phoenix): 90% of the week left, resets Sat 10:00 · 18% a day.",
    });
    expect(words(usage(sub("FOSS (Corvus)", [week(100, at(12, 2, 59))]), [phoenix()])).reason).toMatch(/^FOSS \(Corvus\)'s week is used up\. /);
    const limit = { name: "weekly Opus limit", resetsAt: null, waiting: 0 };
    expect(words(usage(corvus(), [phoenix()], { limit })).reason).toMatch(/^FOSS \(Corvus\) hit its weekly Opus limit\. /);
    expect(words(usage(sub("FOSS (Corvus)", []), [phoenix(), lyra(), sub("X", [week(50, at(12, 10))])])).reason).toMatch(
      /^No usage is known for FOSS \(Corvus\)\. /,
    );
  });

  it("the best row", () => {
    expect(words(usage(null, [phoenix(), lyra()]))).toMatchObject({
      headline: "Best right now: FOSS (Phoenix)",
      reason: "The hive doesn't know which subscription is signed in. 90% of the week left, resets Sat 10:00 · 18% a day.",
    });
  });

  it("the none rows: same day, another day, unknown", () => {
    const l = sub("FOSS (Lyra)", [week(100, at(7, 12, 59))]);
    const l2 = sub("FOSS (Lyra2)", [week(100, at(7, 12, 59))]);
    expect(words(usage(l2, [l]))).toMatchObject({
      headline: "No subscription has room right now",
      reason: "FOSS (Lyra2) frees up first, today at 12:59.",
    });
    const sat = sub("FOSS (Lyra)", [week(100, at(12, 10))]);
    expect(words(usage(sat, [sub("B", [week(100, at(12, 11))])])).reason).toBe("FOSS (Lyra) frees up first, Sat at 10:00.");
    expect(words(usage(sub("A", [week(100, null)]), [sub("B", [week(100, null)])])).reason).toBe("The hive doesn't know when any of them frees up.");
  });

  it("the no-other-candidate stay", () => {
    expect(words(usage(corvus(), [lyra()])).reason).toBe("70% of the week left, resets Sat 02:59 · 15% a day. No other subscription has room.");
  });

  it("reset since read and unknown reset time", () => {
    const a = sub("A", [week(30, at(7, 9))], min(600));
    const b = sub("B", [week(30, null)]);
    expect(words(usage(null, [a, sub("Z", [week(100, null)])])).reason).toContain("100% of the week left, reset since its last read · 14% a day.");
    expect(words(usage(null, [b, sub("Z", [week(100, null)])])).reason).toContain("70% of the week left, reset time unknown · 10% a day.");
  });

  it("the age line when both ends read the same", () => {
    const a = sub("A", [week(50, at(12, 10))], min(2));
    const b = sub("B", [week(40, at(12, 10))], min(2));
    expect(words(usage(a, [b])).age).toBe("Read 2 min ago.");
  });
});
