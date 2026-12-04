// Card.paused as the database keeps it (docs/specs/2026-12-03-pause-before-build.md, While it's paused): set with
// sign-off's move to Plan, cleared by any later lane change, and added to an older database at 0.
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

describe("Card.paused", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject(project);
  });
  afterEach(() => db.close());

  it("reads false on a new card", () => {
    db.insertCard(card("c1"));
    expect(db.getCard("c1")!.paused).toBe(false);
  });

  it("keeps a pause set with the lane, and clears it on a later lane change", () => {
    db.insertCard(card("c1"));
    db.updateCard("c1", { lane: "plan", paused: true, state: "needs-you" });
    expect(db.getCard("c1")!).toMatchObject({ lane: "plan", paused: true });
    db.updateCard("c1", { state: "needs-you" });
    expect(db.getCard("c1")!.paused).toBe(true);
    db.updateCard("c1", { lane: "spec" });
    expect(db.getCard("c1")!).toMatchObject({ lane: "spec", paused: false });
  });

  it("keeps a pause set without a lane change, and lets a patch clear it", () => {
    db.insertCard(card("c1", { lane: "plan" }));
    db.updateCard("c1", { paused: true });
    expect(db.getCard("c1")!.paused).toBe(true);
    // A patch for the same lane isn't a lane change.
    db.updateCard("c1", { lane: "plan", state: "needs-you" });
    expect(db.getCard("c1")!.paused).toBe(true);
    db.updateCard("c1", { paused: false });
    expect(db.getCard("c1")!.paused).toBe(false);
  });

  it("clears it when the card is parked to Ideas", () => {
    db.insertCard(card("c1", { lane: "plan" }));
    db.updateCard("c1", { paused: true });
    db.updateCard("c1", { lane: "ideas", parkedAt: "2026-12-03T10:00:00.000Z" });
    expect(db.getCard("c1")!.paused).toBe(false);
  });
});

describe("paused on an older database", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-paused-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("adds the column at 0 for the cards already there", () => {
    const path = join(dir, "hive.db");
    const old = new HiveDb(path);
    old.insertProject(project);
    old.insertCard(card("c1", { lane: "plan" }));
    old.close();
    const raw = new Database(path);
    raw.exec("ALTER TABLE cards DROP COLUMN paused");
    raw.close();

    const reopened = new HiveDb(path);
    expect(reopened.getCard("c1")!.paused).toBe(false);
    reopened.updateCard("c1", { paused: true });
    expect(reopened.getCard("c1")!.paused).toBe(true);
    reopened.close();
  });
});
