// A card's lane history, GET /api/cards/:id/visits (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md, Design):
// every visit with its times, what sent it back and what it produced. Pure, in the shape of tokensView(): the hive reads
// the rows and resolves the git reads, and this arranges them. It reads no clock, database or disk.
import {
  LANES,
  type AmendmentInfo, type Brief, type BuildRound, type CardVisits, type ChatItem, type CheckRecord, type FileChange,
  type Landed, type Lane, type MockupInfo, type SpecIssue, type VisitArtifact, type VisitCause, type VisitEntry,
  type VisitJudgment, type VisitSession, type VisitSpec, type VisitTimes,
} from "@hive/shared";
import { testerOf, type SessionRow, type TurnRow, type VisitRow } from "../db";
import { rideOf } from "../sessions/tokensView";
import { roundBugs } from "../board/moves";

/** A card event, as `HiveDb.eventsOf` reads it. */
export interface HistoryEvent {
  type: string;
  at: string;
  data: any;
}

export interface VisitHistoryInput {
  card: {
    lane: Lane;
    ideaTitle: string;
    ideaText: string;
    /** For a Refine visit of a card with no brief rows. */
    brief: Brief | null;
    specPath: string | null;
    /** The current start's branch; null for an idea, or once it's gone. */
    branch?: string | null;
    landed: Landed | null;
    /** The developer's last `done` report's files: shown only with the card's newest build round. */
    buildFiles: FileChange[] | null;
  };
  /** The card's mockup as the card page reads it; null for a card that never entered Mockup. */
  mockup: MockupInfo | null;
  hasWorktree: boolean;
  /** Oldest first. */
  visits: VisitRow[];
  sessions: SessionRow[];
  /** Every turn of the card's sessions, oldest first. */
  turns: TurnRow[];
  amendments: (AmendmentInfo & { id: string })[];
  issues: SpecIssue[];
  /** Every lane's chat, as `HiveDb.chatsByLane` reads it: a row with no lane counts as Refine's. */
  chats: Partial<Record<Lane, ChatItem[]>>;
  /** The card's events of {@link HISTORY_EVENTS}, oldest first. */
  events: HistoryEvent[];
  /**
   * The card's Parks, oldest first (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, History): a visit that
   * entered before a Park shows that Park's spec and mockup, since the card's own fields are the current start's.
   */
  parks?: ParkEvent[];
}

/** A `park` event, as `HiveDb.eventsOf` reads it. */
export interface ParkEvent {
  at: string;
  data: { lane: Lane; branch: string | null; specPath: string | null; mockup: MockupInfo | null };
}

/** The event types a visit is built from. `setup` isn't one: setup runs beside the lanes, and no visit made it. */
export const HISTORY_EVENTS = ["brief", "spec", "plan", "build", "check", "judged", "feedback", "accept", "landed"];

/** A Spec entry's spec read from git, by entry id; an entry with none is gone. */
export type SpecReads = ReadonlyMap<string, { commit: string; at: string; text: string }>;

/** A Spec entry with no copy that needs a git read: the branch and path to read, and the time to read them at. */
export interface SpecRead {
  entryId: string;
  before: string;
  /** The branch the spec was on: the Park's for an earlier start, the card's own otherwise (null once it has none). */
  branch: string | null;
  path: string;
}

/** The Park that ended the start `slot` belongs to: the first at or after it entered; none for the current start. */
function parkOf(slot: Slot, parks: readonly ParkEvent[]): ParkEvent | undefined {
  const entered = slot.visit?.enteredAt ?? "";
  return parks.find((p) => p.at >= entered);
}

type Row =
  | { kind: "chat"; lane: Lane; at: string; item: ChatItem }
  | { kind: "event"; lane: Lane; at: string; type: string; data: any };

interface Slot {
  id: string;
  lane: Lane;
  visit: VisitRow | null;
  times: VisitTimes;
  current: boolean;
  rows: Row[];
  turns: TurnRow[];
  /** Sessions from before turns were recorded. */
  turnless: SessionRow[];
}

const laneIndex = (lane: Lane) => LANES.findIndex((l) => l.id === lane);
const laneName = (lane: Lane) => LANES.find((l) => l.id === lane)?.name ?? lane;

/** The lane an event row belongs to (the spec's table, Matching rows to visits); null for a row no visit shows. */
function eventLane(event: HistoryEvent): Lane | null {
  switch (event.type) {
    case "brief": return "refine";
    case "spec": return "spec";
    case "plan": return "plan";
    case "build": return "build";
    case "check": return "check";
    case "feedback":
    case "accept": return "tryit";
    case "landed": return "ship";
    case "judged": return event.data?.kind === "blocking" ? "build" : event.data?.kind === "send-back" ? "tryit" : "check";
    default: return null;
  }
}

/** Every visit and unrecorded entry, with the rows and turns that belong to it, in the order the page lists them. */
function arrange(input: VisitHistoryInput): Slot[] {
  const visits = input.visits;
  // insertCard always opens an Ideas visit: a card whose first visit isn't Ideas began before visits were recorded,
  // and that first visit is the one the hive opened when it started recording.
  const older = visits.length === 0 || visits[0]!.lane !== "ideas";
  const backfilled = older && visits.length > 0 ? visits[0]! : null;

  const recorded: Slot[] = visits.map((visit) => ({
    id: visit.id,
    lane: visit.lane,
    visit,
    times: {
      kind: visit === backfilled ? "since-recording" : "recorded",
      enteredAt: visit.enteredAt,
      leftAt: visit.leftAt,
    },
    current: visit.leftAt === null,
    rows: [],
    turns: [],
    turnless: [],
  }));
  const slotOf = new Map(recorded.map((s) => [s.id, s]));

  const before = new Map<Lane, Slot>();
  const beforeIn = (lane: Lane): Slot => {
    let slot = before.get(lane);
    if (!slot) {
      slot = {
        id: `before-${lane}`, lane, visit: null, times: { kind: "unrecorded" }, current: false, rows: [], turns: [],
        turnless: [],
      };
      before.set(lane, slot);
    }
    return slot;
  };
  if (older) {
    // Every lane the card passed before its first recorded visit, leaving out a Mockup it skipped.
    const firstLane = visits[0]?.lane ?? input.card.lane;
    for (const { id: lane } of LANES.slice(0, Math.max(laneIndex(firstLane), 0))) {
      if (lane === "mockup" && input.mockup === null) continue;
      beforeIn(lane);
    }
    // A card with no visits at all is still in its lane: listed last, unrecorded too.
    if (visits.length === 0) beforeIn(input.card.lane).current = true;
  }

  // A row belongs to the latest visit to its lane that entered at or before it. A row older than every visit to its
  // lane goes to the lane's first visit, except on an older card, where it goes to the lane's unrecorded entry unless
  // that first visit is the backfilled one.
  const place = (lane: Lane, at: string): Slot => {
    const inLane = recorded.filter((s) => s.lane === lane);
    const match = inLane.filter((s) => s.visit!.enteredAt <= at).at(-1);
    if (match) return match;
    const first = inLane[0];
    if (first && (!older || first.visit === backfilled)) return first;
    return beforeIn(lane);
  };

  const rows: Row[] = [];
  for (const [lane, items] of Object.entries(input.chats) as [Lane, ChatItem[]][]) {
    for (const item of items) rows.push({ kind: "chat", lane, at: item.at, item });
  }
  for (const event of input.events) {
    const lane = eventLane(event);
    if (lane) rows.push({ kind: "event", lane, at: event.at, type: event.type, data: event.data });
  }
  // Stable: rows of one time keep their read order, which is the order they were written.
  rows.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const row of rows) place(row.lane, row.at).rows.push(row);

  // Turns go to the visit open when they started. A turn from before visits were recorded goes to its session's lane:
  // the backfilled visit when that's its lane, otherwise the lane's unrecorded entry.
  const unvisited = (lane: Lane): Slot => (backfilled && backfilled.lane === lane ? slotOf.get(backfilled.id)! : beforeIn(lane));
  const sessionById = new Map(input.sessions.map((s) => [s.id, s]));
  const withTurns = new Set<string>();
  for (const turn of input.turns) {
    const session = sessionById.get(turn.sessionId);
    if (!session) continue;
    withTurns.add(session.id);
    const slot = turn.visitId ? slotOf.get(turn.visitId) : undefined;
    (slot ?? unvisited(session.lane)).turns.push(turn);
  }
  // A session with no turn rows that started before the first visit ran before turns were recorded. One that started
  // later never got as far as a turn, as tokensView() reads it.
  const firstVisit = visits[0]?.enteredAt ?? null;
  for (const session of input.sessions) {
    if (withTurns.has(session.id) || (firstVisit !== null && session.startedAt >= firstVisit)) continue;
    unvisited(session.lane).turnless.push(session);
  }

  const unrecorded = [...before.values()].sort((a, b) =>
    Number(a.current) - Number(b.current) || laneIndex(a.lane) - laneIndex(b.lane));
  return [...unrecorded, ...recorded];
}

/**
 * The Spec entries with no copy whose spec git may still have: a visit the card has left, or an unrecorded entry, read
 * at the visit's end or at the first recorded visit's start. A card with no specPath needs none.
 */
export function specReadsNeeded(input: VisitHistoryInput): SpecRead[] {
  const parks = input.parks ?? [];
  if (!input.card.specPath && parks.length === 0) return [];
  const firstVisit = input.visits[0]?.enteredAt ?? null;
  const reads: SpecRead[] = [];
  for (const slot of arrange(input)) {
    if (slot.lane !== "spec" || slot.current || copyOf(slot)) continue;
    const before = slot.visit ? slot.visit.leftAt : firstVisit;
    if (!before) continue;
    const park = parkOf(slot, parks);
    // An earlier start's spec is on the branch it was parked on, at the path it had then.
    if (park) {
      if (park.data.specPath) {
        reads.push({ entryId: slot.id, before, branch: park.data.branch, path: park.data.specPath });
      }
    } else if (input.card.specPath) {
      reads.push({ entryId: slot.id, before, branch: input.card.branch ?? null, path: input.card.specPath });
    }
  }
  return reads;
}

function eventsIn(slot: Slot, type: string): { at: string; data: any }[] {
  return slot.rows.flatMap((r) => (r.kind === "event" && r.type === type ? [{ at: r.at, data: r.data }] : []));
}

function chatIn(slot: Slot): ChatItem[] {
  return slot.rows.flatMap((r) => (r.kind === "chat" ? [r.item] : []));
}

function copyOf(slot: Slot): { at: string; data: any } | undefined {
  return eventsIn(slot, "spec").at(-1);
}

function buildRound(d: any): BuildRound {
  return { summary: d.summary, departures: d.departures ?? [], issues: d.issues ?? [], decisions: d.decisions ?? [] };
}

function checkRecord(d: any): CheckRecord {
  // A round from before the tester has none (docs/specs/2026-12-02-tester-in-check-for-web-apps.md), and one from
  // before small bugs has none of those.
  return {
    round: d.round, summary: d.summary, bugs: d.bugs ?? [], smallBugs: d.smallBugs ?? [], issues: d.issues ?? [],
    tester: testerOf(d.tester),
  };
}

function judgmentsIn(slot: Slot, issues: Map<string, SpecIssue>): VisitJudgment[] {
  return eventsIn(slot, "judged").flatMap(({ data }) =>
    ((data?.judgments ?? []) as any[]).map((j): VisitJudgment => {
      const issue = issues.get(j.issueId);
      return {
        issueId: j.issueId, where: issue?.where ?? "", problem: issue?.problem ?? "",
        verdict: j.verdict, level: j.level, reason: j.reason ?? "",
      };
    }));
}

/** The sessions with turns in the slot, one per session and kind of ride, in the order of their first turn there. */
function sessionsOf(slot: Slot, sessionById: Map<string, SessionRow>): VisitSession[] {
  const out = new Map<string, VisitSession>();
  for (const turn of slot.turns) {
    const session = sessionById.get(turn.sessionId)!;
    const ride = rideOf(turn.label);
    const key = `${session.id}\u0000${ride ?? ""}`;
    const entry = out.get(key);
    if (!entry) {
      out.set(key, {
        sessionId: session.id, role: session.role, lane: session.lane, sessionLabel: session.label, ride,
        firstTurn: turn.n, lastTurn: turn.n,
      });
    } else {
      entry.firstTurn = Math.min(entry.firstTurn ?? turn.n, turn.n);
      entry.lastTurn = Math.max(entry.lastTurn ?? turn.n, turn.n);
    }
  }
  const turnless = slot.turnless.map((session): VisitSession => ({
    sessionId: session.id, role: session.role, lane: session.lane, sessionLabel: session.label, ride: null,
    firstTurn: null, lastTurn: null,
  }));
  return [...turnless, ...out.values()];
}

/** What sent `slot` back, read from `prev`, the visit before it in a later lane. */
function causeOf(prev: Slot, amendments: Map<string, AmendmentInfo>): VisitCause {
  if (prev.lane === "check") {
    const last = eventsIn(prev, "check").at(-1);
    // The tester's failed bullets and an app that didn't come up are bugs too (docs/specs/2026-12-02-tester-in-check-for-web-apps.md).
    const bugs = last ? roundBugs(checkRecord(last.data)) : [];
    if (last && bugs.length > 0) {
      return {
        from: "check", kind: "bugs", short: `From Check: ${bugs.length} ${bugs.length === 1 ? "bug" : "bugs"}`,
        detail: { round: last.data.round, bugs },
      };
    }
  }
  if (prev.lane === "tryit") {
    const feedback = eventsIn(prev, "feedback").at(-1);
    if (feedback) {
      const amendment = typeof feedback.data?.amendment === "string" ? amendments.get(feedback.data.amendment) ?? null : null;
      return {
        from: "tryit", kind: "feedback", short: "From Try it: your feedback",
        detail: { words: String(feedback.data?.text ?? ""), amendment },
      };
    }
  }
  return { from: prev.lane, kind: "other", short: `From ${laneName(prev.lane)}`, detail: { line: chatIn(prev).at(-1) ?? null } };
}

function artifactOf(
  slot: Slot,
  input: VisitHistoryInput,
  ctx: { reads: SpecReads; issues: Map<string, SpecIssue>; amendments: Map<string, AmendmentInfo>; newestBuild: Row | undefined; briefRows: boolean; landedAt: string | null },
): VisitArtifact | null {
  const { card } = input;
  // A visit of an earlier start shows what its Park kept, not the card's fields, which are the current start's.
  const park = parkOf(slot, input.parks ?? []);
  switch (slot.lane) {
    case "ideas":
      return { lane: "ideas", title: card.ideaTitle, text: card.ideaText };
    case "refine": {
      const brief = eventsIn(slot, "brief").at(-1)?.data ?? (ctx.briefRows || park ? null : card.brief);
      return brief ? { lane: "refine", brief } : null;
    }
    case "mockup": {
      if (park) return park.data.mockup ? { lane: "mockup", mockup: park.data.mockup, hasWorktree: false } : null;
      return input.mockup ? { lane: "mockup", mockup: input.mockup, hasWorktree: input.hasWorktree } : null;
    }
    case "spec": {
      const copy = copyOf(slot);
      const path = park ? park.data.specPath : card.specPath;
      let spec: VisitSpec | null = null;
      if (copy) {
        spec = { source: "copy", path: String(copy.data.path), text: String(copy.data.text), at: copy.at, commit: null };
      } else if (!slot.current && path) {
        // A landed card's branches are gone, its Parks' too: what git read before it landed no longer stands for it.
        // A signed-off spec still shows, from its copy above.
        const read = card.landed ? undefined : ctx.reads.get(slot.id);
        spec = read
          ? { source: "git", path, text: read.text, at: read.at, commit: read.commit }
          : { source: "gone", path, text: null, at: null, commit: null };
      }
      return spec ? { lane: "spec", spec } : null;
    }
    case "plan": {
      const plans = eventsIn(slot, "plan").map((e) => e.data);
      return plans.length ? { lane: "plan", plans } : null;
    }
    case "build": {
      const rounds = eventsIn(slot, "build").map((e) => buildRound(e.data));
      const blocking = judgmentsIn(slot, ctx.issues);
      if (rounds.length === 0 && blocking.length === 0) return null;
      const newestHere = ctx.newestBuild !== undefined && slot.rows.includes(ctx.newestBuild);
      return { lane: "build", rounds, files: newestHere ? card.buildFiles : null, blocking };
    }
    case "check": {
      const rounds = eventsIn(slot, "check").map((e) => checkRecord(e.data));
      const judged = judgmentsIn(slot, ctx.issues);
      return rounds.length || judged.length ? { lane: "check", rounds, judged } : null;
    }
    case "tryit": {
      const feedback = eventsIn(slot, "feedback").map(({ data }) => ({
        text: String(data?.text ?? ""),
        amendment: typeof data?.amendment === "string" ? ctx.amendments.get(data.amendment) ?? null : null,
      }));
      const accepted = eventsIn(slot, "accept").length > 0;
      return feedback.length || accepted ? { lane: "tryit", feedback, accepted } : null;
    }
    case "ship": {
      const landed = eventsIn(slot, "landed").at(-1);
      return landed ? { lane: "ship", landed: { ...(landed.data as Landed), at: landed.at } } : null;
    }
    case "done":
      return card.landed ? { lane: "done", landed: { ...card.landed, at: ctx.landedAt } } : null;
  }
}

/** The card's lane history. `reads` holds the git reads {@link specReadsNeeded} listed that found a spec. */
export function visitHistory(input: VisitHistoryInput, reads: SpecReads = new Map()): CardVisits {
  const slots = arrange(input);
  const sessionById = new Map(input.sessions.map((s) => [s.id, s]));
  const issues = new Map(input.issues.map((i) => [i.id, i]));
  const amendments = new Map(input.amendments.map(({ id, ...info }) => [id, info]));
  const amendmentN = new Map(input.amendments.map((a) => [a.id, a.n]));
  const ctx = {
    reads,
    issues,
    amendments,
    newestBuild: slots.flatMap((s) => s.rows).filter((r) => r.kind === "event" && r.type === "build")
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).at(-1),
    briefRows: input.events.some((e) => e.type === "brief"),
    landedAt: input.events.filter((e) => e.type === "landed").at(-1)?.at ?? null,
  };

  // Causes are read only between visits with times: unrecorded entries are in board order, not in time order.
  const timed = slots.filter((s) => s.visit !== null);
  const causes = new Map<string, VisitCause>();
  for (let i = 1; i < timed.length; i++) {
    const prev = timed[i - 1]!;
    const slot = timed[i]!;
    if (laneIndex(prev.lane) > laneIndex(slot.lane)) causes.set(slot.id, causeOf(prev, amendments));
  }

  const visits = slots.map((slot): VisitEntry => ({
    id: slot.id,
    lane: slot.lane,
    n: slot.visit?.n ?? null,
    times: slot.times,
    amendment: slot.visit?.amendmentId ? amendmentN.get(slot.visit.amendmentId) ?? null : null,
    current: slot.current,
    cause: causes.get(slot.id) ?? null,
    sessions: sessionsOf(slot, sessionById),
    chat: chatIn(slot),
    artifact: artifactOf(slot, input, ctx),
  }));
  return { visits };
}
