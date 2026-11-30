// The plan usage the hive holds (docs/specs/2026-11-29-usage-status.md, The service): read at startup, every 5 minutes
// and shortly after session turns end, one read at a time, held in memory and pushed as `usage.updated`. The last read
// isn't stored: a restart reads again in seconds, and old numbers must never come back looking current. While the limit
// hold stands, it reads every minute and hands each read to the hold, which may lift it
// (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, The limit hold).
import type { UsageInfo } from "@hive/shared";
import type { EventHub } from "../events";
import type { RunningTurn, SessionRunner, TurnHandlers, TurnRequest } from "../sessions/types";
import { classify, type UsageRead } from "./classify";
import type { LimitHold } from "./limitHold";
import type { UsageSource } from "./sdkUsage";

export { SdkUsageSource, type UsageSource } from "./sdkUsage";

/** A read every 5 minutes. */
export const USAGE_REFRESH_MS = 5 * 60_000;
/** A failed read is retried once after 30 s; if the retry fails too, the next try is the 5-minute tick. */
export const USAGE_RETRY_MS = 30_000;
/** Reads after turns: at most one a minute, counted from when the last read started. */
export const USAGE_TURN_THROTTLE_MS = 60_000;
/** A read every minute while the limit hold stands. */
export const USAGE_LIMIT_REFRESH_MS = 60_000;

export class UsageService {
  private state: UsageInfo = { status: "reading", windows: [], tips: null, readAt: null, error: null, nextReadAt: null, limit: null };
  private hadOk = false;
  private inFlight: Promise<UsageInfo> | null = null;
  private lastStart: number | null = null;
  /** The one timer for the next read, and when it's due. */
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerDue: number | null = null;
  /** A turn ended while the last read was too recent: a read at or after this time covers it. */
  private turnDue: number | null = null;
  private stopped = true;
  /** Inside apply(): the read's own usage.updated follows, so the hold's changes send none of their own. */
  private applying = false;
  /** Whether the hold stood at the last change, to tell a lift. */
  private held = false;

  constructor(
    private readonly deps: {
      source: UsageSource;
      hub: EventHub;
      /** The limit hold: every ok read goes to it, and its changes go out as usage.updated. */
      hold?: LimitHold;
      /** How many cards wait for the limit: the header's count. */
      waitingCount?: () => number;
    },
  ) {
    this.held = !!deps.hold?.standing();
    deps.hold?.onChange(() => this.holdChanged());
  }

  /** Start reading: the first read at once, then on the timer. */
  start(): void {
    this.stopped = false;
    void this.read();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimer();
  }

  /** The held state, answered at once, with the limit hold and how many cards wait for it. Starts no read. */
  info(): UsageInfo {
    const limit = this.deps.hold?.info(this.deps.waitingCount?.() ?? 0) ?? null;
    return { ...this.state, limit };
  }

  /** Read now, or join the read in flight. Resolves with the state once the read is applied. */
  read(): Promise<UsageInfo> {
    if (this.inFlight) return this.inFlight;
    this.clearTimer();
    this.lastStart = Date.now();
    // This read covers every turn that ended before it started.
    this.turnDue = null;
    const run = (async () => {
      let read: UsageRead;
      try {
        read = await this.deps.source.read();
      } catch (err) {
        read = { kind: "error", message: err instanceof Error ? err.message : String(err) };
      }
      this.applying = true;
      try {
        this.apply(read);
      } finally {
        this.applying = false;
      }
      this.inFlight = null;
      const info = this.info();
      this.deps.hub.emit({ type: "usage.updated", usage: info });
      return info;
    })();
    this.inFlight = run;
    return run;
  }

  /** A session turn ended: read at once, unless a read started in the last minute; then one read a minute after it. */
  afterTurn(): void {
    if (this.stopped) return;
    const due = this.lastStart === null ? 0 : this.lastStart + USAGE_TURN_THROTTLE_MS;
    if (!this.inFlight && Date.now() >= due) {
      void this.read();
      return;
    }
    this.turnDue = due;
    // While a read runs, its end schedules the next one with turnDue in mind.
    if (!this.inFlight) this.scheduleAt(due);
  }

  private apply(read: UsageRead): void {
    const before = this.state;
    const v = classify(read, this.hadOk);
    const now = Date.now();
    if (v.status === "ok") {
      this.hadOk = true;
      this.state = { status: "ok", windows: v.windows, tips: v.tips, readAt: new Date(now).toISOString(), error: null, nextReadAt: null, limit: null };
    } else if (v.status === "no-limits") {
      this.state = { status: "no-limits", windows: [], tips: v.tips, readAt: new Date(now).toISOString(), error: null, nextReadAt: null, limit: null };
    } else {
      // The last good read's windows, tips and time stay, greyed on the page.
      this.state = { ...before, status: "failed", error: v.error, nextReadAt: null };
    }
    // The hold may fill in its reset, or lift: the waiting cards carry on.
    if (v.status === "ok") this.deps.hold?.read(v.windows);
    if (this.stopped) return;
    // A failure right after a read that didn't fail is retried soon; a failed retry waits for the 5-minute tick.
    const retry = v.status === "failed" && before.status !== "failed";
    let next = now + (retry ? USAGE_RETRY_MS : this.refreshMs());
    if (this.turnDue !== null) next = Math.min(next, Math.max(this.turnDue, now));
    this.scheduleAt(next);
  }

  /** Every minute while the hold stands, every 5 minutes otherwise. */
  private refreshMs(): number {
    return this.deps.hold?.standing() ? Math.min(USAGE_LIMIT_REFRESH_MS, USAGE_REFRESH_MS) : USAGE_REFRESH_MS;
  }

  /**
   * The hold changed, or the count waiting for it: the page hears at once. A hold that appears brings the next read
   * within a minute; one that lifts puts it 5 minutes out again. A read in flight schedules the next itself.
   */
  private holdChanged(): void {
    const held = !!this.deps.hold?.standing();
    const lifted = this.held && !held;
    this.held = held;
    if (this.applying) return;
    if (!this.stopped && !this.inFlight) {
      const now = Date.now();
      if (held) this.scheduleAt(now + USAGE_LIMIT_REFRESH_MS);
      else if (lifted) {
        this.clearTimer();
        this.scheduleAt(this.turnDue !== null ? Math.max(this.turnDue, now) : now + USAGE_REFRESH_MS);
      }
    }
    this.deps.hub.emit({ type: "usage.updated", usage: this.info() });
  }

  /** Run the next read at `due`, unless the timer is already due sooner. */
  private scheduleAt(due: number): void {
    if (this.timerDue !== null && this.timerDue <= due) return;
    this.clearTimer();
    this.timerDue = due;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerDue = null;
      void this.read();
    }, Math.max(0, due - Date.now()));
    this.timer.unref?.();
    this.state = { ...this.state, nextReadAt: new Date(due).toISOString() };
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.timerDue = null;
  }
}

/**
 * The session runner, with a usage read after each turn ends. `Hive` and `ProjectChats` get this instead of the bare
 * runner, so neither changes. The trust probe and the usage read itself don't go through the runner.
 */
export function refreshUsageAfterTurns(runner: SessionRunner, usage: Pick<UsageService, "afterTurn">): SessionRunner {
  return {
    start(request: TurnRequest, handlers: TurnHandlers): RunningTurn {
      const turn = runner.start(request, handlers);
      const after = () => usage.afterTurn();
      turn.done.then(after, after);
      return turn;
    },
  };
}
