// Sessions' cwd and label, and the turns table (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, What the hive records).
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "refine", state: "working",
    branch: `hive/${id}`, worktreePath: `/repo/.claude/worktrees/${id}`, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

describe("sessions and turns", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
  });
  afterEach(() => db.close());

  it("takes cwd from the card's worktree and keeps a label", () => {
    db.insertCard(card("c1"));
    db.insertSession({ id: "s1", cardId: "c1", lane: "check", role: "reviewer", kind: "work", label: "round 2" });
    db.insertSession({ id: "s2", cardId: "c1", lane: "refine", role: "product-owner", kind: "conversation" });
    expect(db.getSession("s1")).toMatchObject({ cwd: "/repo/.claude/worktrees/c1", label: "round 2" });
    expect(db.getSession("s2")).toMatchObject({ cwd: "/repo/.claude/worktrees/c1", label: null });
    expect(db.getSession("s1")!.startedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it("lists a card's sessions in the order they were inserted, even within one millisecond", () => {
    db.insertCard(card("c1"));
    for (const id of ["a", "b", "c"]) db.insertSession({ id, cardId: "c1", lane: "refine", role: id, kind: "work" });
    db.db.prepare("UPDATE sessions SET started_at = '2026-11-29T10:00:00.000Z'").run();
    expect(db.sessionsFor("c1").map((s) => s.id)).toEqual(["a", "b", "c"]);
  });

  it("numbers turns per session, and lists, ends and finds them", () => {
    db.insertCard(card("c1"));
    db.insertSession({ id: "s1", cardId: "c1", lane: "spec", role: "spec-writer", kind: "conversation" });
    db.insertSession({ id: "s2", cardId: "c1", lane: "plan", role: "planner", kind: "work" });
    const t1 = db.insertTurn("s1", "hive", null);
    const t2 = db.insertTurn("s1", "you", "Spec keeper · batch");
    const u1 = db.insertTurn("s2", "hive", null);
    expect([t1.n, t2.n, u1.n]).toEqual([1, 2, 1]);
    expect(t2).toMatchObject({ sessionId: "s1", origin: "you", label: "Spec keeper · batch", endedAt: null, outcome: null });

    db.endTurn(t1.id, "report: done", null);
    expect(db.turnsFor("s1").map((t) => [t.n, t.outcome])).toEqual([[1, "report: done"], [2, null]]);
    expect(db.turnsFor("s1")[0]!.endedAt).not.toBeNull();
    expect(db.lastTurnFor("s1")!.id).toBe(t2.id);
    expect(db.lastTurnFor("nobody")).toBeUndefined();

    // A turn already ended keeps its outcome.
    db.endTurn(t1.id, "stopped", null);
    expect(db.turnsFor("s1")[0]!.outcome).toBe("report: done");
  });

  it("ends every open turn at once", () => {
    db.insertCard(card("c1"));
    db.insertSession({ id: "s1", cardId: "c1", lane: "build", role: "developer", kind: "work" });
    const done = db.insertTurn("s1", "hive", null);
    db.endTurn(done.id, "report: done", null);
    db.insertTurn("s1", "hive", null);
    expect(db.endOpenTurns("cut off")).toBe(1);
    expect(db.turnsFor("s1").map((t) => t.outcome)).toEqual(["report: done", "cut off"]);
  });

  it("deletes a card's turns before its sessions, without a foreign key error", () => {
    db.insertCard(card("c1"));
    db.insertCard(card("c2"));
    db.insertSession({ id: "s1", cardId: "c1", lane: "build", role: "developer", kind: "work" });
    db.insertSession({ id: "s2", cardId: "c2", lane: "build", role: "developer", kind: "work" });
    db.insertTurn("s1", "hive", null);
    db.insertTurn("s2", "hive", null);
    expect(() => db.deleteCard("c1")).not.toThrow();
    expect(db.turnsFor("s1")).toEqual([]);
    expect(db.turnsFor("s2")).toHaveLength(1);
    expect(db.getSession("s1")).toBeUndefined();
  });
});

describe("the cwd backfill on open", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-sessions-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("adds cwd and label to an old database, from the worktree, or the project path and branch slug", () => {
    const path = join(dir, "hive.db");
    const old = new HiveDb(path);
    old.insertProject({ id: "p", name: "repo", path: "/work/repo", trustWarning: false, color: "blue" });
    old.insertCard(card("live", { worktreePath: "/work/repo/.claude/worktrees/live" }));
    old.insertCard(card("landed-abc123", { worktreePath: null, branch: "hive/landed-abc123", lane: "done" }));
    old.insertCard(card("idea", { worktreePath: null, branch: null, lane: "ideas" }));
    for (const id of ["live", "landed-abc123", "idea"]) {
      old.insertSession({ id: `s-${id}`, cardId: id, lane: "refine", role: "product-owner", kind: "conversation" });
    }
    old.close();
    // As the database was before this change: no cwd, no label, no turns.
    const raw = new Database(path);
    raw.exec("DROP TABLE turns; ALTER TABLE sessions DROP COLUMN cwd; ALTER TABLE sessions DROP COLUMN label");
    raw.close();

    const reopened = new HiveDb(path);
    expect(reopened.getSession("s-live")!.cwd).toBe("/work/repo/.claude/worktrees/live");
    expect(reopened.getSession("s-landed-abc123")!.cwd).toBe("/work/repo/.claude/worktrees/landed-abc123");
    expect(reopened.getSession("s-idea")!.cwd).toBeNull();
    expect(reopened.getSession("s-live")!.label).toBeNull();
    expect(reopened.turnsFor("s-live")).toEqual([]);
    expect(reopened.insertTurn("s-live", "hive", null).n).toBe(1);
    reopened.close();
  });
});

// docs/specs/2026-12-25-measure-how-much-time-tests-take.md: a turn's test time, null for not recorded.
describe("a turn's test time", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-test-ms-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("adds test_ms to an old turns table, keeps its turns as not recorded, and round-trips a number, 0 and null", () => {
    const path = join(dir, "hive.db");
    const old = new HiveDb(path);
    old.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
    old.insertCard(card("c1"));
    old.insertSession({ id: "s1", cardId: "c1", lane: "build", role: "developer", kind: "work" });
    old.endTurn(old.insertTurn("s1", "hive", null).id, "report: done", null);
    old.close();
    // As the database was before this change: no test_ms.
    const raw = new Database(path);
    raw.exec("ALTER TABLE turns DROP COLUMN test_ms");
    raw.close();

    const db = new HiveDb(path);
    db.endTurn(db.insertTurn("s1", "hive", null).id, "report: done", null, 1234);
    db.endTurn(db.insertTurn("s1", "hive", null).id, "report: done", null, 0);
    db.endTurn(db.insertTurn("s1", "hive", null).id, "stopped", null, null);
    db.endTurn(db.insertTurn("s1", "hive", null).id, "ended", null);
    expect(db.statsTurns().map((t) => t.testMs)).toEqual([null, 1234, 0, null, null]);
    db.close();
    // Opening it again finds the column there and leaves it.
    const again = new HiveDb(path);
    expect(again.statsTurns().map((t) => t.testMs)).toEqual([null, 1234, 0, null, null]);
    again.close();
  });
});

describe("a pending retry once the limit lifts", () => {
  // docs/specs/2026-12-02-talk-turns-retry-by-themselves-when-the.md, A pending retry is a field on the session.
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
  });
  afterEach(() => db.close());

  it("round-trips on sessions and chats, and lists sessions by the oldest hit", () => {
    db.insertCard(card("c1"));
    db.insertSession({ id: "s1", cardId: "c1", lane: "refine", role: "product-owner", kind: "conversation" });
    db.insertSession({ id: "s2", cardId: "c1", lane: "refine", role: "setup", kind: "work" });
    db.insertSession({ id: "s3", cardId: "c1", lane: "refine", role: "designer", kind: "conversation" });
    expect(db.getSession("s1")!.retryOnLift).toBeNull();
    db.updateSession("s1", { retryOnLift: "2026-12-02T10:05:00.000Z" });
    db.updateSession("s2", { retryOnLift: "2026-12-02T10:00:00.000Z" });
    expect(db.getSession("s1")!.retryOnLift).toBe("2026-12-02T10:05:00.000Z");
    expect(db.sessionsRetryingOnLift().map((s) => s.id)).toEqual(["s2", "s1"]);
    db.updateSession("s1", { retryOnLift: null });
    expect(db.getSession("s1")!.retryOnLift).toBeNull();
    expect(db.sessionsRetryingOnLift().map((s) => s.id)).toEqual(["s2"]);

    db.insertChat({ id: "ch1", projectId: "p", title: "A chat", sessionId: "cs1" });
    expect(db.getChat("ch1")!.retryOnLift).toBeNull();
    db.updateChat("ch1", { retryOnLift: "2026-12-02T10:00:00.000Z" });
    expect(db.getChat("ch1")!.retryOnLift).toBe("2026-12-02T10:00:00.000Z");
    db.updateChat("ch1", { retryOnLift: null });
    expect(db.getChat("ch1")!.retryOnLift).toBeNull();
  });

  it("drops a talk session's retry on a lane change, and leaves it on a patch that keeps the lane", () => {
    db.insertCard(card("c1"));
    db.insertSession({ id: "po", cardId: "c1", lane: "refine", role: "product-owner", kind: "conversation" });
    db.updateSession("po", { retryOnLift: "2026-12-02T10:00:00.000Z" });
    db.updateCard("c1", { state: "needs-you", moveError: "x" });
    db.updateCard("c1", { lane: "refine" });
    expect(db.getSession("po")!.retryOnLift).not.toBeNull();
    db.updateCard("c1", { lane: "mockup" });
    expect(db.getSession("po")!.retryOnLift).toBeNull();
  });

  it("keeps a setup's retry into Mockup, Spec, Plan and Try it, and drops it on Build, Ideas and Ship", () => {
    const at = "2026-12-02T10:00:00.000Z";
    db.insertCard(card("c1"));
    db.insertSession({ id: "setup", cardId: "c1", lane: "refine", role: "setup", kind: "work" });
    db.insertSession({ id: "po", cardId: "c1", lane: "refine", role: "product-owner", kind: "conversation" });
    for (const lane of ["mockup", "spec", "plan", "tryit"] as const) {
      db.updateSession("setup", { retryOnLift: at });
      db.updateSession("po", { retryOnLift: at });
      db.updateCard("c1", { lane });
      expect(db.getSession("setup")!.retryOnLift, lane).toBe(at);
      expect(db.getSession("po")!.retryOnLift, lane).toBeNull();
    }
    for (const lane of ["build", "ideas", "ship"] as const) {
      db.updateCard("c1", { lane: "spec" });
      db.updateSession("setup", { retryOnLift: at });
      db.updateCard("c1", { lane });
      expect(db.getSession("setup")!.retryOnLift, lane).toBeNull();
    }
  });

  it("leaves another card's sessions alone", () => {
    db.insertCard(card("c1"));
    db.insertCard(card("c2"));
    db.insertSession({ id: "a", cardId: "c1", lane: "refine", role: "product-owner", kind: "conversation" });
    db.insertSession({ id: "b", cardId: "c2", lane: "refine", role: "product-owner", kind: "conversation" });
    db.updateSession("a", { retryOnLift: "2026-12-02T10:00:00.000Z" });
    db.updateSession("b", { retryOnLift: "2026-12-02T10:00:00.000Z" });
    db.updateCard("c1", { lane: "mockup" });
    expect(db.getSession("a")!.retryOnLift).toBeNull();
    expect(db.getSession("b")!.retryOnLift).not.toBeNull();
  });
});

describe("retry_on_lift on an older database", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hive-retry-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("adds the column to sessions and chats, null for the rows already there", () => {
    const path = join(dir, "hive.db");
    const old = new HiveDb(path);
    old.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
    old.insertCard(card("c1"));
    old.insertSession({ id: "s1", cardId: "c1", lane: "refine", role: "product-owner", kind: "conversation" });
    old.insertChat({ id: "ch1", projectId: "p", title: "A chat", sessionId: "cs1" });
    old.close();
    const raw = new Database(path);
    raw.exec("ALTER TABLE sessions DROP COLUMN retry_on_lift; ALTER TABLE chats DROP COLUMN retry_on_lift");
    raw.close();

    const reopened = new HiveDb(path);
    expect(reopened.getSession("s1")!.retryOnLift).toBeNull();
    expect(reopened.getChat("ch1")!.retryOnLift).toBeNull();
    reopened.updateSession("s1", { retryOnLift: "2026-12-02T10:00:00.000Z" });
    reopened.updateChat("ch1", { retryOnLift: "2026-12-02T10:00:00.000Z" });
    expect(reopened.getSession("s1")!.retryOnLift).toBe("2026-12-02T10:00:00.000Z");
    expect(reopened.getChat("ch1")!.retryOnLift).toBe("2026-12-02T10:00:00.000Z");
    reopened.close();
  });
});

describe("a session's back note", () => {
  // docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md, The earlier session is resumed, and told once.
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue" });
  });
  afterEach(() => db.close());

  it("starts null, round-trips, and clears", () => {
    db.insertCard(card("c1"));
    db.insertSession({ id: "s1", cardId: "c1", lane: "refine", role: "product-owner", kind: "conversation" });
    expect(db.getSession("s1")!.backNote).toBeNull();
    db.updateSession("s1", { backNote: "Before this message, the hive sent the card back here from Spec." });
    expect(db.getSession("s1")!.backNote).toBe("Before this message, the hive sent the card back here from Spec.");
    expect(db.getSessionFor("c1", "refine", "product-owner")!.backNote).toContain("from Spec");
    db.updateSession("s1", { backNote: null });
    expect(db.getSession("s1")!.backNote).toBeNull();
  });
});
