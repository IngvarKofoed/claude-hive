// The landed events the notifier reads as waits (docs/specs/2026-12-25-notification-when-a-card-lands-on-main.md, The
// landed waits): a `landed` event at or after the cutoff, on a card that is in Done and not in the bin.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: `Card ${id}`, ideaTitle: id, ideaText: "An idea.", lane: "done", state: "needs-you",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

describe("HiveDb.landedSince", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
  });
  afterEach(() => db.close());

  const land = (id: string, at: string, commit = "abcdef0123456789") => db.addEvent(id, "landed", { commit }, `e-${id}-${at}`, at);

  it("returns a Done, unbinned card's landing at or after the cutoff, oldest first, and leaves the rest out", () => {
    db.insertCard(card("new"));
    db.insertCard(card("edge"));
    db.insertCard(card("old"));
    db.insertCard(card("bin"));
    db.insertCard(card("build", { lane: "build" }));
    land("new", "2026-12-25T12:00:00.000Z");
    land("edge", "2026-12-25T10:00:00.000Z", "1111111222222");
    land("old", "2026-12-25T09:59:59.000Z");
    land("bin", "2026-12-25T11:00:00.000Z");
    land("build", "2026-12-25T11:00:00.000Z");
    db.setBinned("bin", [], { at: "2026-12-25T11:30:00.000Z", stopped: [] });
    db.addEvent("new", "note", { text: "x" }, "other", "2026-12-25T12:30:00.000Z");
    expect(db.landedSince("2026-12-25T10:00:00.000Z")).toEqual([
      { cardId: "edge", projectId: "p", title: "Card edge", at: "2026-12-25T10:00:00.000Z", commit: "1111111222222" },
      { cardId: "new", projectId: "p", title: "Card new", at: "2026-12-25T12:00:00.000Z", commit: "abcdef0123456789" },
    ]);
  });

  it("falls back to the card's own landed commit when the event has none", () => {
    db.insertCard(card("a", { landed: { commit: "feedbeef00", base: "main", checkout: "updated" } as CardRow["landed"] }));
    db.addEvent("a", "landed", {}, "e1", "2026-12-25T12:00:00.000Z");
    expect(db.landedSince("2026-12-25T00:00:00.000Z")[0]!.commit).toBe("feedbeef00");
  });

  it("is served by the events_type index", () => {
    const raw = (db as unknown as { db: { prepare(sql: string): { all(...a: unknown[]): { detail: string }[] } } }).db;
    const plan = raw.prepare("EXPLAIN QUERY PLAN SELECT * FROM events WHERE type = 'landed' AND at >= ?").all("x");
    expect(plan.map((r) => r.detail).join(" ")).toContain("events_type");
  });
});
