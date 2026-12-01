import {
  LANES,
  cardTotals,
  modelTotals,
  priceFor,
  roundTotals,
  totalTokens,
  type CardTokens,
  type CardTokenTotals,
  type ModelTokens,
  type RoundRef,
  type TokensRound,
} from "@hive/shared";
import { startedText } from "./sessionWords";

/** The dash for a figure that doesn't exist: a model with no price, a round with nothing recorded. */
export const NO_FIGURE = "–";

/** "≈ $1.34", "< $0.01" for a sliver, "≈ $0.00" for nothing. */
export function approxDollars(x: number): string {
  if (x > 0 && x < 0.01) return "< $0.01";
  return `≈ $${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "850", "1.2k", "148k", "1.72M", "12.4M". */
export function tokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${n < 1e4 ? (n / 1000).toFixed(1) : Math.round(n / 1000)}k`;
  return `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)}M`;
}

/** "1,234,567 tokens", for a title attribute. */
export function exactTokens(n: number): string {
  return `${n.toLocaleString("en-US")} tokens`;
}

/** "< 1 min", "2 min", "48 min", "1 h 31 min", "2 h", and past 24 h "1 d 2 h", "1 d". */
export function minutesText(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes >= 24 * 60) {
    const days = Math.floor(minutes / (24 * 60));
    const hours = Math.floor((minutes % (24 * 60)) / 60);
    return hours ? `${days} d ${hours} h` : `${days} d`;
  }
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
}

/**
 * A round's time: "26 Nov 09:12 · 48 min", "26 Nov 15:24 · since 12 min" while it's open. The round of turns from before
 * rounds were recorded has only its start.
 */
export function roundWhen(round: Pick<TokensRound, "n" | "startedAt" | "endedAt">, now: number | Date): string {
  const start = startedText(round.startedAt);
  if (round.n === null) return start;
  const from = new Date(round.startedAt).getTime();
  const to = round.endedAt ? new Date(round.endedAt).getTime() : new Date(now).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return start;
  return `${start} · ${round.endedAt ? "" : "since "}${minutesText(to - from)}`;
}

/** "1 turn", "3 turns". */
export const turnWord = (n: number) => `${n} ${n === 1 ? "turn" : "turns"}`;
export const roundWord = (n: number) => `${n} ${n === 1 ? "round" : "rounds"}`;

/** A model as the page names it: its family ("Opus"), or the raw id when the price table doesn't know it. */
export const modelLabel = (model: string) => priceFor(model)?.family ?? model;

/** The model's tokens and dollars on one line, as the model cell's title and the card's By model line have them. */
function modelShare(model: string, models: ModelTokens): string {
  const t = modelTotals({ [model]: models[model]! });
  return `${modelLabel(model)}: ${tokenCount(t.tokens)} tokens, ${t.unpriced > 0 ? NO_FIGURE : approxDollars(t.dollars)}`;
}

export interface ModelCell {
  /** The model with the most tokens: "Opus"; the dash when there's none. */
  main: string;
  /** The other models, once each: "Haiku". */
  more: string[];
  /** The split by model, one per line; null when there's only one. */
  title: string | null;
}

/** The Model column: the main model by family, "+ Haiku" for the others, and a title that splits them. */
export function modelCell(models: ModelTokens): ModelCell {
  const ids = Object.keys(models).sort((a, b) => totalTokens(models[b]!) - totalTokens(models[a]!));
  if (ids.length === 0) return { main: NO_FIGURE, more: [], title: null };
  const main = modelLabel(ids[0]!);
  const more = [...new Set(ids.slice(1).map(modelLabel))].filter((name) => name !== main);
  return { main, more, title: ids.length > 1 ? ids.map((id) => modelShare(id, models)).join("\n") : null };
}

/** A model's figure in the dollars column: the dash when it has no price. */
export const dollarsCell = (t: { dollars: number; unpriced: number }) =>
  t.unpriced > 0 && t.dollars === 0 ? NO_FIGURE : approxDollars(t.dollars);

/** The card's By model line: each model by dollars, then tokens, highest first. */
export function byModel(models: ModelTokens): { model: string; label: string; tokens: number; dollars: string }[] {
  return Object.keys(models)
    .map((model) => ({ model, t: modelTotals({ [model]: models[model]! }) }))
    .sort((a, b) => b.t.dollars - a.t.dollars || b.t.tokens - a.t.tokens)
    .map(({ model, t }) => ({
      model,
      label: modelLabel(model),
      tokens: t.tokens,
      dollars: t.unpriced > 0 ? NO_FIGURE : approxDollars(t.dollars),
    }));
}

/** "A, B and C". */
export function listText(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const laneName = (lane: string) => LANES.find((l) => l.id === lane)?.name ?? lane;
const placeText = (ref: RoundRef) =>
  ref.n === null ? `${laneName(ref.lane)} before rounds were recorded` : `${laneName(ref.lane)} round ${ref.n}`;

/** "▶ 2 turns running in Check round 2. Their tokens are counted when they end."; null when none runs. */
export function runningNote(totals: Pick<CardTokenTotals, "runningIn">): string | null {
  if (totals.runningIn.length === 0) return null;
  const turns = totals.runningIn.reduce((n, r) => n + r.turns, 0);
  return `▶ ${turnWord(turns)} running in ${listText(totals.runningIn.map(placeText))}. Their tokens are counted when they end.`;
}

/**
 * "Not recorded: Refine, Mockup, Spec round 1 and Plan round 1. They ran before…". A whole lane is named when none of its
 * rounds with rows has a recorded turn, otherwise its rounds. Null when everything was recorded.
 */
export function notRecordedNote(card: CardTokens, totals: Pick<CardTokenTotals, "notRecordedIn">): string | null {
  const places: string[] = [];
  let before = false;
  let cutOff = false;
  for (const lane of card.lanes) {
    const gaps = totals.notRecordedIn.filter((r) => r.lane === lane.lane);
    if (gaps.length === 0) continue;
    for (const round of lane.rounds) {
      const t = roundTotals(round).turns;
      before ||= t.notRecorded > 0;
      cutOff ||= t.cutOff > 0;
    }
    const withRows = lane.rounds.filter((r) => r.rows.length > 0);
    if (withRows.every((r) => roundTotals(r).turns.recorded === 0)) places.push(laneName(lane.lane));
    else places.push(...gaps.map(placeText));
  }
  if (places.length === 0) return null;
  const why = before && cutOff
    ? "They ran before the hive counted tokens, or a restart cut them off"
    : cutOff ? "A restart cut them off" : "They ran before the hive counted tokens";
  return `Not recorded: ${listText(places)}. ${why}, so the card used more than this.`;
}

/** The note on tokens of models with no price, or null. */
export function unpricedNote(card: CardTokens): string | null {
  const totals = cardTotals(card);
  if (totals.unpriced === 0) return null;
  const ids = Object.keys(totals.models).filter((m) => !priceFor(m));
  return `Leaves out ${totals.unpriced.toLocaleString("en-US")} tokens of models the price table has no price for: ${ids.join(", ")}.`;
}

/** "$4.00", "$0.125": prices keep the decimals they need, two at least. */
export function priceText(p: number): string {
  const fixed = p.toFixed(3);
  return `$${fixed.endsWith("0") ? p.toFixed(2) : fixed}`;
}

/** "29 Nov 2026" for a YYYY-MM-DD day. */
export function dayText(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[(m ?? 1) - 1]} ${y}`;
}
