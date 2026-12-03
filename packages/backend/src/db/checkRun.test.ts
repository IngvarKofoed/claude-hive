// The Check round under way and the tester's part of a round as the database keeps them
// (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, Data and API).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CheckRun } from "@hive/shared";
import { HiveDb, testerOf, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "ideas", state: "needs-you",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

const run: CheckRun = {
  round: 2, reviewer: { summary: "Fine.", bugs: [], smallBugs: [], issues: [] }, bullets: ["Open it."], url: "http://localhost:5213/",
};

describe("Card.checkRun and CheckRound.tester", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
  });
  afterEach(() => db.close());

  it("reads a round stored before the tester as tester: null, and one from before small bugs as having none", () => {
    db.insertCard(card("c1", { lane: "check" }));
    // As the column held it before the tester and small bugs: no `tester` or `smallBugs` field at all.
    db.db.prepare("UPDATE cards SET check_round = ? WHERE id = ?")
      .run(JSON.stringify({ round: 1, summary: "Old.", bugs: [] }), "c1");
    expect(db.getCard("c1")!.check).toEqual({ round: 1, summary: "Old.", bugs: [], smallBugs: [], tester: null });
  });

  it("reads a round under way stored before small bugs as having none", () => {
    db.insertCard(card("c1", { lane: "check" }));
    const { smallBugs: _, ...oldReviewer } = run.reviewer!;
    db.db.prepare("UPDATE cards SET check_run = ? WHERE id = ?").run(JSON.stringify({ ...run, reviewer: oldReviewer }), "c1");
    expect(db.getCard("c1")!.checkRun).toEqual(run);
  });

  it("stores the round under way, and keeps it while the card stays in Check", () => {
    db.insertCard(card("c1", { lane: "check" }));
    expect(db.getCard("c1")!.checkRun).toBeNull();
    db.updateCard("c1", { checkRun: run });
    expect(db.getCard("c1")!.checkRun).toEqual(run);
    db.updateCard("c1", { state: "needs-you", lane: "check" });
    expect(db.getCard("c1")!.checkRun).toEqual(run);
  });

  it("clears the round under way whenever the card leaves Check", () => {
    db.insertCard(card("c1", { lane: "check" }));
    db.updateCard("c1", { checkRun: run });
    db.updateCard("c1", { lane: "build" });
    expect(db.getCard("c1")!.checkRun).toBeNull();
  });

  it("lets a patch that changes the lane set the round itself", () => {
    db.insertCard(card("c1", { lane: "build" }));
    db.updateCard("c1", { lane: "check", checkRun: run });
    expect(db.getCard("c1")!.checkRun).toEqual(run);
  });
});

describe("a round's tester part as stored", () => {
  it("reads a tester part stored without issues as having none, and keeps the ones it has", () => {
    const part = {
      outcome: "checked", reason: "", summary: "", bullets: [], mockup: null, app: [], shared: [],
    };
    expect(testerOf(part)).toEqual({ ...part, issues: [] });
    const issue = { where: "Outcome", problem: "Bullet 2 can't be carried out.", guess: "Skipped." };
    expect(testerOf({ ...part, issues: [issue] })!.issues).toEqual([issue]);
    expect(testerOf(null)).toBeNull();
    expect(testerOf(undefined)).toBeNull();
  });
});
