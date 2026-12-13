import type { UsageWindow } from "@hive/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HiveDb } from "../db";
import {
  LIMIT_RESET_GRACE_MS, LIMIT_SETTING, LIMIT_UNKNOWN_READ_MS, LimitHold, matchingWindow, type LiftReason,
} from "./limitHold";

// docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, The limit hold.
const T0 = Date.parse("2026-11-30T13:38:00.000Z");
const RESET = "2026-11-30T14:50:00.000Z";
const LATER = "2026-12-06T02:00:00.000Z";

const window = (kind: string, percent: number, resetsAt: string | null, label = kind): UsageWindow =>
  ({ kind, label, percent, resetsAt, severity: "normal" });

function setup(db = new HiveDb(":memory:")) {
  const hold = new LimitHold({ db });
  const lifts: LiftReason[] = [];
  let changes = 0;
  hold.onLift((reason) => lifts.push(reason));
  hold.onChange(() => changes++);
  return { db, hold, lifts, changes: () => changes };
}

describe("LimitHold", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it("matches each limit with its /usage window", () => {
    const windows = [
      window("session", 100, RESET), window("weekly_all", 40, LATER),
      window("weekly_scoped", 10, LATER, "Current week (Sonnet)"), window("weekly_scoped", 20, LATER, "Current week (Opus)"),
    ];
    expect(matchingWindow("five_hour", windows)?.kind).toBe("session");
    expect(matchingWindow("seven_day", windows)?.kind).toBe("weekly_all");
    expect(matchingWindow("seven_day_sonnet", windows)?.percent).toBe(10);
    expect(matchingWindow("seven_day_opus", windows)?.percent).toBe(20);
    expect(matchingWindow("overage", windows)).toBeUndefined();
  });

  it("is set by a hit, stored, and named for the header with the waiting count", () => {
    const { db, hold, changes } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    expect(hold.standing()).toMatchObject({ type: "five_hour", resetsAt: RESET, readLifts: true, firstCardId: "c1" });
    expect(hold.info(3)).toEqual({ name: "5-hour limit", resetsAt: RESET, waiting: 3 });
    expect(db.getSetting(LIMIT_SETTING)).toMatchObject({ hold: { type: "five_hour" }, notified: { type: "five_hour", resetsAt: RESET } });
    expect(changes()).toBe(1);
  });

  it("keeps whichever limit resets later", () => {
    const { hold } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c2" });
    expect(hold.standing()).toMatchObject({ type: "seven_day", resetsAt: LATER, firstCardId: "c1" });
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c3" });
    expect(hold.standing()).toMatchObject({ type: "seven_day", resetsAt: LATER });
  });

  it("takes a missing reset from the last read's matching window", () => {
    const { hold } = setup();
    hold.read([window("session", 100, RESET)]);
    hold.hit({ type: "five_hour", resetsAt: null, cardId: "c1" });
    expect(hold.standing()?.resetsAt).toBe(RESET);
  });

  it("lifts at the reset plus 30 s", () => {
    const { hold, lifts } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    vi.advanceTimersByTime(Date.parse(RESET) - T0 + LIMIT_RESET_GRACE_MS - 1);
    expect(lifts).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(lifts).toEqual(["timer"]);
    expect(hold.standing()).toBeNull();
  });

  it("is lifted by a read below 100%, or whose reset moved by more than a minute", () => {
    const { hold, lifts } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    hold.read([window("session", 100, "2026-11-30T14:50:40.000Z")]);
    expect(lifts).toEqual([]);
    hold.read([window("session", 3, RESET)]);
    expect(lifts).toEqual(["read"]);

    const other = setup();
    other.hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c1" });
    other.hold.read([window("weekly_all", 100, "2026-12-07T02:00:00.000Z")]);
    expect(other.lifts).toEqual(["read"]);
  });

  it("lifts by read only once per reset: the same limit hit again holds until the timer or Retry all", () => {
    const { hold, lifts } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    hold.read([window("session", 99, RESET)]);
    expect(lifts).toEqual(["read"]);
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    expect(hold.standing()?.readLifts).toBe(false);
    hold.read([window("session", 99, RESET)]);
    expect(lifts).toEqual(["read"]);
    hold.retryAll();
    expect(lifts).toEqual(["read", "retry-all"]);
    expect(hold.standing()).toBeNull();
  });

  // docs/changelog/2026-12-13-read-of-another-window-lifts-the-limit-hold.md
  it("after the same limit is hit again, still lifts on a read of another window, once per window", () => {
    const { hold, lifts } = setup();
    const OTHER = "2026-12-01T02:00:00.000Z";
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c1" });
    hold.read([window("weekly_all", 99, LATER)]);
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c1" });
    expect(hold.standing()?.readLifts).toBe(false);
    // Another account, even one at its own limit: its week resets at another time.
    hold.read([window("weekly_all", 100, OTHER)]);
    expect(lifts).toEqual(["read", "read"]);
    // The cards hit the first account's limit again: that same other window doesn't lift it twice.
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c1" });
    expect(hold.standing()?.readLifts).toBe(false);
    hold.read([window("weekly_all", 0, OTHER)]);
    expect(lifts).toEqual(["read", "read"]);
    // A third window does.
    hold.read([window("weekly_all", 0, "2026-12-07T02:00:00.000Z")]);
    expect(lifts).toEqual(["read", "read", "read"]);
  });

  it("after a switch to an account at its own limit, holds for that account's reset and lifts there", () => {
    const { hold, lifts } = setup();
    const SOONER = "2026-11-30T20:00:00.000Z";
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c1" });
    hold.read([window("weekly_all", 99, LATER)]);
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c1" });
    hold.read([window("weekly_all", 100, SOONER)]);
    expect(lifts).toEqual(["read", "read"]);
    hold.hit({ type: "seven_day", resetsAt: SOONER, cardId: "c1" });
    expect(hold.standing()).toMatchObject({ resetsAt: SOONER, readLifts: true });
    vi.advanceTimersByTime(Date.parse(SOONER) - T0 + LIMIT_RESET_GRACE_MS);
    expect(lifts).toEqual(["read", "read", "timer"]);
  });

  it("lifts a stored hold whose read lift kept no window, on a read of another account", () => {
    const db = new HiveDb(":memory:");
    db.setSetting(LIMIT_SETTING, {
      hold: {
        type: "seven_day", resetsAt: LATER, since: new Date(T0 - 4_000).toISOString(), readLifts: false, lastReadLift: null,
        firstCardId: "c1", notice: null,
      },
      notified: { type: "seven_day", resetsAt: LATER },
      readLift: { type: "seven_day", resetsAt: LATER, at: new Date(T0 - 8_000).toISOString() },
    });
    const { hold, lifts } = setup(db);
    hold.start();
    hold.read([window("weekly_all", 100, LATER)]);
    expect(lifts).toEqual([]);
    const OTHER = "2026-12-13T02:00:00.000Z";
    hold.read([window("weekly_all", 0, OTHER)]);
    expect(lifts).toEqual(["read"]);
    expect(db.getSetting(LIMIT_SETTING)).toMatchObject({
      hold: null, readLift: { type: "seven_day", resetsAt: LATER, window: OTHER },
    });
  });

  it("lifts a hold with no reset by read at most every 15 minutes, and arms its timer once a reset arrives", () => {
    const { hold, lifts } = setup();
    hold.hit({ type: "unknown", resetsAt: null, cardId: "c1" });
    hold.read([window("session", 50, null)]);
    expect(lifts).toEqual(["read"]);
    hold.hit({ type: "unknown", resetsAt: null, cardId: "c1" });
    expect(hold.standing()?.readLifts).toBe(true);
    vi.advanceTimersByTime(LIMIT_UNKNOWN_READ_MS - 1000);
    hold.read([window("session", 50, null)]);
    expect(lifts).toEqual(["read"]);
    vi.advanceTimersByTime(1000);
    hold.read([window("session", 50, null)]);
    expect(lifts).toEqual(["read", "read"]);

    // A later hit gives the reset: the timer is set.
    hold.hit({ type: "five_hour", resetsAt: null, cardId: "c1" });
    hold.read([window("session", 100, RESET)]);
    expect(hold.standing()).toMatchObject({ type: "five_hour", resetsAt: RESET });
    vi.advanceTimersByTime(Date.parse(RESET) - Date.now() + LIMIT_RESET_GRACE_MS);
    expect(lifts).toEqual(["read", "read", "timer"]);
  });

  it("offers one notice per limit and reset, kept through a lift and a restart, and dropped after its reset", () => {
    const db = new HiveDb(":memory:");
    const { hold } = setup(db);
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    expect(hold.notice()).toEqual({ key: `limit:five_hour@${RESET}`, type: "five_hour", resetsAt: RESET, firstCardId: "c1" });
    // Retry all too early: the cards hit the same limit again, and no second notice is offered.
    hold.retryAll();
    expect(hold.notice()).toBeNull();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c2" });
    expect(hold.standing()).not.toBeNull();
    expect(hold.notice()).toBeNull();

    // A restart keeps it.
    hold.stop();
    const again = setup(db);
    again.hold.start();
    expect(again.hold.standing()).toMatchObject({ type: "five_hour", resetsAt: RESET });
    again.hold.retryAll();
    again.hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c2" });
    expect(again.hold.notice()).toBeNull();
    again.hold.retryAll();

    // Once the reset has passed, it's dropped: the next hit notifies.
    vi.setSystemTime(Date.parse(RESET) + 1000);
    again.hold.hit({ type: "five_hour", resetsAt: "2026-11-30T19:50:00.000Z", cardId: "c3" });
    expect(again.hold.notice()?.key).toBe("limit:five_hour@2026-11-30T19:50:00.000Z");
  });

  it("keeps the notice's key when an unknown reset is filled in, and drops a no-reset notice after a good turn", () => {
    const { hold } = setup();
    hold.hit({ type: "five_hour", resetsAt: null, cardId: "c1" });
    expect(hold.notice()?.key).toBe("limit:five_hour@unknown");
    hold.read([window("session", 100, RESET)]);
    expect(hold.notice()?.key).toBe("limit:five_hour@unknown");
    hold.retryAll();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    expect(hold.notice()).toBeNull();
    hold.retryAll();

    const unknown = setup();
    unknown.hold.hit({ type: "unknown", resetsAt: null, cardId: "c1" });
    unknown.hold.retryAll();
    unknown.hold.turnEndedWithoutLimit();
    unknown.hold.hit({ type: "unknown", resetsAt: null, cardId: "c1" });
    expect(unknown.hold.notice()?.key).toBe("limit:unknown@unknown");
  });

  it("re-arms at startup, and lifts a hold whose reset passed while the hive was down", () => {
    const db = new HiveDb(":memory:");
    const first = setup(db);
    first.hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    first.hold.stop();

    const second = setup(db);
    second.hold.start();
    expect(second.lifts).toEqual([]);
    vi.advanceTimersByTime(Date.parse(RESET) - T0 + LIMIT_RESET_GRACE_MS);
    expect(second.lifts).toEqual(["timer"]);

    const db2 = new HiveDb(":memory:");
    setup(db2).hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    vi.setSystemTime(Date.parse(RESET) + LIMIT_RESET_GRACE_MS + 1);
    const late = setup(db2);
    late.hold.start();
    expect(late.lifts).toEqual(["timer"]);
    expect(late.hold.standing()).toBeNull();
  });

  // docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, Every limit a turn hits sets the one hold, quietly.
  it("stands on a quiet hit, stored and armed, offering no notice; a hands-off hit of the same reset stays silent", () => {
    const { db, hold, lifts } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1", quiet: true });
    expect(hold.standing()).toMatchObject({ type: "five_hour", resetsAt: RESET, readLifts: true, notice: null });
    expect(hold.notice()).toBeNull();
    expect(db.getSetting(LIMIT_SETTING)).toMatchObject({ hold: { type: "five_hour" }, notified: { type: "five_hour", resetsAt: RESET } });
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c2" });
    expect(hold.notice()).toBeNull();
    // And after a lift, the same limit and reset hit by a hands-off turn still sends nothing.
    hold.retryAll();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c2" });
    expect(hold.notice()).toBeNull();
    hold.retryAll();
    lifts.length = 0;
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: null, quiet: true });
    vi.advanceTimersByTime(Date.parse(RESET) - T0 + LIMIT_RESET_GRACE_MS);
    expect(lifts).toEqual(["timer"]);
  });

  it("offers its notice for a hands-off hit of a later reset after a quiet hit", () => {
    const { hold } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: null, quiet: true });
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c2" });
    expect(hold.notice()).toEqual({ key: `limit:seven_day@${LATER}`, type: "seven_day", resetsAt: LATER, firstCardId: null });
  });

  it("moves a standing hold to a quiet hit's later reset and keeps the notice it offers", () => {
    const { db, hold } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    hold.hit({ type: "seven_day", resetsAt: LATER, cardId: "c2", quiet: true });
    expect(hold.standing()).toMatchObject({ type: "seven_day", resetsAt: LATER, readLifts: true });
    expect(hold.notice()?.key).toBe(`limit:five_hour@${RESET}`);
    expect(db.getSetting(LIMIT_SETTING)).toMatchObject({ notified: { type: "seven_day", resetsAt: LATER } });
    // An earlier reset doesn't move it.
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c3", quiet: true });
    expect(hold.standing()).toMatchObject({ type: "seven_day", resetsAt: LATER });
  });

  it("sets readLifts false on a quiet hit with the same reset after a read lift", () => {
    const { hold, lifts } = setup();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1", quiet: true });
    hold.read([window("session", 99, RESET)]);
    expect(lifts).toEqual(["read"]);
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1", quiet: true });
    expect(hold.standing()?.readLifts).toBe(false);
    hold.read([window("session", 99, RESET)]);
    expect(lifts).toEqual(["read"]);
  });

  it("carries the waiting cards on with Retry all even when no hold stands", () => {
    const { hold, lifts } = setup();
    hold.retryAll();
    expect(lifts).toEqual(["retry-all"]);
  });
});
