// The waits_for column and its queries (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, The link).
import Database from "better-sqlite3";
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

describe("cards.waits_for", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
  });
  afterEach(() => db.close());

  it("is added as null to a database from before it", () => {
    const dir = mkdtempSync(join(tmpdir(), "hive-waits-"));
    const path = join(dir, "hive.db");
    try {
      const first = new HiveDb(path);
      first.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
      first.insertCard(card("old"));
      first.close();
      const raw = new Database(path);
      raw.exec("ALTER TABLE cards DROP COLUMN waits_for");
      raw.close();

      const reopened = new HiveDb(path);
      const columns = (reopened.db.prepare("PRAGMA table_info(cards)").all() as { name: string }[]).map((c) => c.name);
      expect(columns).toContain("waits_for");
      expect(reopened.getCard("old")!.waitsFor).toBeNull();
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("round-trips through insert and update, and null clears it", () => {
    db.insertCard(card("a", { lane: "build" }));
    db.insertCard(card("b", { waitsFor: "a" }));
    db.insertCard(card("c"));
    expect(db.getCard("a")!.waitsFor).toBeNull();
    expect(db.getCard("b")!.waitsFor).toBe("a");
    db.updateCard("c", { waitsFor: "b" });
    expect(db.getCard("c")!.waitsFor).toBe("b");
    db.updateCard("c", { waitsFor: null });
    expect(db.getCard("c")!.waitsFor).toBeNull();
  });

  it("lists the cards waiting for one, oldest first", () => {
    db.insertCard(card("a", { lane: "build" }));
    db.insertCard(card("b", { waitsFor: "a" }));
    db.insertCard(card("c", { waitsFor: "b" }));
    db.insertCard(card("d", { waitsFor: "a" }));
    expect(db.cardsWaitingFor("a").map((c) => c.id)).toEqual(["b", "d"]);
    expect(db.cardsWaitingFor("c")).toEqual([]);
  });

  it("restartWaiting moves waiting_since for those cards only", () => {
    db.insertCard(card("a"));
    db.insertCard(card("b"));
    db.db.prepare("UPDATE cards SET waiting_since = '2026-01-01T00:00:00.000Z'").run();
    db.restartWaiting(["a"]);
    expect(db.getCard("a")!.waitingSince > "2026-01-01T00:00:00.000Z").toBe(true);
    expect(db.getCard("b")!.waitingSince).toBe("2026-01-01T00:00:00.000Z");
  });

  it("deleteCards removes every listed card and its rows together, and leaves the rest", () => {
    db.insertCard(card("a", { lane: "build" }));
    db.insertCard(card("b", { waitsFor: "a" }));
    db.insertCard(card("c", { waitsFor: "b" }));
    db.insertCard(card("keep"));
    db.addEvent("a", "chat", { from: "you", text: "Hi" }, "e1");
    db.addEvent("b", "chat", { from: "you", text: "Hi" }, "e2");
    db.deleteCards(["a", "b", "c"]);
    expect(db.listCards().map((c) => c.id)).toEqual(["keep"]);
    const left = (table: string) =>
      (db.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE card_id IN ('a', 'b', 'c')`).get() as { n: number }).n;
    expect(left("events")).toBe(0);
    expect(left("lane_visits")).toBe(0);
    expect(db.visitsFor("keep")).toHaveLength(1);
  });

  it("reads a stored draft without a kind as an idea's, with no phases", () => {
    db.insertChat({ id: "chat", projectId: "p", title: "Hi", sessionId: "s" });
    db.db.prepare("UPDATE chats SET draft = ? WHERE id = 'chat'")
      .run(JSON.stringify({ status: "ready", title: "T", text: "X", reason: "" }));
    expect(db.getChat("chat")!.draft).toEqual({ status: "ready", kind: "idea", title: "T", text: "X", reason: "", phases: [] });
  });
});
