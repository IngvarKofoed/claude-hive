// A card's tokens and what they'd cost on the API (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md).
// The view's shape, the hive's own price table and the pure sums, so the Tokens page and the card's ☰ menu add up the
// same way. Dollars are worked out when they're read, never stored: a corrected price changes every card's figures.
import type { Lane } from "./index";

// ---------- The price table ----------

/** One model's API list prices, in dollars per million tokens. */
export interface ModelPrice {
  /** The model id a stored model starts with: `claude-opus-5-5` also prices `claude-opus-5-5[1m]`. */
  id: string;
  /** "Opus 5.5", as the pricing page names it. */
  name: string;
  /** "Opus": the short name the Tokens page's model cell shows. */
  family: string;
  input: number;
  output: number;
  cacheRead: number;
  /** A 5-minute cache write. */
  cacheWrite5m: number;
  /** A 1-hour cache write. */
  cacheWrite1h: number;
}

/**
 * Copied by hand from the "Model pricing" table on {@link PRICING_URL}, the same five prices per model. Updating it
 * means copying that page's rows and changing {@link PRICES_UPDATED}. Every Haiku call is priced at the lower of its two
 * rows: the page's second, 5× row is for a prompt over 100K tokens, which the hive doesn't tell apart.
 */
export const PRICES: readonly ModelPrice[] = [
  { id: "claude-opus-5-5", name: "Opus 5.5", family: "Opus", input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8 },
  { id: "claude-sonnet-5-5", name: "Sonnet 5.5", family: "Sonnet", input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 4 },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", family: "Haiku", input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite5m: 0.125, cacheWrite1h: 0.2 },
  { id: "claude-fable-5-2", name: "Fable 5.2", family: "Fable", input: 8, output: 40, cacheRead: 0.2, cacheWrite5m: 10, cacheWrite1h: 16 },
];

/** The day {@link PRICES} was last checked against the pricing page (YYYY-MM-DD). */
export const PRICES_UPDATED = "2026-11-29";

/** The pricing page the table is copied from. */
export const PRICING_URL = "https://platform.claude.com/docs/en/about-claude/pricing";

/** The price entry with the longest id the model starts with, so a date or `[1m]` suffix still matches; null for none. */
export function priceFor(model: string): ModelPrice | null {
  let best: ModelPrice | null = null;
  for (const price of PRICES) {
    if (model.startsWith(price.id) && (!best || price.id.length > best.id.length)) best = price;
  }
  return best;
}

// ---------- The view: GET /api/cards/:id/tokens ----------

/** Tokens of one kind of model. `cacheWrite` includes `cacheWrite1h`, as the SDK's own figures do. */
export interface TokenCounts {
  input: number;
  cacheWrite: number;
  /** The part of `cacheWrite` that was written for an hour, priced higher than a 5-minute write. */
  cacheWrite1h: number;
  cacheRead: number;
  output: number;
}

/** Tokens by model id, as the SDK names the model (`claude-opus-5-5`). */
export type ModelTokens = Record<string, TokenCounts>;

/** A subagent a session's turns started, with what it used. */
export interface TokensSubagent {
  /** The id of the tool call that started it. */
  id: string;
  /** The Agent or Task call's description; the starting tool's name for any other ("Skill"); "Subagent" when unknown. */
  label: string;
  /** The Agent or Task call's `subagent_type`; null for a subagent some other tool started. */
  type: string | null;
  models: ModelTokens;
}

/**
 * One session's turns in one round: its own turns, or one kind of turn that rode in it ("Spec keeper · batch"). Its
 * figures are what was recorded; the turn counts say what wasn't.
 */
export interface TokensRow {
  /** The session's role: "developer", "spec-writer", … */
  role: string;
  /** The session the turns ran in, whose feed the row links to. */
  sessionId: string;
  /** The session's own label: "round 1", "review 1", "Amendment 1 review"; null for most. */
  sessionLabel: string | null;
  /** The label of the turns that rode in the session ("Spec keeper · batch"), without "· resumed after a restart"; null for its own. */
  ride: string | null;
  /** How many turns the row holds; null for a session from before turns were recorded. */
  turns: number | null;
  /** Turns still running: counted when they end. */
  running: number;
  /** Ended turns with nothing recorded: they ran before the hive counted tokens. */
  notRecorded: number;
  /** Turns cut off by a restart, whose tokens were lost with the process. */
  cutOff: number;
  /** The session's own tokens. */
  models: ModelTokens;
  /** The subagents its turns started, in the order of their turns, then of their calls. */
  subagents: TokensSubagent[];
}

/** One visit to a lane, or the turns from before visits were recorded. */
export interface TokensRound {
  /** 1, 2… per lane; null for "Before rounds were recorded". */
  n: number | null;
  /** The open amendment's number when the visit began, for the "Amendment n" chip. */
  amendment: number | null;
  /** ISO time the visit began; for the n-null round, when its first session started. */
  startedAt: string;
  /** ISO time it ended, or null while the card is still there; for the n-null round, the last time known about it. */
  endedAt: string | null;
  rows: TokensRow[];
}

export interface TokensLane {
  lane: Lane;
  /** Oldest first. */
  rounds: TokensRound[];
}

/** GET /api/cards/:id/tokens: the lanes the card has been in, in board order from Refine to Ship. */
export interface CardTokens {
  lanes: TokensLane[];
}

// ---------- Sums ----------

export const NO_TOKENS: Readonly<TokenCounts> = Object.freeze({ input: 0, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 });

export function addCounts(a: TokenCounts, b: TokenCounts): TokenCounts {
  return {
    input: a.input + b.input,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h,
    cacheRead: a.cacheRead + b.cacheRead,
    output: a.output + b.output,
  };
}

/** Every token of the counts: input, cache write, cache read and output (`cacheWrite1h` is inside `cacheWrite`). */
export function totalTokens(c: TokenCounts): number {
  return c.input + c.cacheWrite + c.cacheRead + c.output;
}

/** Two sets of tokens by model, added model by model. */
export function addModels(a: ModelTokens, b: ModelTokens): ModelTokens {
  const out: ModelTokens = { ...a };
  for (const [model, counts] of Object.entries(b)) out[model] = addCounts(out[model] ?? NO_TOKENS, counts);
  return out;
}

/** One model's dollars at API list prices, or null when the table has no price for it. */
export function modelDollars(model: string, c: TokenCounts): number | null {
  const p = priceFor(model);
  if (!p) return null;
  const write5m = c.cacheWrite - c.cacheWrite1h;
  return (c.input * p.input + write5m * p.cacheWrite5m + c.cacheWrite1h * p.cacheWrite1h + c.cacheRead * p.cacheRead + c.output * p.output) / 1e6;
}

/** The dollars of every priced model. A model with no price adds to {@link unpricedTokens}, never to the dollars. */
export function dollars(models: ModelTokens): number {
  let sum = 0;
  for (const [model, counts] of Object.entries(models)) sum += modelDollars(model, counts) ?? 0;
  return sum;
}

/** The tokens of models the price table has no entry for. */
export function unpricedTokens(models: ModelTokens): number {
  let sum = 0;
  for (const [model, counts] of Object.entries(models)) if (!priceFor(model)) sum += totalTokens(counts);
  return sum;
}

/** How many turns of a row, round, lane or card were recorded, are running, or weren't recorded. */
export interface TurnTally {
  recorded: number;
  running: number;
  /** Ended with nothing recorded, from before the hive counted tokens; a session with no turn rows counts as one. */
  notRecorded: number;
  cutOff: number;
}

/** The figures of a row, round, lane or card: only what was recorded. */
export interface TokensTotals {
  /** Tokens by model, sessions' and subagents' together. */
  models: ModelTokens;
  /** Every model's tokens added up. */
  counts: TokenCounts;
  /** `totalTokens(counts)`. */
  tokens: number;
  /** Dollars at API list prices, of the priced models only. */
  dollars: number;
  /** Tokens of models with no price, left out of `dollars`. */
  unpriced: number;
  turns: TurnTally;
}

function totalsOf(models: ModelTokens, turns: TurnTally): TokensTotals {
  const counts = Object.values(models).reduce(addCounts, NO_TOKENS);
  return { models, counts, tokens: totalTokens(counts), dollars: dollars(models), unpriced: unpricedTokens(models), turns };
}

function addTally(a: TurnTally, b: TurnTally): TurnTally {
  return {
    recorded: a.recorded + b.recorded,
    running: a.running + b.running,
    notRecorded: a.notRecorded + b.notRecorded,
    cutOff: a.cutOff + b.cutOff,
  };
}

const NO_TURNS: TurnTally = { recorded: 0, running: 0, notRecorded: 0, cutOff: 0 };

function addTotals(list: TokensTotals[]): TokensTotals {
  return totalsOf(
    list.reduce<ModelTokens>((m, t) => addModels(m, t.models), {}),
    list.reduce((t, x) => addTally(t, x.turns), NO_TURNS),
  );
}

/** A row's turns: a session with no turn rows is one turn that wasn't recorded. */
export function rowTally(row: TokensRow): TurnTally {
  if (row.turns === null) return { recorded: 0, running: 0, notRecorded: 1, cutOff: 0 };
  return {
    recorded: Math.max(0, row.turns - row.running - row.notRecorded - row.cutOff),
    running: row.running,
    notRecorded: row.notRecorded,
    cutOff: row.cutOff,
  };
}

/** A row's figures, its own and its subagents' together, as its round adds them up. */
export function rowTotals(row: TokensRow): TokensTotals {
  const models = row.subagents.reduce((m, s) => addModels(m, s.models), row.models);
  return totalsOf(models, rowTally(row));
}

/** The figures of a session's own tokens, or of one subagent's, without the rest of its row. */
export function modelTotals(models: ModelTokens): TokensTotals {
  return totalsOf(models, NO_TURNS);
}

export function roundTotals(round: TokensRound): TokensTotals {
  return addTotals(round.rows.map(rowTotals));
}

export function laneTotals(lane: TokensLane): TokensTotals {
  return addTotals(lane.rounds.map(roundTotals));
}

/** Where in the card a round is. */
export interface RoundRef {
  lane: Lane;
  /** The round's n; null for "Before rounds were recorded". */
  n: number | null;
}

export interface CardTokenTotals extends TokensTotals {
  /** How many sessions ran, each counted once however many rounds it spans. */
  sessions: number;
  /** How many subagent rows there are. */
  subagents: number;
  /** The rounds with a turn running now, and how many, in board order. */
  runningIn: (RoundRef & { turns: number })[];
  /** The rounds with turns that weren't recorded or were cut off, in board order. */
  notRecordedIn: RoundRef[];
}

/** The card's figures: the sum of its lanes, which are the sums of their rounds. */
export function cardTotals(card: CardTokens): CardTokenTotals {
  const sum = addTotals(card.lanes.map(laneTotals));
  const sessions = new Set<string>();
  let subagents = 0;
  const runningIn: CardTokenTotals["runningIn"] = [];
  const notRecordedIn: RoundRef[] = [];
  for (const lane of card.lanes) {
    for (const round of lane.rounds) {
      for (const row of round.rows) {
        sessions.add(row.sessionId);
        subagents += row.subagents.length;
      }
      const t = roundTotals(round).turns;
      if (t.running > 0) runningIn.push({ lane: lane.lane, n: round.n, turns: t.running });
      if (t.notRecorded + t.cutOff > 0) notRecordedIn.push({ lane: lane.lane, n: round.n });
    }
  }
  return { ...sum, sessions: sessions.size, subagents, runningIn, notRecordedIn };
}
