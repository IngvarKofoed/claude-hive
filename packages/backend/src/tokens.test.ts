// A card's tokens by lane and round (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md), driven through
// a fake runner on a throwaway repo: every turn's usage is the one its FakeTurn ends with.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HiveEvent, ModelTokens, TokensRow } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, HttpError } from "./hive";
import { rideOf } from "./sessions/tokensView";
import type { Role, TurnUsage } from "./sessions/types";
import { EMPTY_SETUP_REPORT, FakeProbe, FakeRunner, type FakeTurn, keeperReport, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";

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
const built = {
  status: "done", blockedReason: null, summary: "Added a font size per printer.", departures: [],
  issues: [{ where: "Design, Storage", problem: "The spec names a settings table that doesn't exist.", guess: "prefs.json" }],
  decisions: [],
};
const review = (bugs: { where: string; problem: string }[]) => ({
  status: "done", blockedReason: null, summary: bugs.length ? "Found bugs." : "Looks right.", bugs, issues: [],
});

const counts = (input: number, cacheWrite = 0, cacheRead = 0, output = 0) => ({ input, cacheWrite, cacheWrite1h: 0, cacheRead, output });
const opus = (input: number): ModelTokens => ({ "claude-opus-5-5": counts(input, 10, 100, 1) });
const used = (own: ModelTokens, subagents: TurnUsage["subagents"] = []): TurnUsage => ({ own, subagents });

describe("a card's tokens", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let hub: EventHub;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let events: HiveEvent[];

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = () =>
    new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir, today: () => "2026-11-29" });

  beforeEach(() => {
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
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const tokenEvents = (cardId: string) => events.filter((e) => e.type === "tokens.updated" && e.cardId === cardId).length;
  /** The view as lane → rounds → "who: turns/running/notRecorded/cutOff". */
  const shape = (cardId: string) =>
    hive.cardTokens(cardId).lanes.map((l) => [
      l.lane,
      l.rounds.map((r) => [r.n, r.rows.map((row) => `${row.ride ?? row.role}${row.sessionLabel ? ` (${row.sessionLabel})` : ""}`)]),
    ]);
  const rowOf = (cardId: string, lane: string, n: number | null, who: string): TokensRow => {
    const round = hive.cardTokens(cardId).lanes.find((l) => l.lane === lane)!.rounds.find((r) => r.n === n)!;
    return round.rows.find((row) => (row.ride ?? row.role) === who)!;
  };

  /** A card in Refine with its setup held, and the product owner's first turn running. */
  async function inRefine() {
    runner.holdSetup = true;
    await hive.addProject(repo.root);
    const project = hive.board().projects[0]!;
    const card = hive.createCard(project.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => runner.setupTurns.length === 1 && turnsOf("product-owner").length === 1);
    return { id: card.id, po: lastOf("product-owner"), setup: runner.setupTurns[0]! };
  }

  /** On to Plan, the planner running. */
  async function inPlan() {
    const s = await inRefine();
    await s.setup.end({ kind: "ok", report: EMPTY_SETUP_REPORT, usage: used({ "claude-sonnet-5-5": counts(5) }) });
    await s.po.request.hiveTools!.writeBrief!(brief);
    s.po.handlers.onSessionCreated();
    await s.po.end({ kind: "ok", usage: used(opus(100)) });
    await hive.good(s.id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(s.id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end({ kind: "ok", usage: used(opus(200)) });
    hive.review(s.id);
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] }, usage: used({ "claude-fable-5-2": counts(7) }) });
    await hive.signoff(s.id);
    const planner = runner.last;
    planner.handlers.onSessionCreated();
    return { ...s, planner, writer };
  }

  async function developerReports(developer: FakeTurn, usage: TurnUsage) {
    const reviewers = turnsOf("reviewer").length;
    await developer.end({ kind: "ok", report: built, usage });
    await waitFor(() => turnsOf("reviewer").length === reviewers + 1);
    const reviewer = lastOf("reviewer");
    reviewer.handlers.onSessionCreated();
    return reviewer;
  }

  describe("Refine", () => {
    it("shows the product owner's tokens once its turn ends, and setup's once it ends, each with tokens.updated", async () => {
      const { id, po, setup } = await inRefine();
      // Each turn's row was announced as it started, setup's too, which sends no turn.started.
      expect(tokenEvents(id)).toBe(2);
      expect(shape(id)).toEqual([["refine", [[1, expect.arrayContaining(["product-owner", "setup"])]]]]);
      expect(rowOf(id, "refine", 1, "setup")).toMatchObject({ turns: 1, running: 1, models: {} });
      expect(rowOf(id, "refine", 1, "product-owner")).toMatchObject({ turns: 1, running: 1 });

      po.handlers.onSessionCreated();
      await po.end({ kind: "ok", usage: used(opus(100)) });
      expect(tokenEvents(id)).toBe(3);
      expect(rowOf(id, "refine", 1, "product-owner")).toMatchObject({
        turns: 1, running: 0, notRecorded: 0, cutOff: 0, models: opus(100), subagents: [],
      });
      expect(rowOf(id, "refine", 1, "setup")).toMatchObject({ running: 1 });

      // Setup runs in the background, so tokens.updated is how the page learns its figures.
      await setup.end({ kind: "ok", report: EMPTY_SETUP_REPORT, usage: used({ "claude-sonnet-5-5": counts(5) }) });
      await waitFor(() => hive.card(id).setup?.status === "done");
      expect(tokenEvents(id)).toBe(4);
      expect(rowOf(id, "refine", 1, "setup")).toMatchObject({ running: 0, models: { "claude-sonnet-5-5": counts(5) } });
    });

    it("refuses an unknown card with a 404", () => {
      expect(() => hive.cardTokens("nope")).toThrow(HttpError);
      try {
        hive.cardTokens("nope");
      } catch (error) {
        expect((error as HttpError).status).toBe(404);
      }
    });
  });

  describe("rounds", () => {
    it("keeps each visit to Build and Check its own round, and the keeper batch in the Check round where it ran", async () => {
      const s = await inPlan();
      await s.planner.end({ kind: "ok", report: plan, usage: used(opus(300)) });
      await waitFor(() => turnsOf("developer").length === 1);
      const developer = lastOf("developer");
      developer.handlers.onSessionCreated();
      const reviewer1 = await developerReports(developer, used(opus(400)));
      // Round 1 finds a bug: back to the same developer, then Check round 2.
      await reviewer1.end({ kind: "ok", report: review([{ where: "src/fonts.ts:4", problem: "Not clamped." }]), usage: used(opus(500)) });
      await waitFor(() => turnsOf("developer").length === 2);
      const reviewer2 = await developerReports(lastOf("developer"), used(opus(600)));
      const keepers = turnsOf("spec-writer").length;
      await reviewer2.end({ kind: "ok", report: review([]), usage: used(opus(700)) });
      // Round 2 passes with the developer's issue open: the spec keeper judges the batch while the card is in Check.
      await waitFor(() => turnsOf("spec-writer").length === keepers + 1);
      const keeper = lastOf("spec-writer");
      await keeper.end({ kind: "ok", report: keeperReport(keeper.request.message), usage: used(opus(800)) });
      await waitFor(() => hive.card(s.id).lane === "tryit");

      expect(shape(s.id)).toEqual([
        ["refine", [[1, expect.arrayContaining(["product-owner", "setup"])]]],
        ["spec", [[1, ["spec-writer", "spec-reviewer (review 1)"]]]],
        ["plan", [[1, ["planner"]]]],
        ["build", [[1, ["developer"]], [2, ["developer"]]]],
        ["check", [[1, ["reviewer (round 1)"]], [2, ["reviewer (round 2)", "Spec keeper · batch"]]]],
        ["tryit", [[1, []]]],
      ]);
      // The developer turn that moved the card to Check stays in Build.
      expect(rowOf(s.id, "build", 1, "developer").models).toEqual(opus(400));
      expect(rowOf(s.id, "build", 2, "developer").models).toEqual(opus(600));
      expect(rowOf(s.id, "check", 2, "Spec keeper · batch")).toMatchObject({
        role: "spec-writer", sessionId: s.writer.request.sessionId, turns: 1, models: opus(800),
      });
      const tokens = hive.cardTokens(s.id);
      const tryit = tokens.lanes.find((l) => l.lane === "tryit")!.rounds[0]!;
      expect(tryit.endedAt).toBeNull();
      expect(tokens.lanes.find((l) => l.lane === "build")!.rounds[0]!.endedAt).not.toBeNull();
    });

    it("counts Review findings and resumed turns as the session's own, and strips the restart suffix from a ride", () => {
      expect(rideOf(null)).toBeNull();
      expect(rideOf("Review findings")).toBeNull();
      expect(rideOf("Review findings · resumed after a restart")).toBeNull();
      expect(rideOf("Resumed after a restart")).toBeNull();
      expect(rideOf("Spec keeper · batch · resumed after a restart")).toBe("Spec keeper · batch");
      expect(rideOf("Spec amender · Amendment 1")).toBe("Spec amender · Amendment 1");
    });

    it("puts a resumed turn on the session's own row, beside the turn the restart cut off", async () => {
      const s = await inPlan();
      const restarted = newHive();
      restarted.recoverAfterRestart();
      const resumed = runner.last;
      expect(resumed.request.sessionId).toBe(s.planner.request.sessionId);
      const row = rowOf(s.id, "plan", 1, "planner");
      expect(row).toMatchObject({ ride: null, turns: 2, running: 1, cutOff: 1, notRecorded: 0 });
      await resumed.end({ kind: "ok", report: plan, usage: used(opus(9)) });
      expect(rowOf(s.id, "plan", 1, "planner")).toMatchObject({ turns: 2, running: 0, cutOff: 1, models: opus(9) });
      restarted.close();
    });
  });

  describe("subagents", () => {
    it("lists a developer turn's subagents under its row, in call order, each with its own model", async () => {
      const s = await inPlan();
      await s.planner.end({ kind: "ok", report: plan, usage: used(opus(300)) });
      await waitFor(() => turnsOf("developer").length === 1);
      const developer = lastOf("developer");
      developer.handlers.onSessionCreated();
      const subagents: TurnUsage["subagents"] = [
        { id: "toolu_a", label: "Chunk 2: the field", type: "general-purpose", models: { "claude-sonnet-5-5": counts(20) } },
        { id: "toolu_b", label: "Explore the settings", type: "Explore", models: { "claude-haiku-5-5": counts(30) } },
      ];
      await developerReports(developer, used(opus(400), subagents));
      const row = rowOf(s.id, "build", 1, "developer");
      expect(row.models).toEqual(opus(400));
      expect(row.subagents).toEqual(subagents);
    });
  });

  describe("gaps", () => {
    it("puts sessions and turns from before rounds were recorded in a first round of their lane, never as zero", async () => {
      const { id, po, setup } = await inRefine();
      po.handlers.onSessionCreated();
      await po.end({ kind: "ok", usage: used(opus(100)) });
      await setup.end({ kind: "ok", report: EMPTY_SETUP_REPORT, usage: used({ "claude-sonnet-5-5": counts(5) }) });
      await waitFor(() => hive.card(id).setup?.status === "done");
      // An older session with no turn rows, and the product owner's turn as it was before turns had a visit.
      db.db.prepare(
        "INSERT INTO sessions (id, card_id, lane, role, kind, started_at) VALUES ('old', ?, 'refine', 'designer', 'conversation', '2026-01-01T00:00:00.000Z')",
      ).run(id);
      db.db.prepare("UPDATE turns SET visit_id = NULL, usage = NULL WHERE session_id = ?").run(po.request.sessionId);

      const refine = hive.cardTokens(id).lanes.find((l) => l.lane === "refine")!;
      expect(refine.rounds.map((r) => r.n)).toEqual([null, 1]);
      const before = refine.rounds[0]!;
      expect(before.startedAt).toBe("2026-01-01T00:00:00.000Z");
      expect(before.rows.map((r) => [r.role, r.turns, r.notRecorded, r.models])).toEqual([
        ["designer", null, 0, {}],
        ["product-owner", 1, 1, {}],
      ]);
      expect(refine.rounds[1]!.rows.map((r) => r.role)).toEqual(["setup"]);
    });

    it("gives an older session its own not-recorded row, even when only a ride of it was recorded later", async () => {
      const { id } = await inRefine();
      db.db.prepare(
        "INSERT INTO sessions (id, card_id, lane, role, kind, started_at) VALUES ('sw', ?, 'spec', 'spec-writer', 'conversation', '2026-01-01T00:00:00.000Z')",
      ).run(id);
      db.db.prepare(
        "INSERT INTO turns (id, session_id, n, started_at, ended_at, origin, label, outcome) VALUES ('k1', 'sw', 1, '2026-01-02T00:00:00.000Z', '2026-01-02T00:05:00.000Z', 'hive', 'Spec keeper · batch', 'report: done')",
      ).run();
      const spec = hive.cardTokens(id).lanes.find((l) => l.lane === "spec")!;
      expect(spec.rounds.map((r) => r.n)).toEqual([null]);
      expect(spec.rounds[0]!.rows.map((r) => [r.ride, r.turns, r.notRecorded])).toEqual([[null, null, 0], ["Spec keeper · batch", 1, 1]]);
    });

    it("leaves out a session that never got as far as a turn", async () => {
      const { id } = await inRefine();
      db.db.prepare(
        "INSERT INTO sessions (id, card_id, lane, role, kind, started_at) VALUES ('none', ?, 'refine', 'designer', 'conversation', ?)",
      ).run(id, new Date().toISOString());
      expect(hive.cardTokens(id).lanes.flatMap((l) => l.rounds.flatMap((r) => r.rows.map((row) => row.sessionId)))).not.toContain("none");
    });

    it("records empty usage for a turn whose runner never started", async () => {
      const { id, po } = await inRefine();
      po.handlers.onSessionCreated();
      await po.end({ kind: "ok", usage: used(opus(100)) });
      const start = runner.start.bind(runner);
      runner.start = () => {
        throw new Error("spawn failed");
      };
      try {
        hive.sendMessage(id, "Per printer, please.");
      } catch {
        // The caller reports it.
      }
      runner.start = start;
      await waitFor(() => db.turnsFor(po.request.sessionId).length === 2);
      const [, failed] = db.turnsFor(po.request.sessionId);
      expect(failed).toMatchObject({ outcome: "failed: spawn failed", usage: { own: {}, subagents: [] } });
      expect(rowOf(id, "refine", 1, "product-owner")).toMatchObject({ turns: 2, notRecorded: 0, models: opus(100) });
    });
  });
});
