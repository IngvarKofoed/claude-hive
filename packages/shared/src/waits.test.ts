import { describe, expect, it } from "vitest";
import { planWaitMessage, planWaitNow, planWaitWords, startWaitReason, stillWaits, waitingChain, type ChainCard } from "./waits";

describe("stillWaits", () => {
  it("is false for no link, a deleted card and a card in Done", () => {
    expect(stillWaits(null)).toBe(false);
    expect(stillWaits(undefined)).toBe(false);
    expect(stillWaits({ id: "a", title: null, lane: null })).toBe(false);
    expect(stillWaits({ id: "a", title: "A", lane: "done" })).toBe(false);
  });

  it("is true for a card that isn't on main yet", () => {
    expect(stillWaits({ id: "a", title: "A", lane: "build" })).toBe(true);
    expect(stillWaits({ id: "a", title: "A", lane: "ideas" })).toBe(true);
    expect(stillWaits({ id: "a", title: "A", lane: "ship" })).toBe(true);
  });
});

describe("startWaitReason", () => {
  it("names the card in the spec's words", () => {
    expect(startWaitReason("Phase 1")).toBe("Start waits until “Phase 1” is on main.");
  });
});

describe("waitingChain", () => {
  const cards: ChainCard[] = [
    { id: "root", title: "Root", lane: "build", waitsFor: null },
    { id: "b", title: "B", lane: "ideas", waitsFor: "root" },
    { id: "c", title: "C", lane: "ideas", waitsFor: { id: "b" } },
    { id: "d", title: "D", lane: "ideas", waitsFor: "root" },
    // Started: no longer part of any chain.
    { id: "e", title: "E", lane: "refine", waitsFor: "root" },
    // Waits for E, which started, so it's not in root's chain.
    { id: "f", title: "F", lane: "ideas", waitsFor: "e" },
    { id: "other", title: "Other", lane: "ideas", waitsFor: null },
  ];

  it("walks breadth-first, in input order within a level, with the idea each waits through", () => {
    expect(waitingChain("root", cards)).toEqual([
      { id: "b", title: "B", through: null },
      { id: "d", title: "D", through: null },
      { id: "c", title: "C", through: { id: "b", title: "B" } },
    ]);
  });

  it("follows only cards in Ideas", () => {
    expect(waitingChain("root", cards).map((e) => e.id)).not.toContain("e");
    expect(waitingChain("e", cards)).toEqual([{ id: "f", title: "F", through: null }]);
  });

  it("is empty for a card in Done, and for a card nothing waits for", () => {
    const done = cards.map((c) => (c.id === "root" ? { ...c, lane: "done" as const } : c));
    expect(waitingChain("root", done)).toEqual([]);
    expect(waitingChain("other", cards)).toEqual([]);
  });

  it("doesn't loop on links that point back", () => {
    const loop: ChainCard[] = [
      { id: "x", title: "X", lane: "ideas", waitsFor: "y" },
      { id: "y", title: "Y", lane: "ideas", waitsFor: "x" },
    ];
    expect(waitingChain("x", loop)).toEqual([{ id: "y", title: "Y", through: null }]);
  });
});

// docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, The wait line; every planner turn brings in the latest
// main since docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md, so Retry is the way on once the code landed.
describe("planWaitWords", () => {
  const LEAD = "The plan has to wait for code that isn't in this card's worktree.";

  it("names the card that brings the code, and advises Retry once it lands, or Park until then", () => {
    const words = planWaitWords({ missing: "The lanes editor's step list", title: "Editor: lanes and steps" });
    expect(words).toEqual({
      lead: LEAD,
      missing: "The lanes editor's step list.",
      comesWith: "It comes with “Editor: lanes and steps”.",
      advice: "Retry once “Editor: lanes and steps” has landed: every planner turn first brings in the latest main. Or " +
        "Park the card: in Ideas it waits for that card, turns ready on Home once it's on main, and starts again from its idea.",
    });
    expect(planWaitMessage(words)).toBe(`${LEAD} The lanes editor's step list. It comes with “Editor: lanes and steps”. ${words.advice}`);
  });

  it("says a card that landed is on main now, and advises Retry", () => {
    const words = planWaitWords({ missing: "The lanes editor's step list", title: "Editor: lanes and steps", landed: true });
    expect(words.comesWith).toBe("It comes with “Editor: lanes and steps”.");
    expect(words.advice).toBe("“Editor: lanes and steps” is on main now, so Retry: every planner turn first brings in the latest main.");
  });

  it("without a card, says nothing it comes with and advises Retry once the code is on main, or Park", () => {
    const words = planWaitWords({ missing: "  Barley's acceptance API.  ", title: null });
    expect(words.comesWith).toBeNull();
    expect(words.missing).toBe("Barley's acceptance API.");
    expect(words.advice).toBe(
      "Retry once that code is on main: every planner turn first brings in the latest main. Or Park the card, and Start " +
        "it again from its idea then.",
    );
    expect(planWaitMessage(words)).toBe(`${LEAD} Barley's acceptance API. ${words.advice}`);
    // `landed` means nothing without a card.
    expect(planWaitWords({ missing: "X", title: null, landed: true }).advice).toBe(words.advice);
  });
});

describe("planWaitNow", () => {
  const stored = "The words as they were written.";
  it("builds the words again from the named card as it is now", () => {
    const card = { id: "c2", title: "Editor", lane: "done" as const };
    expect(planWaitNow(stored, { missing: "The editor", card })).toBe(
      planWaitMessage(planWaitWords({ missing: "The editor", title: "Editor", landed: true })),
    );
    expect(planWaitNow(stored, { missing: "The editor", card: { ...card, lane: "build" } })).toBe(
      planWaitMessage(planWaitWords({ missing: "The editor", title: "Editor" })),
    );
  });

  it("keeps the stored message with no card, or a card that's gone", () => {
    expect(planWaitNow(stored, { missing: "The editor", card: null })).toBe(stored);
    expect(planWaitNow(stored, { missing: "The editor", card: { id: "c2", title: null, lane: null } })).toBe(stored);
  });
});
