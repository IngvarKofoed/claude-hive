// The limit hold (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, The limit hold): one hive-wide record
// of the plan's usage limit a turn hit, when it resets, and whether a usage read may lift it. While it stands, hands-off
// turns wait instead of failing. It lifts at its reset plus 30 s, when a usage read shows the limit lifted, or on Retry
// all, and then every waiting card carries on. It's stored in the `usageLimit` setting, so a restart keeps it.
//
// The hold knows nothing of accounts: a read that shows another window than the hold's (another account, or a new
// week) lifts it even after its cards hit the same limit again, once per window
// (docs/changelog/2026-12-13-read-of-another-window-lifts-the-limit-hold.md).
import { limitWords, type UsageInfo, type UsageWindow } from "@hive/shared";
import type { HiveDb } from "../db";

/** The setting the hold lives in. */
export const LIMIT_SETTING = "usageLimit";
/** The hold lifts this long after the reset, so the server's window has turned before the cards carry on. */
export const LIMIT_RESET_GRACE_MS = 30_000;
/** A read whose window resets more than this far from the hold's is a new window, or another account. */
export const LIMIT_RESET_MOVED_MS = 60_000;
/** A hold with no reset time is lifted by a read at most this often. */
export const LIMIT_UNKNOWN_READ_MS = 15 * 60_000;

/** Why the hold lifted, which the carry-on line says. */
export type LiftReason = "timer" | "read" | "retry-all";

/** Runs `fn` after `ms`, and returns its cancel: setTimeout, or a test's own. */
export type Schedule = (ms: number, fn: () => void) => () => void;

export const realSchedule: Schedule = (ms, fn) => {
  const timer = setTimeout(fn, ms);
  timer.unref?.();
  return () => clearTimeout(timer);
};

/** A limit that stands. */
export interface Hold {
  /** Claude Code's `rateLimitType` ("five_hour", "seven_day", …), or "unknown". */
  type: string;
  /** ISO time it resets, or null when unknown. */
  resetsAt: string | null;
  /** When it was first set. */
  since: string;
  /**
   * Whether a read of the hold's own window may lift it: false once the cards a read carried on hit the same limit with
   * the same reset. A read of another window still lifts it, once per window.
   */
  readLifts: boolean;
  /** When a read last lifted a hold with no reset time (ISO), for the 15-minute rule. */
  lastReadLift: string | null;
  /** The card whose turn hit it first: the notification is named after it. */
  firstCardId: string | null;
  /** The notification key this hold offers while it stands, or null when it offers none. */
  notice: string | null;
}

/** What the `usageLimit` setting holds. */
interface Stored {
  hold: Hold | null;
  /** The limit last notified, kept after the hold lifts until its reset has passed, so a re-hit doesn't notify again. */
  notified: { type: string; resetsAt: string | null } | null;
  /**
   * The limit a read last lifted, when, and the reset of the window that read showed (missing from before it was kept):
   * the same reset hit again after it isn't lifted again by a read of its own window, or of that window.
   */
  readLift: { type: string; resetsAt: string | null; at: string; window?: string | null } | null;
}

const EMPTY: Stored = { hold: null, notified: null, readLift: null };

/** The `/usage` window a limit type reads from: five_hour ↔ session, seven_day ↔ weekly_all, a model's week ↔ its scoped row. */
export function matchingWindow(type: string, windows: readonly UsageWindow[]): UsageWindow | undefined {
  switch (type) {
    case "five_hour":
      return windows.find((w) => w.kind === "session");
    case "seven_day":
      return windows.find((w) => w.kind === "weekly_all");
    case "seven_day_opus":
    case "seven_day_sonnet": {
      // A scoped window names its model only in its label, made from the server's scope by windowLabel().
      const model = type === "seven_day_opus" ? "opus" : "sonnet";
      return windows.find((w) => w.kind === "weekly_scoped" && w.label.toLowerCase().includes(model));
    }
    default:
      return undefined;
  }
}

const time = (iso: string | null): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

const noticeKey = (type: string, resetsAt: string | null) => `limit:${type}@${resetsAt ?? "unknown"}`;

export class LimitHold {
  private state: Stored;
  private cancelTimer: (() => void) | null = null;
  private lifted: ((reason: LiftReason, hold: Hold | null) => void)[] = [];
  private changed: (() => void)[] = [];
  /** The last ok read's windows: a hit with no reset time takes it from them. */
  private windows: UsageWindow[] = [];

  constructor(private readonly deps: { db: HiveDb; timer?: Schedule; log?: (message: string) => void }) {
    const stored = deps.db.getSetting<Partial<Stored>>(LIMIT_SETTING);
    this.state = { ...EMPTY, ...(stored && typeof stored === "object" ? stored : {}) };
  }

  /**
   * Called with why, and the hold that lifted, each time the hold lifts (and on Retry all with no hold): the waiting
   * cards carry on.
   */
  onLift(listener: (reason: LiftReason, hold: Hold | null) => void): void {
    this.lifted.push(listener);
  }

  /** Called whenever the hold changes, or `changed()` says the waiting count did: usage.updated goes out. */
  onChange(listener: () => void): void {
    this.changed.push(listener);
  }

  /** The hive's waiting count changed: tell the listeners, so the header's count follows. */
  countChanged(): void {
    for (const listener of this.changed) listener();
  }

  /** At startup: the timer is set again, a hold whose reset has passed lifts at once, and a passed `notified` goes. */
  start(): void {
    this.dropPassedNotified();
    const hold = this.state.hold;
    if (!hold) return;
    const due = this.dueAt(hold);
    if (due !== null && due <= Date.now()) {
      this.lift("timer");
      return;
    }
    this.arm();
  }

  stop(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  /** The hold, while one stands. */
  standing(): Hold | null {
    return this.state.hold;
  }

  /**
   * A turn hit the limit. A hold already standing keeps whichever limit resets later; a reset it lacked is filled in. A
   * hit with no reset takes it from the last read's matching window.
   *
   * A `quiet` hit (a talk turn's, a setup's or a project chat's) records its limit as notified but offers no
   * notification, so a later hands-off hit of the same limit and reset is silent too
   * (docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, Every limit a turn hits sets the one hold, quietly).
   */
  hit(input: { type: string; resetsAt: string | null; cardId: string | null; quiet?: boolean }): void {
    this.dropPassedNotified();
    const resetsAt = input.resetsAt ?? matchingWindow(input.type, this.windows)?.resetsAt ?? null;
    const hold = this.state.hold;
    if (hold) {
      const known = time(hold.resetsAt);
      const next = time(resetsAt);
      if (known === null && next !== null && (hold.type === input.type || hold.type === "unknown")) {
        this.fillIn(input.type, resetsAt!);
      } else if (next !== null && known !== null && next > known) {
        const moved = { ...hold, type: input.type, resetsAt, readLifts: true };
        if (input.quiet) this.setQuietly(moved);
        else this.set(moved);
      }
      return;
    }
    const lastLift = this.state.readLift;
    const sameAsReadLift = !!lastLift && resetsAt !== null && lastLift.type === input.type && lastLift.resetsAt === resetsAt;
    const fresh: Hold = {
      type: input.type,
      resetsAt,
      since: new Date().toISOString(),
      readLifts: !sameAsReadLift,
      lastReadLift: resetsAt === null ? (lastLift?.at ?? null) : null,
      firstCardId: input.cardId,
      notice: null,
    };
    if (input.quiet) this.setQuietly(fresh);
    else this.set(fresh);
  }

  /**
   * A usage read finished well: it's kept for later hits, may fill in an unknown reset, and lifts the hold when its
   * matching window is below 100% or resets more than a minute from the hold's. A read lifts a given reset only once,
   * but a read of another window, which resets more than a minute from the hold's, still lifts it, once per window: the
   * account switched, or a new week began. A hold with no reset lifts at most once every 15 minutes.
   */
  read(windows: readonly UsageWindow[]): void {
    this.windows = [...windows];
    const hold = this.state.hold;
    if (!hold) return;
    let window = matchingWindow(hold.type, windows);
    if (hold.resetsAt === null && window?.resetsAt) {
      this.fillIn(hold.type, window.resetsAt);
      window = matchingWindow(hold.type, windows);
    }
    const current = this.state.hold!;
    if (current.resetsAt === null) {
      if (!current.readLifts) return;
      const last = time(current.lastReadLift);
      if (last !== null && Date.now() - last < LIMIT_UNKNOWN_READ_MS) return;
      // With the limit unknown, every window must be below 100%.
      const below = window ? window.percent < 100 : windows.length > 0 && windows.every((w) => w.percent < 100);
      if (below) this.lift("read", window?.resetsAt ?? null);
      return;
    }
    if (!window) return;
    const reset = time(window.resetsAt);
    /** Whether the read's window resets more than a minute from `iso`, or `iso` names no time. */
    const apart = (iso: string | null | undefined): boolean => {
      const other = time(iso ?? null);
      return reset !== null && (other === null || Math.abs(reset - other) > LIMIT_RESET_MOVED_MS);
    };
    const moved = apart(current.resetsAt);
    if (current.readLifts) {
      if (window.percent < 100 || moved) this.lift("read", window.resetsAt);
      return;
    }
    // The cards a read carried on hit this limit again. Only another window lifts it now, and not the one the last read
    // lift showed, so turns and reads that see different accounts can't start and fail every card every minute.
    if (moved && apart(this.state.readLift?.window)) this.lift("read", window.resetsAt);
  }

  /** Retry all: lift the hold whatever a read says, and carry every waiting card on. */
  retryAll(): void {
    this.lift("retry-all");
  }

  /** A hands-off turn ended without a limit failure: a `notified` with no reset time is done with. */
  turnEndedWithoutLimit(): void {
    if (this.state.notified && this.state.notified.resetsAt === null && !this.state.hold) {
      this.save({ ...this.state, notified: null });
    }
  }

  /** The hold as the page's header shows it, with how many cards wait for it; null while none stands. */
  info(waiting: number): UsageInfo["limit"] {
    const hold = this.state.hold;
    return hold ? { name: limitWords(hold.type), resetsAt: hold.resetsAt, waiting } : null;
  }

  /** The notification the hold offers while it stands: its key, and what names it. Null when it offers none. */
  notice(): { key: string; type: string; resetsAt: string | null; firstCardId: string | null } | null {
    const hold = this.state.hold;
    if (!hold?.notice) return null;
    return { key: hold.notice, type: hold.type, resetsAt: hold.resetsAt, firstCardId: hold.firstCardId };
  }

  // ---------- inside ----------

  /** Set the hold: it offers a notification when its limit isn't the one last notified. */
  private set(hold: Hold): void {
    let notified = this.state.notified;
    let notice = hold.notice;
    if (!notified || notified.type !== hold.type || notified.resetsAt !== hold.resetsAt) {
      notified = { type: hold.type, resetsAt: hold.resetsAt };
      notice = noticeKey(hold.type, hold.resetsAt);
    }
    this.save({ ...this.state, hold: { ...hold, notice }, notified });
    this.arm();
  }

  /**
   * Set the hold from a quiet hit: its limit counts as notified, and the notification it already offers (none for a new
   * hold) stays as it was.
   */
  private setQuietly(hold: Hold): void {
    this.save({ ...this.state, hold, notified: { type: hold.type, resetsAt: hold.resetsAt } });
    this.arm();
  }

  /** An unknown reset is now known: the timer is set, and the notification already offered stays the same one. */
  private fillIn(type: string, resetsAt: string): void {
    const hold = this.state.hold!;
    const notified = this.state.notified;
    const same = notified && notified.resetsAt === null && (notified.type === hold.type || notified.type === type);
    this.save({
      ...this.state,
      hold: { ...hold, type: hold.type === "unknown" ? type : hold.type, resetsAt, readLifts: true },
      notified: same ? { type: hold.type === "unknown" ? type : hold.type, resetsAt } : notified,
    });
    this.arm();
  }

  /** Lift the hold. A read's lift is kept in `readLift`, with the reset of the window the read showed. */
  private lift(reason: LiftReason, window: string | null = null): void {
    const hold = this.state.hold;
    this.stop();
    if (hold) {
      const readLift = reason === "read"
        ? { type: hold.type, resetsAt: hold.resetsAt, at: new Date().toISOString(), window }
        : this.state.readLift;
      this.save({ ...this.state, hold: null, readLift });
      this.dropPassedNotified();
      this.deps.log?.(`The ${limitWords(hold.type)} hold lifted (${reason}).`);
    }
    for (const listener of this.lifted) listener(reason, hold);
  }

  /** When the timer fires: the reset plus 30 s, or null with no reset. */
  private dueAt(hold: Hold): number | null {
    const reset = time(hold.resetsAt);
    return reset === null ? null : reset + LIMIT_RESET_GRACE_MS;
  }

  private arm(): void {
    this.stop();
    const hold = this.state.hold;
    if (!hold) return;
    const due = this.dueAt(hold);
    if (due === null) return;
    this.cancelTimer = (this.deps.timer ?? realSchedule)(Math.max(0, due - Date.now()), () => {
      this.cancelTimer = null;
      this.lift("timer");
    });
  }

  private dropPassedNotified(): void {
    const reset = time(this.state.notified?.resetsAt ?? null);
    if (reset !== null && reset <= Date.now()) this.save({ ...this.state, notified: null });
  }

  private save(next: Stored): void {
    const before = JSON.stringify(this.state);
    this.state = next;
    if (JSON.stringify(next) === before) return;
    this.deps.db.setSetting(LIMIT_SETTING, next);
    for (const listener of this.changed) listener();
  }
}
