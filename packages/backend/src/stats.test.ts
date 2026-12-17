// The Stats page's view, GET /api/stats (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md): the reads
// across every card, and the Outcome's checks against the Tokens page, the review notes and a real Send back; and every
// role's cost against the Tokens pages (docs/specs/2026-12-17-stats-what-every-role-costs.md).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addCost, addModels, dollars, dollarsOf, emptyCost, mondayOf, rowTotals, sumCells, tokensOf, totalTokens, type ModelTokens,
  type SendBackPoint,
} from "@hive/shared";
import { HiveDb, type CardRow } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import type { Role, TurnUsage } from "./sessions/types";
import { readReviewNote } from "./spec/reviewNote";
import { localDate } from "./stats/statsView";
import { FakeProbe, FakeRunner, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";

function card(id: string, projectId: string, over: Partial<CardRow> = {}): Parameters<HiveDb["insertCard"]>[0] {
  return {
    id, projectId, title: id, ideaTitle: id, ideaText: "An idea.", lane: "check", state: "working",
    branch: null, worktreePath: null, brief: null, moveError: null, specPath: null,
    reviewedSpecHash: null, reviewApplying: false, plan: null, build: null, check: null, setup: null, port: null,
    feedback: null, appStopped: false, landing: null, landed: null, shipAfterCheck: false, ...over,
  };
}

const counts = (input: number, cacheWrite = 0, cacheRead = 0, output = 0) => ({ input, cacheWrite, cacheWrite1h: 0, cacheRead, output });
const used = (own: ModelTokens, subagents: TurnUsage["subagents"] = []): TurnUsage => ({ own, subagents });

/** A session with its turns, each ended with the usage given (null: not recorded). */
function sessionWith(db: HiveDb, id: string, cardId: string, role: string, lane: CardRow["lane"], usages: (TurnUsage | null)[]) {
  db.insertSession({ id, cardId, lane, role, kind: "work" });
  for (const u of usages) {
    const t = db.insertTurn(id, "hive", null);
    db.endTurn(t.id, "report: done", u);
  }
}

/** A session with labelled turns, each ended with the usage given. */
function labelledSession(
  db: HiveDb, id: string, cardId: string, role: string, lane: CardRow["lane"], turns: [string | null, TurnUsage | null][],
) {
  db.insertSession({ id, cardId, lane, role, kind: "work" });
  for (const [label, u] of turns) {
    const t = db.insertTurn(id, "hive", label);
    db.endTurn(t.id, "report: done", u);
  }
}

describe("the stats reads", () => {
  let db: HiveDb;
  beforeEach(() => {
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "repo", path: "/repo", trustWarning: false, color: "blue", notify: true });
    db.insertCard(card("kept", "p"));
    db.insertCard(card("binned", "p"));
    db.insertCard(card("parked", "p"));
    for (const id of ["kept", "binned", "parked"]) {
      sessionWith(db, `s-${id}`, id, "reviewer", "check", [used({ "claude-opus-5-5": counts(1) })]);
      db.addEvent(id, "check", { round: 1, summary: "", bugs: [], smallBugs: [], tester: null }, `check-${id}`);
      db.addEvent(id, "feedback", { text: "…", reading: null }, `feedback-${id}`);
      db.addIssue(id, { foundIn: "check", where: "Design", problem: id, guess: id });
      db.addEvent(id, "chat", { from: "hive", lane: "spec", text: "The review found nothing to change." }, `note-${id}`);
    }
    db.setBinned("binned", [], { at: new Date().toISOString(), stopped: [] });
    // The parked card's rows are all from before its last Park: an earlier start, which still counts.
    db.updateCard("parked", { parkedAt: "2999-01-01T00:00:00.000Z" });
  });
  afterEach(() => db.close());

  it("leave binned cards out, and read a parked card's earlier start", () => {
    const cards = (rows: { cardId: string }[]) => [...new Set(rows.map((r) => r.cardId))].sort();
    expect(cards(db.statsSessions())).toEqual(["kept", "parked"]);
    expect(db.statsTurns().map((t) => t.sessionId).sort()).toEqual(["s-kept", "s-parked"]);
    expect(cards(db.statsEvents(["check", "feedback"]))).toEqual(["kept", "parked"]);
    expect(cards(db.statsIssues())).toEqual(["kept", "parked"]);
    expect(cards(db.statsReviewNotes())).toEqual(["kept", "parked"]);
    // The current start alone would read none of the parked card's rows.
    expect(db.eventsOf("parked", ["check"])).toEqual([]);
  });

  it("carry the card's project, and read only Check's issues", () => {
    db.addIssue("kept", { foundIn: "build", where: "Design", problem: "built", guess: "built" });
    expect(db.statsIssues().map((i) => [i.cardId, i.projectId, i.foundIn, i.problem])).toEqual([
      ["kept", "p", "check", "kept"],
      ["parked", "p", "check", "parked"],
    ]);
    expect(db.statsSessions()[0]).toMatchObject({ projectId: "p", role: "reviewer", lane: "check" });
  });

  it("find only the hive's own Spec notes that start “The review found”", () => {
    db.addEvent("kept", "chat", { from: "you", lane: "spec", text: "The review found nothing to change." }, "yours");
    db.addEvent("kept", "chat", { from: "hive", lane: "spec", text: "The review is applied." }, "applied");
    db.addEvent("kept", "chat", { from: "hive", lane: "check", text: "The review found 1 fix and 0 decisions. The spec writer is applying them." }, "other-lane");
    db.addEvent("kept", "chat", { from: "hive", lane: "spec", text: "the review found nothing to change." }, "lower");
    db.addEvent("kept", "chat", { from: "hive", lane: "spec", text: "The review found 2 fixes and 1 decision. The spec writer is applying them." }, "found");
    expect(db.statsReviewNotes().filter((n) => n.cardId === "kept").map((n) => n.text)).toEqual([
      "The review found nothing to change.",
      "The review found 2 fixes and 1 decision. The spec writer is applying them.",
    ]);
  });

  it("read each turn's stored label, null included", () => {
    labelledSession(db, "s-writer", "kept", "spec-writer", "spec", [["Spec keeper · batch", null], [null, null]]);
    expect(db.statsTurns().filter((t) => t.sessionId === "s-writer").map((t) => t.label)).toEqual(["Spec keeper · batch", null]);
    expect(db.statsTurns().find((t) => t.sessionId === "s-kept")!.label).toBeNull();
  });

  it("read every amendment's points by id", () => {
    const point: SendBackPoint = { what: "It crashes", kind: "bug", why: "" };
    db.insertAmendment({ id: "a1", cardId: "kept", words: "…", points: [point], base: "abc" });
    db.insertAmendment({ id: "a2", cardId: "binned", words: "…", points: [point], base: "abc" });
    expect([...db.statsAmendments()]).toEqual([["a1", [point]]]);
  });
});

describe("the Stats view against the rest of the hive", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    hive = new Hive({
      db, hub: new EventHub(), git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-17",
    });
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const thisWeek = () => mondayOf(localDate(new Date().toISOString()));

  // Outcome: the reviewer's tokens and ≈ dollars equal the sum of the reviewer rows on that project's Tokens pages, and
  // the blind review's Fixes and Decisions the numbers in its cards' "The review found …" lines.
  it("adds up one project's reviewer to its cards' Tokens pages, and its blind review to its notes", () => {
    db.insertProject({ id: "shown", name: "shown", path: "/shown", trustWarning: false, color: "blue", notify: true });
    db.insertProject({ id: "other", name: "other", path: "/other", trustWarning: false, color: "green", notify: true });
    db.insertCard(card("a", "shown"));
    db.insertCard(card("b", "shown"));
    db.insertCard(card("x", "other"));
    const sub = { id: "t1", label: "Explore", type: "Explore", models: { "claude-sonnet-5-5": counts(50, 0, 0, 5) } };
    sessionWith(db, "ra", "a", "reviewer", "check", [used({ "claude-opus-5-5": counts(1000, 200, 3000, 40) }, [sub]), null]);
    sessionWith(db, "ra2", "a", "reviewer", "check", [used({ "claude-opus-5-5": counts(10, 0, 0, 1) })]);
    sessionWith(db, "rb", "b", "reviewer", "check", [used({ "claude-fable-5-2": counts(7, 0, 0, 7) })]);
    sessionWith(db, "da", "a", "developer", "build", [used({ "claude-opus-5-5": counts(99999) })]);
    sessionWith(db, "rx", "x", "reviewer", "check", [used({ "claude-opus-5-5": counts(5555) })]);
    db.addEvent("a", "chat", { from: "hive", lane: "spec", text: "The review found 2 fixes and 1 decision. The spec writer is applying them." }, "n1");
    db.addEvent("a", "chat", { from: "hive", lane: "spec", text: "The review is applied." }, "n2");
    db.addEvent("b", "chat", { from: "hive", lane: "spec", text: "The review found 1 fix and 3 decisions. The spec writer is applying them." }, "n3");
    db.addEvent("b", "chat", { from: "hive", lane: "spec", text: "The review found nothing to change. You can sign off." }, "n4");
    db.addEvent("x", "chat", { from: "hive", lane: "spec", text: "The review found 9 fixes and 9 decisions. The spec writer is applying them." }, "n5");

    const shown = hive.stats().cells.filter((c) => c.projectId === "shown");
    const sum = sumCells(shown);

    // The Tokens pages: every reviewer row of the shown project's cards.
    let models: ModelTokens = {};
    for (const id of ["a", "b"]) {
      for (const lane of hive.cardTokens(id).lanes) {
        for (const round of lane.rounds) {
          for (const row of round.rows) if (row.role === "reviewer") models = addModels(models, rowTotals(row).models);
        }
      }
    }
    expect(sum.reviewer.cost.models).toEqual(models);
    expect(tokensOf(sum.reviewer.cost)).toBe(Object.values(models).reduce((n, c) => n + totalTokens(c), 0));
    expect(dollarsOf(sum.reviewer.cost)).toBeCloseTo(dollars(models), 10);
    expect(sum.reviewer.cost).toMatchObject({ turns: 4, tokensMissing: 1 });

    // The review notes: 2 + 1 fixes, 1 + 3 decisions; the other project's 9 and 9 aren't in it.
    const notes = db.statsReviewNotes().filter((n) => n.projectId === "shown").map((n) => readReviewNote(n.text)!);
    expect(sum.specReview.fixes).toBe(notes.reduce((n, r) => n + r.fixes, 0));
    expect(sum.specReview.decisions).toBe(notes.reduce((n, r) => n + r.decisions, 0));
    expect(sum.specReview).toMatchObject({ fixes: 3, decisions: 4, nothing: 1 });

    // The hive's spend includes the developer.
    expect(sum.hive.cost.models["claude-opus-5-5"]!.input).toBe(1000 + 10 + 99999);
    expect(shown.every((c) => c.week === thisWeek())).toBe(true);
  });

  // Outcome (2026-12-17-stats-what-every-role-costs): with the filter on one project, the Developer row's tokens equal its
  // cards' developer rows on Tokens, the Spec keeper row's their "Spec keeper · …" rows, and Spec writer plus Applying the
  // review their spec writer rows.
  it("splits one project's spend by role as its cards' Tokens pages do, riders their own rows", () => {
    db.insertProject({ id: "shown", name: "shown", path: "/shown", trustWarning: false, color: "blue", notify: true });
    db.insertProject({ id: "other", name: "other", path: "/other", trustWarning: false, color: "green", notify: true });
    db.insertCard(card("a", "shown"));
    db.insertCard(card("b", "shown"));
    db.insertCard(card("x", "other"));
    const opus = (input: number, output = 0) => used({ "claude-opus-5-5": counts(input, 0, 0, output) });
    const sub = { id: "t1", label: "Explore", type: "Explore", models: { "claude-sonnet-5-5": counts(50, 0, 0, 5) } };
    labelledSession(db, "dev-a", "a", "developer", "build", [[null, used({ "claude-opus-5-5": counts(1000, 10, 100, 20) }, [sub])], [null, null]]);
    labelledSession(db, "dev-b", "b", "developer", "build", [[null, opus(2000, 30)]]);
    labelledSession(db, "writer-a", "a", "spec-writer", "spec", [
      [null, opus(1)],
      ["Resumed after a restart", opus(2)],
      ["Spec keeper · batch", opus(4)],
      ["Spec keeper · as built · resumed after a restart", opus(8)],
      ["Feedback reader · Send back", opus(16)],
      ["Spec amender · Amendment 1", opus(32)],
      ["Review findings", opus(64)],
    ]);
    labelledSession(db, "writer-b", "b", "spec-writer", "spec", [["Spec keeper · your answers", opus(128)], [null, null]]);
    labelledSession(db, "rev-a", "a", "reviewer", "check", [[null, opus(256)]]);
    labelledSession(db, "tst-a", "a", "tester", "check", [[null, used({ "claude-sonnet-5-5": counts(512) })]]);
    labelledSession(db, "seed-a", "a", "seeder", "check", [[null, used({ "claude-sonnet-5-5": counts(1024) })]]);
    labelledSession(db, "blind-a", "a", "spec-reviewer", "spec", [[null, used({ "claude-fable-5-2": counts(2048) })]]);
    labelledSession(db, "commit-b", "b", "committer", "ship", [[null, used({ "claude-sonnet-5-5": counts(4096) })]]);
    labelledSession(db, "po-b", "b", "product-owner", "refine", [[null, opus(8192)]]);
    labelledSession(db, "mgr-a", "a", "manager", "build", [[null, used({ "claude-sonnet-5-5": counts(16384) })]]);
    labelledSession(db, "dev-x", "x", "developer", "build", [[null, opus(99999)]]);
    labelledSession(db, "writer-x", "x", "spec-writer", "spec", [["Spec keeper · batch", opus(77777)]]);

    const sum = sumCells(hive.stats().cells.filter((c) => c.projectId === "shown"));

    // The Tokens pages of the shown project's cards: the models of the rows a role's figure is checked against.
    const tokensOfRows = (keep: (row: { role: string; ride: string | null }) => boolean) => {
      let models: ModelTokens = {};
      for (const id of ["a", "b"]) {
        for (const lane of hive.cardTokens(id).lanes) {
          for (const round of lane.rounds) {
            for (const row of round.rows) if (keep(row)) models = addModels(models, rowTotals(row).models);
          }
        }
      }
      return models;
    };
    const roleOf = (key: string) => sum.roles[key] ?? emptyCost();
    const writerRide = (start: string) => (r: { role: string; ride: string | null }) =>
      r.role === "spec-writer" && !!r.ride?.startsWith(start);

    expect(roleOf("developer").models).toEqual(tokensOfRows((r) => r.role === "developer"));
    expect(roleOf("developer")).toMatchObject({ turns: 3, tokensMissing: 1 });
    expect(roleOf("spec-keeper").models).toEqual(tokensOfRows(writerRide("Spec keeper")));
    expect(tokensOf(roleOf("spec-keeper"))).toBe(4 + 8 + 128);
    expect(addCost(roleOf("spec-writer"), roleOf("review-findings")).models)
      .toEqual(tokensOfRows((r) => r.role === "spec-writer" && r.ride === null));
    expect(tokensOf(roleOf("spec-writer"))).toBe(1 + 2);
    expect(roleOf("spec-writer")).toMatchObject({ turns: 3, tokensMissing: 1 });
    expect(tokensOf(roleOf("review-findings"))).toBe(64);
    expect(roleOf("feedback-reader").models).toEqual(tokensOfRows(writerRide("Feedback reader")));
    expect(roleOf("spec-amender").models).toEqual(tokensOfRows(writerRide("Spec amender")));
    for (const key of ["committer", "product-owner", "manager"]) {
      expect(roleOf(key).models, key).toEqual(tokensOfRows((r) => r.role === key));
    }

    // The rows split the hive's spend exactly, and the check roles' own costs are their rows.
    expect(Object.values(sum.roles).reduce((a, b) => addCost(a, b), emptyCost())).toEqual(sum.hive.cost);
    expect(sum.reviewer.cost).toEqual(roleOf("reviewer"));
    expect(sum.tester.cost).toEqual(roleOf("tester"));
    expect(sum.seeder.cost).toEqual(roleOf("seeder"));
    expect(sum.specReview.cost).toEqual(roleOf("spec-reviewer"));

    // The other project's 99999 and 77777 aren't in it.
    expect(sum.hive.cost.models["claude-opus-5-5"]!.input).toBe(1000 + 2000 + 1 + 2 + 4 + 8 + 16 + 32 + 64 + 128 + 256 + 8192);
  });

  // The keeper's verdict: a session with no turn rows is unrecorded only as the Tokens page has it, from before the card's
  // first lane visit. A tester session whose app didn't come up never ran a turn, and costs nothing.
  it("counts sessions with no turn rows as the Tokens page does", () => {
    db.insertProject({ id: "p", name: "p", path: "/p", trustWarning: false, color: "blue", notify: true });
    db.insertCard(card("c", "p")); // opens its first visit, to Check, now
    db.insertSession({ id: "early", cardId: "c", lane: "check", role: "tester", kind: "work" });
    db.db.prepare("UPDATE sessions SET started_at = ? WHERE id = 'early'").run("2026-11-20T09:00:00.000Z");
    db.insertSession({ id: "app-failed", cardId: "c", lane: "check", role: "tester", kind: "work" });
    sessionWith(db, "checked", "c", "tester", "check", [used({ "claude-sonnet-5-5": counts(10, 0, 0, 2) })]);
    expect(db.statsSessions().find((r) => r.id === "app-failed")!.firstVisitAt).toBe(db.visitsFor("c")[0]!.enteredAt);

    const sum = sumCells(hive.stats().cells);
    let turns = 0;
    let missing = 0;
    for (const lane of hive.cardTokens("c").lanes) {
      for (const round of lane.rounds) {
        for (const row of round.rows) {
          if (row.role !== "tester") continue;
          const t = rowTotals(row).turns;
          turns += t.recorded + t.notRecorded + t.cutOff;
          missing += t.notRecorded + t.cutOff;
        }
      }
    }
    expect(sum.tester.cost).toMatchObject({ turns, tokensMissing: missing, timeMissing: missing });
    // The early session and the one checked turn; the app-failed session adds nothing.
    expect(sum.tester.cost).toMatchObject({ turns: 2, tokensMissing: 1, timeMissing: 1 });
  });

  // Outcome: a Send back the spec keeper reads as two bugs raises Found in Try it for this week by 2.
  it("counts a Send back the keeper reads as two bugs in this week's Found in Try it", async () => {
    const turnsOf = (name: string) => runner.turns.filter((t) => t.request.role.name === name);
    const lastOf = (name: string) => turnsOf(name).at(-1)!;
    const brief = {
      title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
      whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
    };
    const plan = {
      status: "done", blockedReason: null,
      steps: [{ title: "Add the setting", detail: "…", chunk: "core", check: "unit test" }],
      chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }], tests: [],
    };
    const opus = { "claude-opus-5-5": counts(100, 0, 0, 10) };

    await hive.addProject(repo.root);
    const projectId = hive.board().projects[0]!.id;
    const { id } = hive.createCard(projectId, "Font", "Make the printer font adjustable.");
    await hive.moveCard(id, "refine");
    await waitFor(() => hive.card(id).setup?.status === "done");
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe limit is 24.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(id);
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] }, usage: used(opus) });
    await hive.signoff(id);
    runner.last.handlers.onSessionCreated();
    await runner.last.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    lastOf("developer").handlers.onSessionCreated();
    await lastOf("developer").end({
      kind: "ok", report: { status: "done", blockedReason: null, summary: "Built.", departures: [], issues: [], decisions: [] },
    });
    await waitFor(() => turnsOf("reviewer").length === 1);
    await lastOf("reviewer").end({
      kind: "ok", report: { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] }, usage: used(opus),
    });
    await waitFor(() => hive.card(id).lane === "tryit");

    const before = sumCells(hive.stats().cells.filter((c) => c.week === thisWeek()));
    expect(before.missed).toEqual({ sendBacks: 0, read: 0, bugs: 0 });
    expect(before.reviewer).toMatchObject({ rounds: 1, failedRounds: 0, smallMissing: 0 });
    expect(before.specReview).toMatchObject({ reviews: 1, nothing: 1 });
    expect(before.reviewer.cost.models).toEqual(opus);

    await hive.feedback(id, { text: "It crashes with no printers, and the label overlaps." });
    const crash: SendBackPoint = { what: "It crashes with no printers", kind: "bug", why: "" };
    const overlap: SendBackPoint = { what: "The label overlaps", kind: "bug", why: "" };
    const developers = turnsOf("developer").length;
    await lastOf("spec-writer").end({
      kind: "ok", report: { status: "done", blockedReason: null, reason: "Two bugs.", points: [crash, overlap] },
    });
    await waitFor(() => turnsOf("developer").length > developers);

    const after = sumCells(hive.stats().cells.filter((c) => c.week === thisWeek()));
    expect(after.missed.bugs).toBe(before.missed.bugs + 2);
    expect(after.missed.read).toBe(before.missed.read + 1);
    expect(after.missed.sendBacks).toBe(1);
  });
});
