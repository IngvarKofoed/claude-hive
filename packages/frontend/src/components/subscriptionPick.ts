import type { UsageInfo, UsageWindow } from "@hive/shared";
import { ago } from "./ago";
import { limitResetShort, resetSinceRead } from "./usageTime";

// docs/specs/2026-12-07-suggest-which-subscription-to-switch-to.md: which subscription to switch to, worked out on the
// Usage page from the UsageInfo it holds. No React here.

const DAY_MS = 86_400_000;
/** A session at or above this percent has no room, unless its reset has passed since its read. */
const SESSION_FULL = 80;
/** The best other subscription must be this many whole points a day ahead to be suggested over the signed-in one. */
const MARGIN = 5;

/** The all-models week's reset: ahead (or a past one that isn't after the read), passed since the read, or unknown. */
export type WeekReset = { kind: "ahead"; iso: string } | { kind: "since-read" } | { kind: "unknown" };

/** A subscription the suggestion names. */
export interface PickedSubscription {
  organization: string;
  /** The all-models week's room left, in percent. */
  room: number;
  /** Room per day, a whole number. */
  perDay: number;
  week: WeekReset;
}

/** Why a signed-in subscription has no room, in the order the words take them: the hold, the week, the session. */
export type Full =
  | { by: "limit"; name: string }
  | { by: "week" }
  | { by: "session"; percent: number }
  | { by: "no-usage" };

interface Reads {
  /** The oldest and newest `readAt` compared (ISO), null when none is known. */
  readFrom: string | null;
  readTo: string | null;
}

export type SubscriptionSuggestion = Reads &
  (
    | { kind: "stay"; named: PickedSubscription; next: PickedSubscription | null }
    | {
        kind: "switch";
        named: PickedSubscription;
        why: { by: "pace"; signedIn: PickedSubscription } | { by: "full"; organization: string; full: Full };
      }
    | { kind: "best"; named: PickedSubscription }
    | { kind: "none"; first: { organization: string; freeAt: string | null } | null }
  );

interface Entry extends PickedSubscription {
  signedIn: boolean;
  readAt: string | null;
  hasRoom: boolean;
  full: Full | null;
  /** The ISO time the entry has room again, or null when a reset it needs is unknown. Only meaningful without room. */
  freeAt: string | null;
}

const parse = (iso: string | null): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

function entryOf(
  organization: string,
  signedIn: boolean,
  windows: UsageWindow[],
  readAt: string | null,
  hold: UsageInfo["limit"],
  nowMs: number,
): Entry | null {
  const week = windows.find((w) => w.kind === "weekly_all");
  if (!week) return null;
  const session = windows.find((w) => w.kind === "session");

  let weekReset: WeekReset;
  let room: number;
  let days: number;
  if (resetSinceRead(week.resetsAt, readAt, nowMs)) {
    weekReset = { kind: "since-read" };
    room = 100;
    days = 7;
  } else if (parse(week.resetsAt) !== null) {
    weekReset = { kind: "ahead", iso: week.resetsAt as string };
    room = 100 - week.percent;
    days = Math.max(1, ((parse(week.resetsAt) as number) - nowMs) / DAY_MS);
  } else {
    weekReset = { kind: "unknown" };
    room = 100 - week.percent;
    days = 7;
  }
  const perDay = Math.round(room / days);

  const sessionFree = !session || session.percent < SESSION_FULL || resetSinceRead(session.resetsAt, readAt, nowMs);
  const weekFree = room > 0;
  const held = signedIn && hold !== null;
  const hasRoom = sessionFree && weekFree && !held;

  let full: Full | null = null;
  if (!hasRoom) {
    full = held && hold ? { by: "limit", name: hold.name } : !weekFree ? { by: "week" } : { by: "session", percent: session?.percent ?? 0 };
  }

  // When it has room again: the latest of the resets it needs, unknown if any of them is.
  let freeAt: string | null = null;
  if (!hasRoom) {
    const needed: (string | null)[] = [];
    if (!sessionFree && session) needed.push(session.resetsAt);
    if (!weekFree) needed.push(week.resetsAt);
    if (held && hold) needed.push(hold.resetsAt);
    const times = needed.map(parse);
    if (times.length > 0 && times.every((t): t is number => t !== null)) {
      const latest = Math.max(...times);
      freeAt = needed[times.indexOf(latest)] ?? null;
    }
  }

  return { organization, signedIn, readAt, room, perDay, week: weekReset, hasRoom, full, freeAt };
}

const picked = (e: Entry): PickedSubscription => ({ organization: e.organization, room: e.room, perDay: e.perDay, week: e.week });

/**
 * The subscription to be on, from the page's UsageInfo and clock. Null while the first read runs and while fewer than
 * two subscriptions with an all-models week are known.
 */
export function suggestSubscription(usage: UsageInfo, nowMs: number): SubscriptionSuggestion | null {
  if (usage.status === "reading") return null;
  const { account } = usage;

  const entries: Entry[] = [];
  let own: Entry | null = null;
  if (account) {
    own = entryOf(account.organization, true, usage.windows, usage.readAt, usage.limit, nowMs);
    if (own) entries.push(own);
  }
  const others: Entry[] = [];
  for (const o of usage.others) {
    if (account && o.organization === account.organization) continue;
    const e = entryOf(o.organization, false, o.windows, o.readAt, null, nowMs);
    if (e) others.push(e);
  }
  entries.push(...others);
  if (entries.length < 2) return null;

  const reads = entries.map((e) => e.readAt).filter((r): r is string => parse(r) !== null);
  let readFrom: string | null = null;
  let readTo: string | null = null;
  for (const r of reads) {
    if (readFrom === null || (parse(r) as number) < (parse(readFrom) as number)) readFrom = r;
    if (readTo === null || (parse(r) as number) > (parse(readTo) as number)) readTo = r;
  }
  const readsOf: Reads = { readFrom, readTo };

  const best = (list: Entry[]): Entry | null => {
    let top: Entry | null = null;
    for (const e of list) if (e.hasRoom && (top === null || e.perDay > top.perDay)) top = e;
    return top;
  };
  const bestOther = best(others);

  if (own) {
    if (own.hasRoom) {
      if (bestOther && bestOther.perDay - own.perDay >= MARGIN) {
        return { ...readsOf, kind: "switch", named: picked(bestOther), why: { by: "pace", signedIn: picked(own) } };
      }
      return { ...readsOf, kind: "stay", named: picked(own), next: bestOther ? picked(bestOther) : null };
    }
    if (bestOther) {
      return {
        ...readsOf,
        kind: "switch",
        named: picked(bestOther),
        why: { by: "full", organization: own.organization, full: own.full as Full },
      };
    }
  } else {
    const top = best(entries);
    if (top) {
      return account
        ? { ...readsOf, kind: "switch", named: picked(top), why: { by: "full", organization: account.organization, full: { by: "no-usage" } } }
        : { ...readsOf, kind: "best", named: picked(top) };
    }
  }

  let first: { organization: string; freeAt: string } | null = null;
  for (const e of entries) {
    if (e.freeAt === null) continue;
    if (first === null || (parse(e.freeAt) as number) < (parse(first.freeAt) as number)) first = { organization: e.organization, freeAt: e.freeAt };
  }
  return { ...readsOf, kind: "none", first };
}

function clause(p: PickedSubscription, nowMs: number): string {
  const rate = `${p.perDay}% a day`;
  if (p.week.kind === "since-read") return `100% of the week left, reset since its last read · ${rate}`;
  if (p.week.kind === "unknown") return `${p.room}% of the week left, reset time unknown · ${rate}`;
  return `${p.room}% of the week left, resets ${limitResetShort(p.week.iso, nowMs)} · ${rate}`;
}

function fullWords(who: string, full: Full): string {
  switch (full.by) {
    case "limit":
      return `${who} hit its ${full.name}.`;
    case "week":
      return `${who}'s week is used up.`;
    case "session":
      return `${who}'s session is ${full.percent}% used.`;
    case "no-usage":
      return `No usage is known for ${who}.`;
  }
}

/** "today at 12:59" on the time's own local day, "Sat at 10:00" on another. */
function freeWhen(iso: string, nowMs: number): string {
  const short = limitResetShort(iso, nowMs);
  return short.includes(" ") ? short.replace(" ", " at ") : `today at ${short}`;
}

/** The panel's words: headline, reason and the age of the reads behind them (empty when no read time is known). */
export function suggestionWords(s: SubscriptionSuggestion, nowMs: number): { headline: string; reason: string; age: string } {
  let headline: string;
  let reason: string;
  switch (s.kind) {
    case "stay":
      headline = `Stay on ${s.named.organization}`;
      reason = `${clause(s.named, nowMs)}. ${s.next ? `Next best: ${s.next.organization}, ${s.next.perDay}% a day.` : "No other subscription has room."}`;
      break;
    case "switch":
      headline = `Switch to ${s.named.organization}`;
      reason =
        s.why.by === "pace"
          ? `${clause(s.named, nowMs)}. ${s.why.signedIn.organization}, signed in: ${s.why.signedIn.perDay}% a day.`
          : `${fullWords(s.why.organization, s.why.full)} ${s.named.organization}: ${clause(s.named, nowMs)}.`;
      break;
    case "best":
      headline = `Best right now: ${s.named.organization}`;
      reason = `The hive doesn't know which subscription is signed in. ${clause(s.named, nowMs)}.`;
      break;
    case "none":
      headline = "No subscription has room right now";
      reason = s.first?.freeAt
        ? `${s.first.organization} frees up first, ${freeWhen(s.first.freeAt, nowMs)}.`
        : "The hive doesn't know when any of them frees up.";
      break;
  }
  let age = "";
  if (s.readFrom && s.readTo) {
    const newest = ago(s.readTo, nowMs);
    const oldest = ago(s.readFrom, nowMs);
    age = newest === oldest ? `Read ${newest}.` : `Read ${newest} to ${oldest}.`;
  }
  return { headline, reason, age };
}
