// The talking stamp on a pending question (docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md).
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HiveDb, type CardRow } from "./index";

function card(id: string): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "build", state: "needs-you",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false,
  };
}

function seed(db: HiveDb): void {
  db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
  db.insertCard(card("c"));
  db.insertSession({ id: "s", cardId: "c", lane: "build", role: "developer", kind: "work" });
  const question = (id: string) => ({ id, kind: "question" as const, questions: [] });
  db.insertPending({ item: question("q"), cardId: "c", sessionId: "s" });
}

describe("pending_items.talking", () => {
  it("leaves the key out until stamped, then both readers carry talking: true and the row stays open", () => {
    const db = new HiveDb(":memory:");
    seed(db);
    expect("talking" in db.getPending("q")!.item).toBe(false);
    db.setPendingTalking("q");
    expect(db.getPending("q")!.item).toMatchObject({ id: "q", talking: true });
    expect(db.getPending("q")!.answered).toBe(false);
    expect(db.openPendingFor("c")!.item).toMatchObject({ id: "q", talking: true });
    db.close();
  });

  it("is added, unstamped, to a database from before it", () => {
    const dir = mkdtempSync(join(tmpdir(), "hive-talking-"));
    const path = join(dir, "hive.db");
    try {
      const first = new HiveDb(path);
      seed(first);
      first.close();
      const raw = new Database(path);
      raw.exec("ALTER TABLE pending_items DROP COLUMN talking");
      raw.close();

      const reopened = new HiveDb(path);
      expect("talking" in reopened.openPendingFor("c")!.item).toBe(false);
      reopened.setPendingTalking("q");
      expect(reopened.openPendingFor("c")!.item).toMatchObject({ talking: true });
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
