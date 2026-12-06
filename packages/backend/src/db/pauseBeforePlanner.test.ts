// Card.pauseBeforePlanner as the database keeps it (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md,
// The switch on the card): off on a new card, set and cleared in place, cleared by any lane change that doesn't set it.
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "spec", state: "needs-you",
    branch: `hive/${id}`, worktreePath: `/repo/.claude/worktrees/${id}`, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

const project = { id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" as const, notify: true };

describe("Card.pauseBeforePlanner", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject(project);
  });
  afterEach(() => db.close());

  it("reads false on a new card", () => {
    db.insertCard(card("c1"));
    expect(db.getCard("c1")!.pauseBeforePlanner).toBe(false);
  });

  it("is set and cleared without a lane change", () => {
    db.insertCard(card("c1"));
    db.updateCard("c1", { pauseBeforePlanner: true });
    expect(db.getCard("c1")!.pauseBeforePlanner).toBe(true);
    // A patch for the same lane isn't a lane change.
    db.updateCard("c1", { lane: "spec", state: "working" });
    expect(db.getCard("c1")!.pauseBeforePlanner).toBe(true);
    db.updateCard("c1", { pauseBeforePlanner: false });
    expect(db.getCard("c1")!.pauseBeforePlanner).toBe(false);
  });

  it("is cleared by a lane change, sign-off's move to Plan with its pause included", () => {
    db.insertCard(card("c1"));
    db.updateCard("c1", { pauseBeforePlanner: true });
    db.updateCard("c1", { lane: "plan", paused: true, state: "needs-you" });
    expect(db.getCard("c1")!).toMatchObject({ lane: "plan", paused: true, pauseBeforePlanner: false });
  });

  it("is cleared when the card is parked to Ideas", () => {
    db.insertCard(card("c1"));
    db.updateCard("c1", { pauseBeforePlanner: true });
    db.updateCard("c1", { lane: "ideas", parkedAt: "2026-12-06T10:00:00.000Z" });
    expect(db.getCard("c1")!.pauseBeforePlanner).toBe(false);
  });

  it("keeps the value a lane-changing patch gives", () => {
    db.insertCard(card("c1", { lane: "plan" }));
    db.updateCard("c1", { lane: "spec", pauseBeforePlanner: true });
    expect(db.getCard("c1")!).toMatchObject({ lane: "spec", pauseBeforePlanner: true });
  });
});

describe("pause_before_planner on an older database", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-pause-switch-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("adds the column at 0 for the cards already there", () => {
    const path = join(dir, "hive.db");
    const old = new HiveDb(path);
    old.insertProject(project);
    old.insertCard(card("c1"));
    old.close();
    const raw = new Database(path);
    raw.exec("ALTER TABLE cards DROP COLUMN pause_before_planner");
    raw.close();

    const reopened = new HiveDb(path);
    expect(reopened.getCard("c1")!.pauseBeforePlanner).toBe(false);
    reopened.updateCard("c1", { pauseBeforePlanner: true });
    expect(reopened.getCard("c1")!.pauseBeforePlanner).toBe(true);
    reopened.close();
  });
});
