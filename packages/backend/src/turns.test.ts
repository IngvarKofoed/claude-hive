// The turns the hive records, and the session feed's live signals (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md,
// What the hive records; API and live updates), driven through a fake runner on a throwaway repo.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, type FakeTurn, makeRepo, makeSpecFormat, settle, waitFor, type TempRepo } from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };
const oneFix = {
  status: "done", blockedReason: null, summary: "One fix.",
  findings: [{ kind: "fix", where: "Outcome", what: "A typo.", stakes: "", category: "clarity", options: [] }],
};

describe("turns and the session feed's live signals", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hub: EventHub;
  let events: HiveEvent[];
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let settleMs = 0;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = () =>
    new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-29", sessionUpdateMs: 1000, sessionSettleMs: settleMs,
    });

  beforeEach(() => {
    settleMs = 0;
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    hub = new EventHub();
    events = [];
    hub.subscribe((e) => events.push(e));
    format = makeSpecFormat();
    repo = makeRepo();
    hive = newHive();
  });
  afterEach(() => {
    vi.useRealTimers();
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const sessionOf = (id: string, roleName: string) => db.sessionsFor(id).find((s) => s.role === roleName)!;
  const lastTurn = (sessionId: string) => db.lastTurnFor(sessionId)!;
  const updates = (sessionId: string) =>
    events.filter((e) => e.type === "session.updated" && e.sessionId === sessionId).length;

  /** A card in Refine, its product owner's first turn running. */
  async function inRefine() {
    await hive.addProject(repo.root);
    const card = hive.createCard(hive.board().projects[0]!.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    po.handlers.onSessionCreated();
    return { id: card.id, po };
  }

  /** A card in Spec with a spec on disk, its spec writer's first turn ended. */
  async function inSpec() {
    const { id, po } = await inRefine();
    await po.request.hiveTools!.writeBrief!(brief);
    await po.end();
    await hive.good(id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    return { id, writer: sessionOf(id, "spec-writer") };
  }

  /** Start a spec writer turn while the card holds `state`, and read the label its turn row got. */
  async function labelWith(id: string, writerId: string, patch: Parameters<HiveDb["updateCard"]>[1]) {
    db.updateCard(id, patch);
    (hive as unknown as { startTurn(c: string, s: string, m: string): void }).startTurn(id, writerId, "A message.");
    const label = lastTurn(writerId).label;
    await lastOf("spec-writer").end();
    db.updateCard(id, { judging: null, reviewApplying: false, amendment: null });
    return label;
  }

  // docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, "A turn is already running." after one Retry.
  describe("Retry pressed twice", () => {
    it("answers a second Retry with nothing started once the turn it asked for runs and the failed line isn't last", async () => {
      const { id, po } = await inRefine();
      await po.end({ kind: "error", message: "overloaded" });
      hive.retry(id);
      const turns = runner.turns.length;
      // The first press's turn is under way and has written: the second request arrives after.
      runner.last.handlers.onTextBlock("Picking up where I stopped.");
      expect(() => hive.retry(id)).not.toThrow();
      expect(runner.turns).toHaveLength(turns);
    });

    it("still refuses a Retry while a turn runs and the failed line is the lane's last", async () => {
      const { id, po } = await inRefine();
      await po.end({ kind: "error", message: "overloaded" });
      hive.retry(id);
      expect(() => hive.retry(id)).toThrow("A turn is already running.");
    });
  });

  describe("who started a turn", () => {
    it("records the hive's first message as the hive's, and a chat message as yours", async () => {
      const { id, po } = await inRefine();
      const s = sessionOf(id, "product-owner");
      expect(db.turnsFor(s.id)).toMatchObject([{ n: 1, origin: "hive", outcome: null }]);
      await po.end();
      hive.sendMessage(id, "Per printer, please.");
      expect(db.turnsFor(s.id).map((t) => [t.n, t.origin])).toEqual([[1, "hive"], [2, "you"]]);
    });

    it("records a message that missed a closing turn as yours, when it starts its own turn", async () => {
      const { id, po } = await inRefine();
      await po.end();
      hive.sendMessage(id, "First.");
      const second = runner.last;
      second.inputEnded = true;
      hive.sendMessage(id, "Second, too late to join.");
      await second.end();
      const s = sessionOf(id, "product-owner");
      expect(db.turnsFor(s.id).map((t) => t.origin)).toEqual(["hive", "you", "you"]);
      expect(runner.last.request.message).toBe("Second, too late to join.");
    });

    it("keeps the origin of the turn Retry sends again", async () => {
      const { id, po } = await inRefine();
      const s = sessionOf(id, "product-owner");
      // The hive's own first message fails, and Retry sends it again as the hive's.
      await po.end({ kind: "error", message: "overloaded" });
      hive.retry(id);
      expect(lastTurn(s.id).origin).toBe("hive");
      // Your message fails, and Retry sends it again as yours.
      await runner.last.end();
      hive.sendMessage(id, "Per printer.");
      await runner.last.end({ kind: "error", message: "overloaded" });
      hive.retry(id);
      expect(lastTurn(s.id)).toMatchObject({ n: 4, origin: "you" });
      expect(runner.last.request.message).toBe("Per printer.");
    });
  });

  describe("labels", () => {
    it("labels the spec writer's turn applying a review's findings", async () => {
      const { id, writer } = await inSpec();
      hive.review(id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: oneFix });
      await waitFor(() => turnsOf("spec-writer").length === 2);
      expect(lastTurn(writer.id)).toMatchObject({ n: 2, origin: "hive", label: "Review findings" });
      // The reviewer's own session has a label of its own, and its turn none.
      const reviewer = sessionOf(id, "spec-reviewer");
      expect(reviewer.label).toBe("review 1");
      expect(lastTurn(reviewer.id)).toMatchObject({ label: null, outcome: "report: done" });
    });

    it("numbers the card's reviews", async () => {
      const { id } = await inSpec();
      hive.review(id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      writeFileSync(join(hive.card(id).worktreePath!, hive.card(id).spec!.path), "# Printer font size\n\nChanged.\n");
      hive.review(id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      expect(db.sessionsFor(id).filter((s) => s.role === "spec-reviewer").map((s) => s.label)).toEqual(["review 1", "review 2"]);
    });

    it("labels the turns that ride in the spec writer's session by what the card holds", async () => {
      const { id, writer } = await inSpec();
      const ids: string[] = [];
      expect(await labelWith(id, writer.id, { judging: { kind: "batch", issueIds: ids } })).toBe("Spec keeper · batch");
      expect(await labelWith(id, writer.id, { judging: { kind: "as-built", issueIds: ids } })).toBe("Spec keeper · as built");
      expect(await labelWith(id, writer.id, { judging: { kind: "blocking", issueIds: ids } })).toBe("Spec keeper · blocked build");
      expect(await labelWith(id, writer.id, { judging: { kind: "answers", issueIds: ids } })).toBe("Spec keeper · your answers");
      expect(await labelWith(id, writer.id, { judging: { kind: "send-back", issueIds: ids } })).toBe("Feedback reader · Send back");
      const amendment = db.insertAmendment({ id: "a1", cardId: id, words: "Make it 32.", points: [], base: "HEAD" });
      expect(await labelWith(id, writer.id, { amendment: amendment.id })).toBe("Spec amender · Amendment 1");
      expect(await labelWith(id, writer.id, { reviewApplying: true })).toBe("Review findings");
      expect(await labelWith(id, writer.id, {})).toBeNull();
    });
  });

  describe("how a turn ended", () => {
    /** The product owner's turn, ended with `outcome`, with a report format when `reports`. */
    async function outcomeOf(end: (turn: FakeTurn, id: string) => Promise<void>, reports = false) {
      const { id, po } = await inRefine();
      await po.end();
      const s = sessionOf(id, "product-owner");
      (hive as unknown as { startTurn(c: string, s: string, m: string, o: object): void })
        .startTurn(id, s.id, "Go on.", reports ? { outputFormat: { type: "object" } } : {});
      await end(runner.last, id);
      await waitFor(() => lastTurn(s.id).outcome !== null);
      return lastTurn(s.id).outcome;
    }

    it("records a report's status, or that there was none", async () => {
      expect(await outcomeOf((t) => t.end({ kind: "ok", report: { status: "done" } }), true)).toBe("report: done");
    });
    it("records a blocked report", async () => {
      expect(await outcomeOf((t) => t.end({ kind: "ok", report: { status: "blocked" } }), true)).toBe("report: blocked");
    });
    it("records a turn with a report format that ended without one", async () => {
      expect(await outcomeOf((t) => t.end({ kind: "ok" }), true)).toBe("no report");
    });
    it("records a stop", async () => {
      expect(await outcomeOf(async (_t, id) => hive.stop(id))).toBe("stopped");
    });
    it("records a failure with its message", async () => {
      expect(await outcomeOf((t) => t.end({ kind: "error", message: "overloaded" }))).toBe("failed: overloaded");
    });
    it("records a role with no report as ended", async () => {
      expect(await outcomeOf((t) => t.end({ kind: "ok" }))).toBe("ended");
    });
  });

  describe("after a restart", () => {
    it("ends open turns as cut off, and labels the turns it resumes", async () => {
      const { id, writer } = await inSpec();
      // A keeper turn left running when the hive stopped.
      db.updateCard(id, { judging: { kind: "batch", issueIds: [] } });
      (hive as unknown as { startTurn(c: string, s: string, m: string): void }).startTurn(id, writer.id, "Judge.");
      const cut = lastTurn(writer.id);
      expect(cut.label).toBe("Spec keeper · batch");

      const restarted = newHive();
      restarted.recoverAfterRestart();
      const turns = db.turnsFor(writer.id);
      expect(turns.find((t) => t.id === cut.id)!.outcome).toBe("cut off");
      expect(turns.at(-1)).toMatchObject({ n: cut.n + 1, origin: "hive", label: "Spec keeper · batch · resumed after a restart", outcome: null });
      restarted.close();
    });

    it("labels a resumed hands-off turn that rides as nobody", async () => {
      const { id, writer } = await inSpec();
      hive.review(id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await hive.signoff(id);
      const planner = sessionOf(id, "planner");
      expect(lastTurn(planner.id).outcome).toBeNull();
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(db.turnsFor(planner.id).map((t) => [t.outcome, t.label])).toEqual([
        ["cut off", null],
        [null, "Resumed after a restart"],
      ]);
      expect(lastTurn(writer.id).outcome).not.toBe("cut off"); // ended long before
      restarted.close();
    });
  });

  describe("live signals", () => {
    it("sends session.updated at a turn's start and end, and at most once a second while it works", async () => {
      const { id, po } = await inRefine();
      const s = sessionOf(id, "product-owner");
      expect(updates(s.id)).toBe(1); // the turn's start

      vi.useFakeTimers();
      vi.advanceTimersByTime(1500);
      for (let i = 0; i < 5; i++) {
        po.handlers.onMessage();
        vi.advanceTimersByTime(200);
      }
      // A leading send for the first message, and one trailing send for the rest, a second after it.
      expect(updates(s.id)).toBe(3);
      vi.advanceTimersByTime(5000);
      expect(updates(s.id)).toBe(3);
      vi.useRealTimers();

      await po.end();
      expect(updates(s.id)).toBe(4); // the turn's end
    });

    it("waits for a message to settle before it sends, so the transcript file has it", async () => {
      settleMs = 500;
      hive.close();
      hive = newHive();
      const { id, po } = await inRefine();
      const s = sessionOf(id, "product-owner");
      vi.useFakeTimers();
      vi.advanceTimersByTime(5000);
      const before = updates(s.id);
      po.handlers.onMessage();
      vi.advanceTimersByTime(499);
      expect(updates(s.id)).toBe(before);
      vi.advanceTimersByTime(1);
      expect(updates(s.id)).toBe(before + 1);
      // A message just before a waiting send gets a send of its own, a second after it.
      vi.advanceTimersByTime(5000);
      po.handlers.onMessage();
      vi.advanceTimersByTime(450);
      po.handlers.onMessage();
      vi.advanceTimersByTime(50);
      expect(updates(s.id)).toBe(before + 2);
      vi.advanceTimersByTime(999);
      expect(updates(s.id)).toBe(before + 2);
      vi.advanceTimersByTime(1);
      expect(updates(s.id)).toBe(before + 3);
      vi.advanceTimersByTime(5000);
      expect(updates(s.id)).toBe(before + 3);
      vi.useRealTimers();
      await po.end();
    });

    it("sends a quiet spec reviewer's text as session.delta, never chat.delta", async () => {
      const { id } = await inSpec();
      hive.review(id);
      const reviewer = lastOf("spec-reviewer");
      events = [];
      reviewer.handlers.onTextDelta("Reading the spec");
      const s = sessionOf(id, "spec-reviewer");
      expect(events).toEqual([{ type: "session.delta", cardId: id, sessionId: s.id, text: "Reading the spec" }]);
      await reviewer.end({ kind: "ok", report: noFindings });
    });

    it("sends a background setup's activity as session.activity, never chat.activity", async () => {
      runner.holdSetup = true;
      await hive.addProject(repo.root);
      const card = hive.createCard(hive.board().projects[0]!.id, "Font", "Make the printer font adjustable.");
      await hive.moveCard(card.id, "refine");
      await waitFor(() => runner.setupTurns.length === 1);
      const setup = runner.setupTurns[0]!;
      events = [];
      setup.handlers.onActivity("running npm install…");
      const s = sessionOf(card.id, "setup");
      expect(events).toEqual([{ type: "session.activity", cardId: card.id, sessionId: s.id, text: "running npm install…" }]);
      await setup.end({ kind: "error", message: "stopped" });
      await settle();
    });
  });
});
