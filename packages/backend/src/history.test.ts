// A card's lane history (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md), driven through a fake runner on a
// throwaway repo: the visits, their causes and artifacts, the spec copy at every sign-off, and older cards' git reads.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lane, SendBackPoint, VisitEntry } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, HttpError } from "./hive";
import type { Role } from "./sessions/types";
import {
  deleteForGood, FakeProbe, FakeRunner, type FakeTurn, keeperReport, makeRepo, makeSpecFormat, waitFor, type TempRepo,
} from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const plan = {
  status: "done", blockedReason: null,
  steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
  chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }],
  tests: ["clamps to 8–48"],
};
const built = { status: "done", blockedReason: null, summary: "Added a font size per printer.", departures: [], issues: [], decisions: [] };
const review = (bugs: { where: string; problem: string }[]) =>
  ({ status: "done", blockedReason: null, summary: bugs.length ? "Found a bug." : "Looks right.", bugs, issues: [] });
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };
const clampBug = { where: "src/fonts.ts:4", problem: "Sizes above 48 aren't clamped." };
const limit: SendBackPoint = { what: "The limit should be 32, not 24", kind: "spec", why: "The spec says 24." };
const landed = { commit: "abc1234def", subject: "Printer font size", base: "main", remote: false, checkout: "updated" };

const SIGNED = "# Printer font size\n\nThe limit is 24.\n";
const AMENDED = "# Printer font size\n\nThe limit is 32.\n\n## Amendments\n\n- 2026-12-01: The limit is 32.\n";

describe("a card's lane history", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let fileBefore: ReturnType<typeof vi.fn<typeof git.fileBefore>>;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    fileBefore = vi.fn(git.fileBefore);
    hive = new Hive({
      db, hub: new EventHub(), runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-01", git: { ...git, fileBefore },
    });
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (name: string) => runner.turns.filter((t) => t.request.role.name === name);
  const lastOf = (name: string) => turnsOf(name).at(-1)!;
  const specCopies = (id: string) => db.eventsOf(id, ["spec"]).map((e) => e.data);
  const visitsIn = (visits: VisitEntry[], lane: Lane) => visits.filter((v) => v.lane === lane);

  /** A card in Spec with its spec written, the spec writer's first turn ended. */
  async function specWritten() {
    await hive.addProject(repo.root);
    const card = hive.createCard(hive.board().projects[0]!.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(card.id);
    const specFile = join(detail.worktreePath!, detail.spec!.path);
    writeFileSync(specFile, SIGNED);
    writer.handlers.onSessionCreated();
    await writer.end();
    return { id: card.id, worktree: detail.worktreePath!, specFile, specPath: detail.spec!.path, writer };
  }

  /** Signed off by you after a clean review; the planner is running. */
  async function inPlan() {
    const s = await specWritten();
    hive.review(s.id);
    await runner.last.end({ kind: "ok", report: noFindings });
    await hive.signoff(s.id);
    const planner = runner.last;
    planner.handlers.onSessionCreated();
    return { ...s, planner };
  }

  /** The developer reports; waits for the next reviewer. */
  async function developerReports(developer: FakeTurn, report: object = built) {
    const reviewers = turnsOf("reviewer").length;
    await developer.end({ kind: "ok", report });
    await waitFor(() => turnsOf("reviewer").length === reviewers + 1);
    const reviewer = lastOf("reviewer");
    reviewer.handlers.onSessionCreated();
    return reviewer;
  }

  /** A card in Check, round 1's reviewer running. */
  async function inCheck(report: object = built) {
    const s = await inPlan();
    await s.planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    const reviewer = await developerReports(developer, report);
    return { ...s, developer, reviewer };
  }

  /** A card in Try it after one clean Check round. */
  async function inTryIt() {
    const s = await inCheck();
    await s.reviewer.end({ kind: "ok", report: review([]) });
    await waitFor(() => hive.card(s.id).lane === "tryit");
    return s;
  }

  describe("visits, causes and artifacts", () => {
    it("lists Build, Check, Build 2nd time from Check's bug, then Check 2nd time, each with its own round", async () => {
      const s = await inCheck();
      // Round 1 finds a bug: the card goes back to Build.
      const developers = turnsOf("developer").length;
      await s.reviewer.end({ kind: "ok", report: review([clampBug]) });
      await waitFor(() => turnsOf("developer").length === developers + 1);
      const developer = lastOf("developer");
      const reviewer = await developerReports(developer);
      await reviewer.end({ kind: "ok", report: review([]) });
      await waitFor(() => hive.card(s.id).lane === "tryit");

      const { visits } = await hive.cardVisits(s.id);
      const path = visits.filter((v) => ["build", "check"].includes(v.lane));
      expect(path.map((v) => [v.lane, v.n])).toEqual([["build", 1], ["check", 1], ["build", 2], ["check", 2]]);
      for (const v of path) {
        expect(v.times.kind).toBe("recorded");
        if (v.times.kind === "recorded") expect(v.times.leftAt! >= v.times.enteredAt).toBe(true);
      }
      const times = path.map((v) => (v.times.kind === "recorded" ? v.times.enteredAt : ""));
      expect([...times].sort()).toEqual(times);
      expect(visits.map((v) => v.lane)).toEqual(["ideas", "refine", "spec", "plan", "build", "check", "build", "check", "tryit"]);
      expect(visits.at(-1)!.current).toBe(true);

      const [build1, check1, build2, check2] = path;
      expect(build1!.cause).toBeNull();
      expect(build2!.cause).toEqual({ from: "check", kind: "bugs", short: "From Check: 1 bug", detail: { round: 1, bugs: [clampBug] } });
      expect(check1!.artifact).toMatchObject({ lane: "check", rounds: [{ round: 1, bugs: [clampBug] }], judged: [] });
      expect(check2!.artifact).toMatchObject({ lane: "check", rounds: [{ round: 2, bugs: [] }] });
      expect(build2!.artifact).toMatchObject({ lane: "build", rounds: [{ summary: built.summary }] });
      // Each Check visit holds only its own round's chat.
      const ids = (v: VisitEntry) => v.chat.map((c) => c.id);
      expect(check1!.chat.length).toBeGreaterThan(0);
      expect(check2!.chat.length).toBeGreaterThan(0);
      expect(ids(check1!).filter((id) => ids(check2!).includes(id))).toEqual([]);
      expect([...ids(check1!), ...ids(check2!)]).toEqual(db.chatFor(s.id, "check").map((c) => c.id));
      // Sessions: the reviewer of each round, with its turns.
      expect(check1!.sessions.map((x) => [x.role, x.sessionLabel, x.firstTurn])).toEqual([["reviewer", "round 1", 1]]);
      expect(check2!.sessions.map((x) => [x.role, x.sessionLabel, x.firstTurn])).toEqual([["reviewer", "round 2", 1]]);
      expect(build2!.sessions.map((x) => [x.role, x.firstTurn, x.lastTurn])).toEqual([["developer", 2, 2]]);
    });

    it("puts a chat row with no lane in Refine, and leaves setup rows out", async () => {
      const { id } = await specWritten();
      db.addEvent(id, "chat", { from: "hive", text: "From the first slice" }, "old-line");
      const { visits } = await hive.cardVisits(id);
      expect(visitsIn(visits, "refine")[0]!.chat.map((c) => c.id)).toContain("old-line");
      expect(db.eventsOf(id, ["setup"]).length).toBeGreaterThan(0);
      expect(visits.flatMap((v) => v.chat).every((c) => c.kind !== "message" || !c.text.includes("setup"))).toBe(true);
    });

    it("keeps both Spec visits of an amendment as the hive's copies, even after the card lands and its branch goes", async () => {
      const s = await inTryIt();
      await hive.feedback(s.id, { text: "The limit should be 32, not 24." });
      const reader = lastOf("spec-writer");
      await reader.end({ kind: "ok", report: { status: "done", blockedReason: null, reason: "It changes the spec.", points: [limit] } });
      await waitFor(() => hive.card(s.id).lane === "spec" && turnsOf("spec-writer").length >= 3);
      writeFileSync(s.specFile, AMENDED);
      const planners = turnsOf("planner").length;
      await lastOf("spec-writer").end({
        kind: "ok", report: { status: "done", blockedReason: null, summary: "The limit is now 32.", review: false, reason: "A one-line change." },
      });
      await waitFor(() => turnsOf("planner").length === planners + 1);

      const check = async () => {
        const { visits } = await hive.cardVisits(s.id);
        const [spec1, spec2] = visitsIn(visits, "spec");
        expect(spec1!.artifact).toEqual({
          lane: "spec", spec: { source: "copy", path: s.specPath, text: SIGNED, at: expect.any(String), commit: null },
        });
        expect(spec2!.artifact).toEqual({
          lane: "spec", spec: { source: "copy", path: s.specPath, text: AMENDED, at: expect.any(String), commit: null },
        });
        expect(spec2!.amendment).toBe(1);
        expect(spec2!.cause).toMatchObject({
          from: "tryit", kind: "feedback", short: "From Try it: your feedback",
          detail: { words: "The limit should be 32, not 24.", amendment: { n: 1, points: [limit] } },
        });
      };
      await check();

      // Landed: the worktree and the branch are gone, and the copies are the only ones.
      const card = db.getCard(s.id)!;
      await git.removeCardWorktree(repo.root, card.worktreePath!, card.branch!);
      db.updateCard(s.id, { landed, worktreePath: null });
      await check();
      expect(fileBefore).not.toHaveBeenCalled();
    });

    it("refuses an unknown card with a 404", async () => {
      await expect(hive.cardVisits("nope")).rejects.toMatchObject({ status: 404 });
      await expect(hive.cardVisits("nope")).rejects.toBeInstanceOf(HttpError);
    });
  });

  describe("the spec copy at sign-off", () => {
    it("writes one copy when you sign off, with the spec's path and text", async () => {
      const s = await inPlan();
      expect(specCopies(s.id)).toEqual([{ path: s.specPath, text: SIGNED }]);
    });

    it("writes one copy when Review & sign off signs off by itself", async () => {
      const s = await specWritten();
      await hive.reviewFromPage(s.id, { signoff: true });
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      // The planner's turn, after main comes in, ends the sign-off.
      await waitFor(() => hive.card(s.id).lane === "plan" && lastOf("planner") !== undefined);
      expect(specCopies(s.id)).toEqual([{ path: s.specPath, text: SIGNED }]);
    });

    it("writes none when sign-off is refused because the spec changed since the review", async () => {
      const s = await specWritten();
      hive.review(s.id);
      await runner.last.end({ kind: "ok", report: noFindings });
      writeFileSync(s.specFile, `${SIGNED}\nA late change.\n`);
      await expect(hive.signoff(s.id)).rejects.toThrow("The spec changed since the review");
      expect(specCopies(s.id)).toEqual([]);
    });

    it("writes one copy per sign-off for an amendment's own, and none for a later spec keeper edit", async () => {
      const issue = { where: "Design", problem: "The spec names a table that doesn't exist.", guess: "prefs.json" };
      const s = await inCheck({ ...built, issues: [issue] });
      // The round passes with an open issue: the keeper judges it spec-wrong and edits the spec.
      const keepers = turnsOf("spec-writer").length;
      await s.reviewer.end({ kind: "ok", report: review([]) });
      await waitFor(() => turnsOf("spec-writer").length === keepers + 1);
      const keeper = lastOf("spec-writer");
      writeFileSync(s.specFile, `${SIGNED}\nSettings live in prefs.json.\n`);
      await keeper.end({ kind: "ok", report: keeperReport(keeper.request.message, () => ({ verdict: "spec-wrong" })) });
      await waitFor(() => hive.card(s.id).lane === "tryit");
      expect(specCopies(s.id)).toHaveLength(1);

      // Send back with a spec change: the amendment signs off on its own and writes the second copy.
      await hive.feedback(s.id, { text: "The limit should be 32, not 24." });
      await lastOf("spec-writer").end({ kind: "ok", report: { status: "done", blockedReason: null, reason: "Spec.", points: [limit] } });
      await waitFor(() => hive.card(s.id).lane === "spec" && lastOf("spec-writer").request.message.includes("Amendment"));
      writeFileSync(s.specFile, AMENDED);
      const planners = turnsOf("planner").length;
      await lastOf("spec-writer").end({
        kind: "ok", report: { status: "done", blockedReason: null, summary: "32.", review: false, reason: "Small." },
      });
      await waitFor(() => turnsOf("planner").length === planners + 1);
      expect(specCopies(s.id)).toEqual([{ path: s.specPath, text: SIGNED }, { path: s.specPath, text: AMENDED }]);
      expect(readFileSync(s.specFile, "utf8")).toBe(AMENDED);
    });
  });

  describe("an older card", () => {
    /** Forgets the card's visits, spec copies and turns' visits, as for a card from before 29 Nov, and backfills. */
    function makeOlder(id: string) {
      db.db.prepare("DELETE FROM lane_visits WHERE card_id = ?").run(id);
      db.db.prepare("DELETE FROM events WHERE card_id = ? AND type = 'spec'").run(id);
      db.db.prepare("UPDATE turns SET visit_id = NULL WHERE session_id IN (SELECT id FROM sessions WHERE card_id = ?)").run(id);
      (db as unknown as { backfillVisits(): void }).backfillVisits();
    }

    it("reads its unrecorded Spec from git at the first recorded visit's start, and says it's gone once landed", async () => {
      const s = await inPlan();
      makeOlder(s.id);
      const { visits } = await hive.cardVisits(s.id);
      expect(visits.map((v) => [v.lane, v.times.kind])).toEqual([
        ["ideas", "unrecorded"], ["refine", "unrecorded"], ["spec", "unrecorded"], ["plan", "since-recording"],
      ]);
      const first = visits.at(-1)!;
      const commit = repo.git("log", "-1", "--format=%H", db.getCard(s.id)!.branch!, "--", s.specPath);
      expect(visits[2]!.artifact).toEqual({
        lane: "spec", spec: { source: "git", path: s.specPath, text: SIGNED, at: expect.any(String), commit },
      });
      expect(fileBefore).toHaveBeenCalledTimes(1);
      expect(fileBefore.mock.calls[0]!.slice(1)).toEqual([
        db.getCard(s.id)!.branch, s.specPath, first.times.kind === "since-recording" ? first.times.enteredAt : null,
      ]);
      // Its sessions are the lane's turns from before recording.
      expect(visits[2]!.sessions.map((x) => x.role)).toEqual(["spec-writer", "spec-reviewer"]);

      // A second read uses what git found the first time.
      await hive.cardVisits(s.id);
      expect(fileBefore).toHaveBeenCalledTimes(1);

      // Once the card lands, its branch is gone: the Spec git read before landing says it's gone too, in the same
      // run, and git isn't asked again.
      db.updateCard(s.id, { landed });
      const gone = await hive.cardVisits(s.id);
      expect(gone.visits[2]!.artifact).toEqual({
        lane: "spec", spec: { source: "gone", path: s.specPath, text: null, at: null, commit: null },
      });
      expect(fileBefore).toHaveBeenCalledTimes(1);
      expect((hive as unknown as { historySpecs: Map<string, unknown> }).historySpecs.has(s.id)).toBe(false);
    });

    it("forgets what git found when the card is deleted", async () => {
      const s = await inPlan();
      makeOlder(s.id);
      await hive.cardVisits(s.id);
      const kept = (hive as unknown as { historySpecs: Map<string, unknown> }).historySpecs;
      expect(kept.has(s.id)).toBe(true);
      await hive.stop(s.id).catch(() => {});
      await deleteForGood(hive, s.id);
      expect(kept.has(s.id)).toBe(false);
    });
  });
});
