// The card's Tokens view, GET /api/cards/:id/tokens (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md,
// The Tokens view): its lanes in board order, each visit a round, and each round's rows built from the turns that
// started in it. Pure: the hive reads the rows, this arranges them. Sums and dollars are left to shared/prices.ts.
import { addModels, LANES, type CardTokens, type Lane, type TokensLane, type TokensRound, type TokensRow } from "@hive/shared";
import type { SessionRow, TurnRow, VisitRow } from "../db";

export interface TokensViewInput {
  visits: VisitRow[];
  /** In the order they started. */
  sessions: SessionRow[];
  /** Every turn of the card's sessions, oldest first. */
  turns: TurnRow[];
  /** The card's amendments, for each visit's "Amendment n" chip. */
  amendments: { id: string; n: number }[];
}

const RESUMED = " · resumed after a restart";

/**
 * The kind of turn that rode in the session, from the turn's label; null for the session's own turns. A turn resumed
 * after a restart counts with the kind it resumed, and the spec writer applying a review's findings is its own work.
 */
export function rideOf(label: string | null): string | null {
  if (!label) return null;
  const kind = label.endsWith(RESUMED) ? label.slice(0, -RESUMED.length) : label;
  if (kind === "Resumed after a restart" || kind === "Review findings") return null;
  return kind;
}

/** A round's rows as they collect: one per session and kind of turn, in the order of their first turn. */
class RoundRows {
  private rows = new Map<string, { at: string; row: TokensRow }>();

  turn(session: SessionRow, turn: TurnRow): void {
    const ride = rideOf(turn.label);
    const key = `${session.id}\u0000${ride ?? ""}`;
    let entry = this.rows.get(key);
    if (!entry) {
      entry = { at: turn.startedAt, row: emptyRow(session, ride, 0) };
      this.rows.set(key, entry);
    }
    const row = entry.row;
    row.turns = (row.turns ?? 0) + 1;
    if (turn.endedAt === null) row.running++;
    else if (turn.outcome === "cut off" && !turn.usage) row.cutOff++;
    else if (!turn.usage) row.notRecorded++;
    if (turn.usage) {
      row.models = addModels(row.models, turn.usage.own);
      row.subagents.push(...turn.usage.subagents);
    }
  }

  /** A session from before turns were recorded: one row that says so, unless its own turns already have one. */
  session(session: SessionRow): void {
    const key = `${session.id}\u0000`;
    if (!this.rows.has(key)) this.rows.set(key, { at: session.startedAt, row: emptyRow(session, null, null) });
  }

  list(): TokensRow[] {
    return [...this.rows.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).map((e) => e.row);
  }
}

function emptyRow(session: SessionRow, ride: string | null, turns: number | null): TokensRow {
  return {
    role: session.role, sessionId: session.id, sessionLabel: session.label, ride, turns,
    running: 0, notRecorded: 0, cutOff: 0, models: {}, subagents: [],
  };
}

export function tokensView({ visits, sessions, turns, amendments }: TokensViewInput): CardTokens {
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const amendmentN = new Map(amendments.map((a) => [a.id, a.n]));
  const visitById = new Map(visits.map((v) => [v.id, v]));
  const byVisit = new Map<string, RoundRows>();
  // Turns from before rounds were recorded, and sessions with no turn rows, by the session's own lane.
  const before = new Map<Lane, { rows: RoundRows; times: string[] }>();
  const beforeIn = (lane: Lane) => {
    let entry = before.get(lane);
    if (!entry) before.set(lane, (entry = { rows: new RoundRows(), times: [] }));
    return entry;
  };

  for (const turn of turns) {
    const session = sessionById.get(turn.sessionId);
    if (!session) continue;
    const visit = turn.visitId ? visitById.get(turn.visitId) : undefined;
    if (visit) {
      let rows = byVisit.get(visit.id);
      if (!rows) byVisit.set(visit.id, (rows = new RoundRows()));
      rows.turn(session, turn);
    } else {
      const entry = beforeIn(session.lane);
      entry.rows.turn(session, turn);
      entry.times.push(turn.startedAt, turn.endedAt ?? turn.startedAt);
    }
  }
  // A session that started before the card's first visit ran its first turns before anything was counted: it has a row
  // in the first round of its lane, from its turns there or, with none, one that says it wasn't recorded. A session
  // with no turn rows that started later never got as far as a turn (its role couldn't be loaded): it has no row.
  const firstVisit = visits.reduce<string | null>((min, v) => (min === null || v.enteredAt < min ? v.enteredAt : min), null);
  for (const session of sessions) {
    if (firstVisit !== null && session.startedAt >= firstVisit) continue;
    const entry = beforeIn(session.lane);
    entry.rows.session(session);
    entry.times.push(session.startedAt);
  }

  const lanes: TokensLane[] = [];
  for (const { id: lane } of LANES) {
    const rounds: TokensRound[] = [];
    const early = before.get(lane);
    if (early) {
      const times = [...early.times].sort();
      rounds.push({ n: null, amendment: null, startedAt: times[0]!, endedAt: times.at(-1)!, rows: early.rows.list() });
    }
    for (const visit of visits) {
      if (visit.lane !== lane) continue;
      const rows = byVisit.get(visit.id);
      rounds.push({
        n: visit.n,
        amendment: visit.amendmentId ? amendmentN.get(visit.amendmentId) ?? null : null,
        startedAt: visit.enteredAt,
        endedAt: visit.leftAt,
        rows: rows?.list() ?? [],
      });
    }
    // No session runs in Ideas or Done: they show only if a turn somehow counted there, so no token is ever dropped.
    const quiet = lane === "ideas" || lane === "done";
    if (rounds.length === 0 || (quiet && rounds.every((r) => r.rows.length === 0))) continue;
    lanes.push({ lane, rounds });
  }
  return { lanes };
}
