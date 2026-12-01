import { describe, expect, it } from "vitest";
import type { CardTokens, TokenCounts, TokensRow } from "@hive/shared";
import {
  approxDollars,
  byModel,
  dayText,
  exactTokens,
  minutesText,
  modelCell,
  notRecordedNote,
  priceText,
  roundWhen,
  runningNote,
  tokenCount,
  unpricedNote,
} from "./tokenWords";
import { cardTotals } from "@hive/shared";

const counts = (input: number, output = 0): TokenCounts => ({ input, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output });

describe("numbers", () => {
  it("writes dollars", () => {
    expect(approxDollars(1.339)).toBe("≈ $1.34");
    expect(approxDollars(0.004)).toBe("< $0.01");
    expect(approxDollars(0)).toBe("≈ $0.00");
    expect(approxDollars(1234.5)).toBe("≈ $1,234.50");
  });
  it("writes token counts", () => {
    expect(tokenCount(850)).toBe("850");
    expect(tokenCount(1234)).toBe("1.2k");
    expect(tokenCount(148_300)).toBe("148k");
    expect(tokenCount(1_720_000)).toBe("1.72M");
    expect(tokenCount(12_400_000)).toBe("12.4M");
    expect(exactTokens(1234567)).toBe("1,234,567 tokens");
  });
  it("writes prices and days", () => {
    expect(priceText(4)).toBe("$4.00");
    expect(priceText(0.125)).toBe("$0.125");
    expect(priceText(0.01)).toBe("$0.01");
    expect(dayText("2026-11-29")).toBe("29 Nov 2026");
  });
});

describe("rounds", () => {
  it("words durations", () => {
    expect(minutesText(48 * 60000)).toBe("48 min");
    expect(minutesText(91 * 60000)).toBe("1 h 31 min");
    expect(minutesText(2 * 60000)).toBe("2 min");
    expect(minutesText(20000)).toBe("< 1 min");
    expect(minutesText(120 * 60000)).toBe("2 h");
    expect(minutesText(26 * 3600000)).toBe("1 d 2 h");
    expect(minutesText(24 * 3600000)).toBe("1 d");
  });
  it("gives a finished round its duration and an open one 'since'", () => {
    const start = new Date(2026, 10, 26, 9, 12).toISOString();
    const end = new Date(2026, 10, 26, 10, 0).toISOString();
    expect(roundWhen({ n: 1, startedAt: start, endedAt: end }, Date.now())).toBe("26 Nov 09:12 · 48 min");
    const now = new Date(2026, 10, 26, 9, 24).getTime();
    expect(roundWhen({ n: 2, startedAt: start, endedAt: null }, now)).toBe("26 Nov 09:12 · since 12 min");
    expect(roundWhen({ n: null, startedAt: start, endedAt: null }, now)).toBe("26 Nov 09:12");
  });
});

describe("models", () => {
  it("shows the main model and the others, split in a title", () => {
    const cell = modelCell({ "claude-haiku-5-5": counts(1500), "claude-opus-5-5": counts(1_000_000, 200_000) });
    expect(cell.main).toBe("Opus");
    expect(cell.more).toEqual(["Haiku"]);
    expect(cell.title).toBe("Opus: 1.20M tokens, ≈ $8.00\nHaiku: 1.5k tokens, < $0.01");
  });
  it("shows an unpriced model by its id, with a dash for its dollars", () => {
    const cell = modelCell({ "claude-mystery-1": counts(1000), "claude-opus-5-5": counts(10) });
    expect(cell.main).toBe("claude-mystery-1");
    expect(cell.title).toContain("claude-mystery-1: 1.0k tokens, –");
    expect(modelCell({})).toEqual({ main: "–", more: [], title: null });
    expect(byModel({ "claude-mystery-1": counts(5) })[0]).toMatchObject({ label: "claude-mystery-1", dollars: "–" });
  });
  it("sorts By model by dollars", () => {
    expect(byModel({ "claude-haiku-5-5": counts(1_000_000), "claude-opus-5-5": counts(1000) }).map((m) => m.label)).toEqual(["Haiku", "Opus"]);
  });
});

const row = (over: Partial<TokensRow>): TokensRow => ({
  role: "developer", sessionId: "s", sessionLabel: null, ride: null, turns: 1, running: 0, notRecorded: 0, cutOff: 0,
  models: {}, subagents: [], ...over,
});
const round = (n: number | null, rows: TokensRow[]) => ({ n, amendment: null, startedAt: "2026-11-26T09:00:00", endedAt: null, rows });

describe("card notes", () => {
  it("names whole lanes and the rounds of a partly recorded lane", () => {
    const card: CardTokens = {
      lanes: [
        { lane: "refine", rounds: [round(null, [row({ turns: null })])] },
        { lane: "spec", rounds: [round(1, [row({ notRecorded: 1 })]), round(2, [row({ models: { "claude-opus-5-5": counts(5) } })])] },
        { lane: "check", rounds: [round(2, [row({ running: 1, turns: 1 })])] },
      ],
    };
    const totals = cardTotals(card);
    expect(notRecordedNote(card, totals)).toBe(
      "Not recorded: Refine and Spec round 1. They ran before the hive counted tokens, so the card used more than this.",
    );
    expect(runningNote(totals)).toBe("▶ 1 turn running in Check round 2. Their tokens are counted when they end.");
    expect(unpricedNote(card)).toBeNull();
  });
  it("says a restart cut the turns off when that's what lost them", () => {
    const cut: CardTokens = { lanes: [{ lane: "build", rounds: [round(2, [row({ turns: 2, cutOff: 1, models: { "claude-opus-5-5": counts(5) } })])] }] };
    expect(notRecordedNote(cut, cardTotals(cut))).toBe(
      "Not recorded: Build round 2. A restart cut them off, so the card used more than this.",
    );
    const both: CardTokens = {
      lanes: [
        { lane: "refine", rounds: [round(null, [row({ turns: null })])] },
        { lane: "build", rounds: [round(1, [row({ cutOff: 1 })])] },
      ],
    };
    expect(notRecordedNote(both, cardTotals(both))).toBe(
      "Not recorded: Refine and Build. They ran before the hive counted tokens, or a restart cut them off, so the card used more than this.",
    );
  });
  it("says what the price table leaves out", () => {
    const card: CardTokens = { lanes: [{ lane: "build", rounds: [round(1, [row({ models: { "claude-x": counts(2500) } })])] }] };
    expect(unpricedNote(card)).toBe("Leaves out 2,500 tokens of models the price table has no price for: claude-x.");
  });
});
