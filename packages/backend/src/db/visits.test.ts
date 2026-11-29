// Lane visits and the turn columns (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, What the hive
// stores): every lane change opens a visit, and every turn counts in the visit open when it started.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "ideas", state: "needs-you",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

const lanes = (db: HiveDb, cardId: string) =>
  db.visitsFor(cardId).map((v) => [v.lane, v.n, v.leftAt === null ? "open" : "closed", v.amendmentId]);

describe("lane visits", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
  });
  afterEach(() => db.close());

  it("opens Ideas round 1 with the card", () => {
    db.insertCard(card("c1"));
    expect(lanes(db, "c1")).toEqual([["ideas", 1, "open", null]]);
  });

  it("closes the open visit on a lane change and opens the next, numbered per card and lane", () => {
    db.insertCard(card("c1"));
    db.insertCard(card("c2"));
    for (const lane of ["refine", "spec", "plan", "build", "check", "build", "check"] as const) db.updateCard("c1", { lane });
    db.updateCard("c2", { lane: "refine" });
    expect(lanes(db, "c1")).toEqual([
      ["ideas", 1, "closed", null],
      ["refine", 1, "closed", null],
      ["spec", 1, "closed", null],
      ["plan", 1, "closed", null],
      ["build", 1, "closed", null],
      ["check", 1, "closed", null],
      ["build", 2, "closed", null],
      ["check", 2, "open", null],
    ]);
    expect(lanes(db, "c2")).toEqual([["ideas", 1, "closed", null], ["refine", 1, "open", null]]);
    const [first, second] = db.visitsFor("c1");
    expect(first!.leftAt).not.toBeNull();
    expect(second!.enteredAt >= first!.leftAt!).toBe(true);
  });

  it("opens nothing for a patch that keeps the lane, or doesn't name one", () => {
    db.insertCard(card("c1"));
    db.updateCard("c1", { lane: "refine" });
    db.updateCard("c1", { lane: "refine", state: "working" });
    db.updateCard("c1", { state: "needs-you" });
    db.updateCard("c1", { title: "Renamed" });
    expect(lanes(db, "c1")).toEqual([["ideas", 1, "closed", null], ["refine", 1, "open", null]]);
  });

  it("gives Spec the amendment amend()'s single patch sets, and Try it none once moveToTryIt clears it", () => {
    db.insertCard(card("c1", { lane: "tryit" }));
    // amend(): the amendment row and the move in one transaction, the lane and the amendment in one patch.
    db.transaction(() => {
      db.insertAmendment({ id: "a1", cardId: "c1", words: "Make it 32.", points: [], base: "abc" });
      db.updateCard("c1", { lane: "spec", amendment: "a1", reviewedSpecHash: null });
    });
    db.updateCard("c1", { lane: "plan" });
    // moveToTryIt(): the amendment closes as the card enters Try it.
    db.updateCard("c1", { lane: "tryit", shipAfterCheck: false, amendment: null });
    expect(lanes(db, "c1")).toEqual([
      ["tryit", 1, "closed", null],
      ["spec", 1, "closed", "a1"],
      ["plan", 1, "closed", "a1"],
      ["tryit", 2, "open", null],
    ]);
  });

  it("stores the card's open visit on a new turn, and what an ended turn used", () => {
    db.insertCard(card("c1", { lane: "build", worktreePath: "/w" }));
    db.insertSession({ id: "s1", cardId: "c1", lane: "build", role: "developer", kind: "work" });
    const build = db.visitsFor("c1").at(-1)!;
    const t1 = db.insertTurn("s1", "hive", null);
    expect(t1.visitId).toBe(build.id);
    expect(t1.usage).toBeNull();

    // A turn that ends after the card moved on still counts in the visit it started in.
    db.updateCard("c1", { lane: "check" });
    const usage = { own: { "claude-opus-5-5": { input: 1, cacheWrite: 2, cacheWrite1h: 0, cacheRead: 3, output: 4 } }, subagents: [] };
    db.endTurn(t1.id, "report: done", usage);
    const t2 = db.insertTurn("s1", "hive", "Spec keeper · batch");
    expect(db.turnsForCard("c1").map((t) => [t.id, t.visitId, t.usage])).toEqual([
      [t1.id, build.id, usage],
      [t2.id, db.visitsFor("c1").at(-1)!.id, null],
    ]);
  });

  it("keeps usage null for a turn ended without a count, and for one cut off at startup", () => {
    db.insertCard(card("c1", { lane: "build", worktreePath: "/w" }));
    db.insertSession({ id: "s1", cardId: "c1", lane: "build", role: "developer", kind: "work" });
    const t1 = db.insertTurn("s1", "hive", null);
    db.endTurn(t1.id, "ended", null);
    db.insertTurn("s1", "hive", null);
    db.endOpenTurns("cut off");
    expect(db.turnsForCard("c1").map((t) => [t.outcome, t.usage])).toEqual([["ended", null], ["cut off", null]]);
  });

  it("deletes the card's visits with the card", () => {
    db.insertCard(card("c1"));
    db.insertCard(card("c2"));
    db.updateCard("c1", { lane: "refine" });
    db.deleteCard("c1");
    expect(db.visitsFor("c1")).toEqual([]);
    expect(db.visitsFor("c2")).toHaveLength(1);
  });
});

describe("the startup backfill of lane visits", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-visits-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("opens a visit for older cards outside Ideas and Done, and only once", () => {
    const path = join(dir, "hive.db");
    let db = new HiveDb(path);
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
    db.insertCard(card("ideas"));
    db.insertCard(card("build", { lane: "build" }));
    db.insertCard(card("check", { lane: "check" }));
    db.insertCard(card("done", { lane: "done" }));
    db.insertSession({ id: "s1", cardId: "build", lane: "build", role: "developer", kind: "work" });
    // Cards from before visits were recorded: none of them has a visit, and nor do their turns.
    db.db.prepare("DELETE FROM lane_visits").run();
    db.db.prepare("UPDATE cards SET amendment = 'a1' WHERE id = 'check'").run();
    const old = db.insertTurn("s1", "hive", null);
    expect(old.visitId).toBeNull();
    db.close();

    db = new HiveDb(path);
    expect(lanes(db, "ideas")).toEqual([]);
    expect(lanes(db, "done")).toEqual([]);
    expect(lanes(db, "build")).toEqual([["build", 1, "open", null]]);
    expect(lanes(db, "check")).toEqual([["check", 1, "open", "a1"]]);
    expect(db.turnsForCard("build")[0]!.visitId).toBeNull();
    expect(db.insertTurn("s1", "hive", null).visitId).toBe(db.visitsFor("build")[0]!.id);
    db.close();

    db = new HiveDb(path);
    expect(lanes(db, "build")).toEqual([["build", 1, "open", null]]);
    expect(lanes(db, "check")).toEqual([["check", 1, "open", "a1"]]);
    db.close();
  });
});
