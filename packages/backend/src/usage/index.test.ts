import type { HiveEvent, UsageInfo } from "@hive/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HiveDb } from "../db";
import { EventHub } from "../events";
import type { RunningTurn, SessionRunner, TurnHandlers, TurnOutcome, TurnRequest } from "../sessions/types";
import { FakeRunner, FakeUsageSource, okUsageRead } from "../testing";
import { NO_PLAN_USAGE } from "./classify";
import fixture from "./fixtures/usage.json";
import {
  refreshUsageAfterTurns, USAGE_LIMIT_REFRESH_MS, USAGE_REFRESH_MS, USAGE_RETRY_MS, USAGE_TURN_THROTTLE_MS, UsageService,
} from "./index";
import { LimitHold, type LiftReason } from "./limitHold";

const T0 = new Date("2026-11-29T05:00:00.000Z").getTime();
const failure = { kind: "error", message: "getaddrinfo ENOTFOUND claude.ai" } as const;
const empty = { kind: "done", resultSubtype: "success", report: null, text: "" } as const;

/** Let promise callbacks run (fake timers fake setImmediate, so `settle()` from testing.ts would hang). */
async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function setup() {
  const source = new FakeUsageSource();
  const hub = new EventHub();
  const events: UsageInfo[] = [];
  hub.subscribe((e: HiveEvent) => {
    if (e.type === "usage.updated") events.push(e.usage);
  });
  const usage = new UsageService({ source, hub });
  return { source, hub, events, usage };
}

describe("UsageService (docs/specs/2026-11-29-usage-status.md, The service)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setImmediate", "Date"] });
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it("starts as reading, reads at once on start(), and emits usage.updated with ok when the read ends", async () => {
    const { source, events, usage } = setup();
    expect(usage.info()).toEqual({ status: "reading", windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null });
    source.reads.push(okUsageRead(16, 2, fixture.text));
    usage.start();
    expect(source.calls).toBe(1);
    expect(usage.info().status).toBe("reading");
    await flush();
    expect(events).toHaveLength(1);
    const info = usage.info();
    expect(events[0]).toEqual(info);
    expect(info.status).toBe("ok");
    expect(info.windows.map((w) => [w.kind, w.label, w.percent])).toEqual([
      ["session", "Current session", 16],
      ["weekly_all", "Current week (all models)", 2],
    ]);
    expect(info.tips?.kind === "parsed" && info.tips.periods.map((p) => p.name)).toEqual(["Last 24h", "Last 7d"]);
    expect(info.readAt).toBe(new Date(T0).toISOString());
    expect(info.error).toBeNull();
    usage.stop();
  });

  it("runs one read at a time: a second read() joins the one in flight", async () => {
    const { source, events, usage } = setup();
    source.held = true;
    const a = usage.read();
    const b = usage.read();
    expect(a).toBe(b);
    expect(source.calls).toBe(1);
    source.release();
    await a;
    expect(events).toHaveLength(1);
    // Once it ended, the next read() is a new one.
    source.held = false;
    await usage.read();
    expect(source.calls).toBe(2);
  });

  it("reads every 5 minutes, and nextReadAt says when", async () => {
    const { source, usage } = setup();
    usage.start();
    await flush();
    expect(usage.info().nextReadAt).toBe(new Date(T0 + USAGE_REFRESH_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_REFRESH_MS - 1);
    expect(source.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(source.calls).toBe(2);
    await flush();
    expect(usage.info().nextReadAt).toBe(new Date(T0 + 2 * USAGE_REFRESH_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_REFRESH_MS);
    expect(source.calls).toBe(3);
    usage.stop();
  });

  it("retries a failed read once after 30 s, then waits for the 5-minute tick", async () => {
    const { source, events, usage } = setup();
    source.reads.push(okUsageRead(), failure, failure, failure);
    usage.start();
    await flush();
    await vi.advanceTimersByTimeAsync(USAGE_REFRESH_MS);
    expect(source.calls).toBe(2);
    await flush();
    expect(usage.info().status).toBe("failed");
    const failedAt = Date.now();
    expect(usage.info().nextReadAt).toBe(new Date(failedAt + USAGE_RETRY_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_RETRY_MS);
    expect(source.calls).toBe(3);
    await flush();
    // The retry failed too: the next try is 5 minutes away, not another 30 s.
    expect(usage.info().nextReadAt).toBe(new Date(failedAt + USAGE_RETRY_MS + USAGE_REFRESH_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_REFRESH_MS - 1);
    expect(source.calls).toBe(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(source.calls).toBe(4);
    // Every read, failed or not, went out as an event.
    await flush();
    expect(events.map((e) => e.status)).toEqual(["ok", "failed", "failed", "failed"]);
    usage.stop();
  });

  it("retries a first read that fails at startup after 30 s", async () => {
    const { source, usage } = setup();
    source.reads.push(failure);
    usage.start();
    await flush();
    expect(usage.info()).toMatchObject({ status: "failed", windows: [], tips: null, readAt: null, error: failure.message });
    await vi.advanceTimersByTimeAsync(USAGE_RETRY_MS);
    expect(source.calls).toBe(2);
    await flush();
    expect(usage.info().status).toBe("ok");
    usage.stop();
  });

  it("keeps the last good windows, tips and readAt when a read fails, and replaces them on the next ok", async () => {
    const { source, usage } = setup();
    source.reads.push(okUsageRead(16, 2, fixture.text), failure, okUsageRead(30, 4));
    await usage.read();
    const good = usage.info();
    vi.setSystemTime(T0 + 41 * 60_000);
    await usage.read();
    const failed = usage.info();
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe(failure.message);
    expect(failed.windows).toEqual(good.windows);
    expect(failed.tips).toEqual(good.tips);
    expect(failed.readAt).toBe(good.readAt);
    await usage.read();
    const next = usage.info();
    expect(next.status).toBe("ok");
    expect(next.error).toBeNull();
    expect(next.windows.map((w) => w.percent)).toEqual([30, 4]);
    expect(next.tips).toEqual({ kind: "parsed", note: null, periods: [] });
    expect(next.readAt).toBe(new Date(T0 + 41 * 60_000).toISOString());
  });

  it("is no-limits for a read without rows before any ok, and failed after one", async () => {
    const { source, usage } = setup();
    source.reads.push(empty, okUsageRead(), empty);
    await usage.read();
    expect(usage.info()).toMatchObject({ status: "no-limits", windows: [], error: null });
    expect(usage.info().tips).toEqual({ kind: "parsed", note: null, periods: [] });
    await usage.read();
    expect(usage.info().status).toBe("ok");
    await usage.read();
    expect(usage.info()).toMatchObject({ status: "failed", error: NO_PLAN_USAGE });
    expect(usage.info().windows).toHaveLength(2);
  });

  it("keeps the last outcome's status while a later read runs", async () => {
    const { source, usage } = setup();
    await usage.read();
    source.held = true;
    const later = usage.read();
    expect(usage.info().status).toBe("ok");
    source.release();
    await later;
  });

  it("reads at once after a turn when no read started in the last minute", async () => {
    const { source, usage } = setup();
    usage.start();
    await flush();
    vi.setSystemTime(T0 + USAGE_TURN_THROTTLE_MS);
    usage.afterTurn();
    expect(source.calls).toBe(2);
    usage.stop();
  });

  it("reads once, a minute after the last read started, for a burst of turn ends", async () => {
    const { source, usage } = setup();
    usage.start();
    await flush();
    await vi.advanceTimersByTimeAsync(20_000);
    usage.afterTurn();
    usage.afterTurn();
    expect(source.calls).toBe(1);
    expect(usage.info().nextReadAt).toBe(new Date(T0 + USAGE_TURN_THROTTLE_MS).toISOString());
    await vi.advanceTimersByTimeAsync(30_000);
    usage.afterTurn();
    expect(source.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(source.calls).toBe(2);
    await flush();
    // That read stands in for the 5-minute one: the next is 5 minutes after it.
    expect(usage.info().nextReadAt).toBe(new Date(T0 + USAGE_TURN_THROTTLE_MS + USAGE_REFRESH_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_REFRESH_MS);
    expect(source.calls).toBe(3);
    usage.stop();
  });

  it("doesn't put off a sooner retry for a turn end", async () => {
    const { source, usage } = setup();
    source.reads.push(failure);
    usage.start();
    await flush();
    usage.afterTurn();
    expect(usage.info().nextReadAt).toBe(new Date(T0 + USAGE_RETRY_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_RETRY_MS);
    expect(source.calls).toBe(2);
    usage.stop();
  });

  it("reads a minute after the last start for a turn that ends while a read runs", async () => {
    const { source, usage } = setup();
    source.held = true;
    usage.start();
    usage.afterTurn();
    expect(source.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(4_000);
    source.release();
    await flush();
    expect(usage.info().nextReadAt).toBe(new Date(T0 + USAGE_TURN_THROTTLE_MS).toISOString());
    source.held = false;
    await vi.advanceTimersByTimeAsync(USAGE_TURN_THROTTLE_MS - 4_000);
    expect(source.calls).toBe(2);
    usage.stop();
  });

  it("reads nothing more once stopped, and a turn end before start() reads nothing", async () => {
    const { source, usage } = setup();
    usage.afterTurn();
    expect(source.calls).toBe(0);
    usage.start();
    await flush();
    usage.stop();
    await vi.advanceTimersByTimeAsync(2 * USAGE_REFRESH_MS);
    usage.afterTurn();
    expect(source.calls).toBe(1);
  });

  it("treats a source that throws as a failed read", async () => {
    const { source, usage } = setup();
    source.read = async () => {
      throw new Error("spawn ENOENT");
    };
    await usage.read();
    expect(usage.info()).toMatchObject({ status: "failed", error: "spawn ENOENT" });
  });
});

// docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, The limit hold: usage reads.
describe("UsageService with the limit hold", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setImmediate", "Date"] });
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  function withHold() {
    const source = new FakeUsageSource();
    const hub = new EventHub();
    const events: UsageInfo[] = [];
    hub.subscribe((e: HiveEvent) => {
      if (e.type === "usage.updated") events.push(e.usage);
    });
    const hold = new LimitHold({ db: new HiveDb(":memory:") });
    const lifts: LiftReason[] = [];
    hold.onLift((reason) => lifts.push(reason));
    let waiting = 0;
    const usage = new UsageService({ source, hub, hold, waitingCount: () => waiting });
    return { source, events, hold, usage, lifts, setWaiting: (n: number) => (waiting = n) };
  }
  // okUsageRead's session window resets at 10:00 on the 29th.
  const RESET = "2026-11-29T10:00:00.000Z";

  it("reads every minute while the hold stands, and 5 minutes after it lifts", async () => {
    const { source, hold, usage, lifts } = withHold();
    usage.start();
    await flush();
    expect(source.calls).toBe(1);
    source.reads.push(okUsageRead(100), okUsageRead(100), okUsageRead(4));
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    expect(usage.info().nextReadAt).toBe(new Date(T0 + USAGE_LIMIT_REFRESH_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_LIMIT_REFRESH_MS);
    expect(source.calls).toBe(2);
    await flush();
    expect(lifts).toEqual([]);
    await vi.advanceTimersByTimeAsync(USAGE_LIMIT_REFRESH_MS);
    expect(source.calls).toBe(3);
    await flush();
    await vi.advanceTimersByTimeAsync(USAGE_LIMIT_REFRESH_MS);
    expect(source.calls).toBe(4);
    await flush();
    // That read found the window below 100%: the hold lifted, and the next read is 5 minutes away.
    expect(lifts).toEqual(["read"]);
    expect(usage.info().limit).toBeNull();
    const at = Date.now();
    expect(usage.info().nextReadAt).toBe(new Date(at + USAGE_REFRESH_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_REFRESH_MS - 1);
    expect(source.calls).toBe(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(source.calls).toBe(5);
    usage.stop();
  });

  it("puts the next read 5 minutes out when Retry all lifts the hold", async () => {
    const { source, hold, usage } = withHold();
    usage.start();
    await flush();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    hold.retryAll();
    expect(usage.info().nextReadAt).toBe(new Date(T0 + USAGE_REFRESH_MS).toISOString());
    await vi.advanceTimersByTimeAsync(USAGE_LIMIT_REFRESH_MS);
    expect(source.calls).toBe(1);
    usage.stop();
  });

  it("names the hold in info().limit with the waiting count, and sends usage.updated when either changes", async () => {
    const { events, hold, usage, setWaiting } = withHold();
    hold.hit({ type: "five_hour", resetsAt: RESET, cardId: "c1" });
    expect(events.at(-1)?.limit).toEqual({ name: "5-hour limit", resetsAt: RESET, waiting: 0 });
    setWaiting(2);
    hold.countChanged();
    expect(events.at(-1)?.limit).toEqual({ name: "5-hour limit", resetsAt: RESET, waiting: 2 });
    expect(usage.info().limit?.waiting).toBe(2);
    hold.retryAll();
    expect(events.at(-1)?.limit).toBeNull();
  });
});

describe("refreshUsageAfterTurns", () => {
  const request = { role: { name: "developer" } } as TurnRequest;
  const handlers = {} as TurnHandlers;

  it("passes start() through to the runner and calls afterTurn when the turn's done settles", async () => {
    const runner = new FakeRunner();
    const afterTurn = vi.fn();
    const wrapped = refreshUsageAfterTurns(runner, { afterTurn });
    const turn = wrapped.start(request, handlers);
    expect(turn).toBe(runner.last);
    expect(runner.last.request).toBe(request);
    expect(afterTurn).not.toHaveBeenCalled();
    await runner.last.end({ kind: "error", message: "boom" });
    expect(afterTurn).toHaveBeenCalledTimes(1);
  });

  it("calls afterTurn when the turn's done rejects, and leaves the rejection to the caller", async () => {
    let reject!: (err: Error) => void;
    const done = new Promise<TurnOutcome>((_, r) => (reject = r));
    const turn: RunningTurn = { push: () => true, interrupt: async () => {}, done };
    const runner: SessionRunner = { start: () => turn };
    const afterTurn = vi.fn();
    const wrapped = refreshUsageAfterTurns(runner, { afterTurn });
    expect(wrapped.start(request, handlers)).toBe(turn);
    reject(new Error("crashed"));
    await expect(turn.done).rejects.toThrow("crashed");
    await flush();
    expect(afterTurn).toHaveBeenCalledTimes(1);
  });
});
