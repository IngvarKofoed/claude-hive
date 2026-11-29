import { describe, expect, it } from "vitest";
import {
  cardTotals,
  dollars,
  laneTotals,
  modelDollars,
  priceFor,
  roundTotals,
  rowTotals,
  totalTokens,
  unpricedTokens,
  type CardTokens,
  type TokenCounts,
  type TokensRow,
} from "./prices";

const counts = (input: number, cacheWrite: number, cacheRead: number, output: number, cacheWrite1h = 0): TokenCounts => ({
  input,
  cacheWrite,
  cacheWrite1h,
  cacheRead,
  output,
});

const row = (over: Partial<TokensRow> = {}): TokensRow => ({
  role: "developer",
  sessionId: "s1",
  sessionLabel: null,
  ride: null,
  turns: 1,
  running: 0,
  notRecorded: 0,
  cutOff: 0,
  models: {},
  subagents: [],
  ...over,
});

describe("priceFor", () => {
  it("finds a model with a date or [1m] suffix by the longest id it starts with", () => {
    expect(priceFor("claude-opus-5-5")?.name).toBe("Opus 5.5");
    expect(priceFor("claude-opus-5-5[1m]")?.name).toBe("Opus 5.5");
    expect(priceFor("claude-haiku-5-5-20261101")?.name).toBe("Haiku 5.5");
    expect(priceFor("claude-opus-4-1")).toBeNull();
    expect(priceFor("<synthetic>")).toBeNull();
  });
});

describe("dollars", () => {
  it("prices 1-hour cache writes at the 1-hour rate, and the rest of the cache writes at the 5-minute rate", () => {
    // Opus 5.5: input 4, 5-min write 5, 1-h write 8, read 0.20, output 20 per million
    const c = counts(1_000_000, 3_000_000, 10_000_000, 1_000_000, 1_000_000);
    expect(modelDollars("claude-opus-5-5", c)).toBeCloseTo(4 + 2 * 5 + 1 * 8 + 10 * 0.2 + 20, 10);
  });

  it("leaves a model with no price out of the dollars and counts its tokens as unpriced", () => {
    const models = { "claude-sonnet-5-5": counts(1_000_000, 0, 0, 0), "claude-mystery-9": counts(100, 200, 300, 400) };
    expect(dollars(models)).toBeCloseTo(2, 10);
    expect(unpricedTokens(models)).toBe(1000);
    expect(modelDollars("claude-mystery-9", models["claude-mystery-9"]!)).toBeNull();
  });

  it("counts every kind of token once in the total, 1-hour writes inside cache write", () => {
    expect(totalTokens(counts(1, 10, 100, 1000, 5))).toBe(1111);
  });
});

describe("sums", () => {
  const card: CardTokens = {
    lanes: [
      {
        lane: "refine",
        rounds: [
          {
            n: 1,
            amendment: null,
            startedAt: "2026-11-29T09:00:00Z",
            endedAt: "2026-11-29T09:30:00Z",
            rows: [
              row({ role: "product-owner", sessionId: "po", turns: 3, models: { "claude-opus-5-5": counts(100, 1000, 10_000, 50) } }),
              row({ role: "setup", sessionId: "setup", models: { "claude-sonnet-5-5": counts(10, 100, 1000, 5) } }),
            ],
          },
        ],
      },
      {
        lane: "build",
        rounds: [
          {
            n: 1,
            amendment: null,
            startedAt: "2026-11-29T10:00:00Z",
            endedAt: "2026-11-29T11:00:00Z",
            rows: [
              row({
                sessionId: "dev",
                models: { "claude-opus-5-5": counts(200, 2000, 20_000, 100) },
                subagents: [
                  { id: "t1", label: "Chunk 2", type: "general-purpose", models: { "claude-sonnet-5-5": counts(20, 200, 2000, 10) } },
                  { id: "t2", label: "Explore", type: "Explore", models: { "claude-haiku-5-5": counts(1, 2, 3, 4) } },
                ],
              }),
            ],
          },
          {
            n: 2,
            amendment: 1,
            startedAt: "2026-11-29T12:00:00Z",
            endedAt: null,
            rows: [row({ sessionId: "dev", turns: 2, running: 1, models: { "claude-opus-5-5": counts(5, 5, 5, 5) } })],
          },
        ],
      },
      {
        lane: "spec",
        rounds: [
          {
            n: null,
            amendment: null,
            startedAt: "2026-11-28T09:00:00Z",
            endedAt: "2026-11-28T10:00:00Z",
            rows: [row({ role: "spec-writer", sessionId: "sw", turns: null })],
          },
          {
            n: 1,
            amendment: null,
            startedAt: "2026-11-29T09:40:00Z",
            endedAt: "2026-11-29T09:50:00Z",
            rows: [row({ role: "spec-writer", sessionId: "sw", turns: 2, cutOff: 1, models: { "claude-opus-5-5": counts(1, 1, 1, 1) } })],
          },
        ],
      },
    ],
  };

  it("adds a row's subagents to its own figures", () => {
    const t = rowTotals(card.lanes[1]!.rounds[0]!.rows[0]!);
    expect(t.tokens).toBe(22_300 + 2230 + 10);
    expect(Object.keys(t.models).sort()).toEqual(["claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5"]);
  });

  it("makes each lane the sum of its rounds, and the card the sum of its lanes", () => {
    const lanes = card.lanes.map(laneTotals);
    for (const [i, lane] of card.lanes.entries()) {
      const rounds = lane.rounds.map(roundTotals);
      expect(lanes[i]!.tokens).toBe(rounds.reduce((s, r) => s + r.tokens, 0));
      expect(lanes[i]!.dollars).toBeCloseTo(rounds.reduce((s, r) => s + r.dollars, 0), 10);
    }
    const total = cardTotals(card);
    expect(total.tokens).toBe(lanes.reduce((s, l) => s + l.tokens, 0));
    expect(total.dollars).toBeCloseTo(lanes.reduce((s, l) => s + l.dollars, 0), 10);
    expect(total.counts.input).toBe(100 + 10 + 200 + 20 + 1 + 5 + 1);
  });

  it("counts sessions once, subagents, and where turns run or weren't recorded", () => {
    const total = cardTotals(card);
    expect(total.sessions).toBe(4);
    expect(total.subagents).toBe(2);
    expect(total.runningIn).toEqual([{ lane: "build", n: 2, turns: 1 }]);
    expect(total.notRecordedIn).toEqual([{ lane: "spec", n: null }, { lane: "spec", n: 1 }]);
    expect(total.turns).toEqual({ recorded: 3 + 1 + 1 + 1 + 1, running: 1, notRecorded: 1, cutOff: 1 });
  });
});
