import { describe, expect, it } from "vitest";
import fixture from "./fixtures/usage.json";
import { parseTips } from "./tips";

describe("parseTips (docs/specs/2026-11-29-usage-status.md, Tips)", () => {
  it("parses a real /usage text into its note and both periods, with tips and top lists", () => {
    const tips = parseTips(fixture.text);
    expect(tips.kind).toBe("parsed");
    if (tips.kind !== "parsed") return;
    expect(tips.note).toBe("Approximate · sessions on this machine only · shares overlap");
    expect(tips.periods.map((p) => [p.name, p.requests, p.sessions])).toEqual([
      ["Last 24h", 5496, 148],
      ["Last 7d", 22300, 316],
    ]);
    const [day, week] = tips.periods;
    expect(day!.tips).toEqual([
      { share: 59, title: "Start fresh when you switch tasks", detail: "run /clear" },
      { share: 56, title: "Check which models your subagents use", detail: "share covers whole sessions, not only subagents" },
      { share: 53, title: "Run fewer sessions at once", detail: "up to 13 at once" },
      { share: 29, title: "Trim ~/work/app/docs/ARCHITECTURE.md", detail: "12k tokens per request" },
    ]);
    expect(day!.tops).toEqual([
      { name: "skills", items: [{ name: "/code-review", share: 3 }, { name: "/spec", share: 2 }] },
      { name: "subagents", items: [{ name: "general-purpose", share: 4 }, { name: "spec", share: 1 }] },
      { name: "MCP servers", items: [{ name: "playwright", share: 8 }, { name: "github", share: 1 }] },
    ]);
    expect(week!.tips).toHaveLength(5);
    // A tip with no " · " has no detail.
    expect(week!.tips[3]).toEqual({ share: 23, title: 'Check which model "general-purpose" subagents use', detail: null });
    expect(week!.tops.map((t) => [t.name, t.items.length])).toEqual([
      ["skills", 4],
      ["subagents", 3],
      ["MCP servers", 1],
    ]);
  });

  it("tolerates thousands separators and no note", () => {
    const tips = parseTips(
      "What's contributing to your usage?\n\nLast 7d · 22,300 requests · 1,316 sessions\n  10%  Something\n",
    );
    expect(tips).toEqual({
      kind: "parsed",
      note: null,
      periods: [{ name: "Last 7d", requests: 22300, sessions: 1316, tips: [{ share: 10, title: "Something", detail: null }], tops: [] }],
    });
  });

  it("turns a line it doesn't know into the section's raw text", () => {
    const text = fixture.text.replace("  Top skills:", "  Something new here\n  Top skills:");
    const tips = parseTips(text);
    expect(tips.kind).toBe("raw");
    if (tips.kind !== "raw") return;
    expect(tips.text.startsWith("Approximate · sessions on this machine only")).toBe(true);
    expect(tips.text).toContain("  Something new here");
    expect(tips.text).toContain("Last 7d · 22300 requests · 316 sessions");
    expect(tips.text.endsWith("Top MCP servers: playwright 5%")).toBe(true);
  });

  it("is raw for an unknown top-list item, an indented line before any period, or an extra unindented line", () => {
    expect(parseTips(fixture.text.replace("/spec 2%", "/spec <1%")).kind).toBe("raw");
    expect(parseTips("What's contributing to your usage?\nA note\n  10%  Early tip\n").kind).toBe("raw");
    expect(parseTips(fixture.text + "\n\nExtra usage: off").kind).toBe("raw");
  });

  it("is parsed with no periods when the text has no tips section", () => {
    expect(parseTips("You are currently using your API key\n\nNothing else to show")).toEqual({
      kind: "parsed",
      note: null,
      periods: [],
    });
    expect(parseTips("")).toEqual({ kind: "parsed", note: null, periods: [] });
  });
});
