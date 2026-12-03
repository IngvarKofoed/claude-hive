// The current start's cut (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, The current start). Every row's time
// is set here by hand, never by the clock, so "at or before the stamp" and "after it" are exact.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HiveDb, type CardRow } from "./index";

function card(id: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId: "p", title: id, ideaTitle: id, ideaText: "An idea.", lane: "build", state: "working",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

const BEFORE = "2026-12-03T10:00:00.000Z";
const STAMP = "2026-12-03T11:00:00.000Z";
const AFTER = "2026-12-03T12:00:00.000Z";

describe("the parked_at cut", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
    db.insertCard(card("c"));
  });
  afterEach(() => db.close());

  /** Rows of every cut table at `at`, tagged so a read shows which survived. */
  function rowsAt(at: string, tag: string): void {
    db.insertSession({ id: `s-${tag}`, cardId: "c", lane: "build", role: "developer", kind: "work" });
    db.db.prepare("UPDATE sessions SET started_at = ? WHERE id = ?").run(at, `s-${tag}`);
    db.addEvent("c", "chat", { lane: "build", from: "developer", text: tag }, `chat-${tag}`, at);
    db.addEvent("c", "error", { lane: "build", message: tag, actions: ["retry"] }, `error-${tag}`, at);
    db.addEvent("c", "plan", { tag }, `plan-${tag}`, at);
    const issue = db.addIssue("c", { foundIn: "build", where: "Design", problem: tag, guess: tag });
    db.db.prepare("UPDATE issues SET created_at = ? WHERE id = ?").run(at, issue);
    const amendment = db.insertAmendment({ id: `a-${tag}`, cardId: "c", words: tag, points: [], base: "abc" });
    db.db.prepare("UPDATE amendments SET created_at = ? WHERE id = ?").run(at, amendment.id);
    db.addDecision("c", { lane: "build", what: tag, alternative: "other", source: "developer" }, null);
    db.db.prepare("UPDATE decisions SET created_at = ? WHERE what = ?").run(at, tag);
  }

  it("reads every row of a card never parked", () => {
    rowsAt(BEFORE, "early");
    rowsAt(AFTER, "late");
    expect(db.getCard("c")!.parkedAt).toBeNull();
    expect(db.getSessionFor("c", "build", "developer")!.id).toBe("s-late");
    expect(db.chatFor("c", "build").map((i) => i.id)).toEqual(["chat-early", "error-early", "chat-late", "error-late"]);
    expect(db.eventsOf("c", ["plan"]).map((e) => e.data.tag)).toEqual(["early", "late"]);
    expect(db.issuesFor("c").map((i) => i.problem)).toEqual(["early", "late"]);
    expect(db.amendmentsFor("c").map((a) => a.words)).toEqual(["early", "late"]);
    expect(db.decisionsFor("c").map((d) => d.what)).toEqual(["early", "late"]);
  });

  it("drops rows at or before the stamp and keeps the later ones", () => {
    rowsAt(BEFORE, "early");
    rowsAt(STAMP, "stamp");
    rowsAt(AFTER, "late");
    db.updateCard("c", { parkedAt: STAMP });
    expect(db.getCard("c")!.parkedAt).toBe(STAMP);

    expect(db.getSessionFor("c", "build", "developer")!.id).toBe("s-late");
    expect(db.chatFor("c", "build").map((i) => i.id)).toEqual(["chat-late", "error-late"]);
    expect(db.chatsByLane("c", ["build"]).build!.map((i) => i.id)).toEqual(["chat-late", "error-late"]);
    expect(db.lastChatItem("c", "build")!.id).toBe("error-late");
    expect(db.eventsOf("c", ["plan"]).map((e) => e.data.tag)).toEqual(["late"]);
    expect(db.issuesFor("c").map((i) => i.problem)).toEqual(["late"]);
    expect(db.amendmentsFor("c").map((a) => a.words)).toEqual(["late"]);
    expect(db.decisionsFor("c").map((d) => d.what)).toEqual(["late"]);
  });

  it("finds no session, chat or plan when nothing came after the stamp", () => {
    rowsAt(BEFORE, "early");
    db.updateCard("c", { parkedAt: STAMP });
    expect(db.getSessionFor("c", "build", "developer")).toBeUndefined();
    expect(db.chatFor("c", "build")).toEqual([]);
    expect(db.lastChatItem("c", "build")).toBeUndefined();
    expect(db.eventsOf("c", ["plan"])).toEqual([]);
  });

  it("never cuts the Ideas lane's chat, the idea's and not a start's", () => {
    db.addEvent("c", "chat", { lane: "ideas", from: "you", text: "the chat it came from" }, "idea-chat", BEFORE);
    db.addEvent("c", "chat", { lane: "refine", from: "product owner", text: "old" }, "old-refine", BEFORE);
    db.updateCard("c", { parkedAt: STAMP });
    expect(db.chatFor("c", "ideas").map((i) => i.id)).toEqual(["idea-chat"]);
    expect(db.chatsByLane("c", ["ideas", "refine"])).toEqual({ ideas: [expect.objectContaining({ id: "idea-chat" })] });
  });

  it("returns every row with { all: true }", () => {
    rowsAt(BEFORE, "early");
    rowsAt(AFTER, "late");
    db.updateCard("c", { parkedAt: STAMP });
    expect(db.eventsOf("c", ["plan"], { all: true }).map((e) => e.data.tag)).toEqual(["early", "late"]);
    expect(db.chatsByLane("c", ["build"], { all: true }).build!.map((i) => i.id)).toEqual([
      "chat-early", "error-early", "chat-late", "error-late",
    ]);
    expect(db.issuesFor("c", { all: true }).map((i) => i.problem)).toEqual(["early", "late"]);
    expect(db.amendmentsFor("c", { all: true }).map((a) => a.words)).toEqual(["early", "late"]);
  });

  it("leaves sessions, turns, visits and the amendment count uncut", () => {
    rowsAt(BEFORE, "early");
    db.updateCard("c", { parkedAt: STAMP });
    expect(db.sessionsFor("c").map((s) => s.id)).toEqual(["s-early"]);
    expect(db.visitsFor("c").length).toBeGreaterThan(0);
    // Numbers keep counting across starts.
    expect(db.insertAmendment({ id: "a-next", cardId: "c", words: "next", points: [], base: "abc" }).n).toBe(2);
  });

  it("cuts only its own card", () => {
    db.insertCard(card("other"));
    db.addEvent("other", "plan", { tag: "other" }, "plan-other", BEFORE);
    db.updateCard("c", { parkedAt: STAMP });
    expect(db.eventsOf("other", ["plan"]).map((e) => e.data.tag)).toEqual(["other"]);
  });
});

describe("withdrawOpenPending", () => {
  it("closes every unanswered item of the card with { withdrawn: true } and returns them", () => {
    const db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
    db.insertCard(card("c"));
    db.insertCard(card("other"));
    db.insertSession({ id: "s", cardId: "c", lane: "build", role: "developer", kind: "work" });
    db.insertSession({ id: "s2", cardId: "other", lane: "build", role: "developer", kind: "work" });
    const question = (id: string) => ({ id, kind: "question" as const, questions: [] });
    db.insertPending({ item: question("q1"), cardId: "c", sessionId: "s" });
    db.insertPending({ item: question("q2"), cardId: "c", sessionId: "s" });
    db.insertPending({ item: question("answered"), cardId: "c", sessionId: "s" });
    db.setPendingAnswer("answered", { answers: {} });
    db.insertPending({ item: question("theirs"), cardId: "other", sessionId: "s2" });

    expect(db.withdrawOpenPending("c").map((p) => p.item.id)).toEqual(["q1", "q2"]);
    expect(db.openPendingFor("c")).toBeUndefined();
    const answer = (id: string) =>
      JSON.parse((db.db.prepare("SELECT answer FROM pending_items WHERE id = ?").get(id) as { answer: string }).answer);
    expect(answer("q1")).toEqual({ withdrawn: true });
    expect(answer("q2")).toEqual({ withdrawn: true });
    expect(answer("answered")).toEqual({ answers: {} });
    expect(db.openPendingFor("other")!.item.id).toBe("theirs");
    db.close();
  });
});

describe("parkCounts", () => {
  it("counts park events per card, and 0 for a card never parked", () => {
    const db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
    db.insertCard(card("a"));
    db.insertCard(card("b"));
    db.insertCard(card("never"));
    db.addEvent("a", "park", { lane: "build", branch: "hive/a" }, "p1", BEFORE);
    db.addEvent("a", "park", { lane: "spec", branch: "hive/a-2" }, "p2", AFTER);
    db.addEvent("b", "park", { lane: "refine", branch: "hive/b" }, "p3", BEFORE);
    db.addEvent("never", "plan", {}, "plan", BEFORE);
    expect(db.parkCounts()).toEqual(new Map([["a", 2], ["b", 1]]));
    expect(db.parkCount("a")).toBe(2);
    expect(db.parkCount("never")).toBe(0);
    db.close();
  });
});
