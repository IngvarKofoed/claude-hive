// Park: send a card back to Ideas (docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md), driven through a fake
// runner on a throwaway repo. Covers the Card Moves rows for Park and for Start after a Park.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatItem, HiveEvent } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, type GitService } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role, TurnOutcome } from "./sessions/types";
import { LimitHold, type Schedule } from "./usage/limitHold";
import {
  deleteForGood, FakeProbe, FakeRunner, type FakeTurn, keeperReport, makeRepo, makeSpecFormat, settle, waitFor, type TempRepo,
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
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };
const SPEC = "# Printer font size\n\nThe spec as signed off.\n";
const LIMIT_TEXT = "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)";

/** A captured timer: each wait the code asks for, fired by hand. */
function captured() {
  const timers: { ms: number; fn: () => void; done: boolean }[] = [];
  const timer: Schedule = (ms, fn) => {
    const t = { ms, fn, done: false };
    timers.push(t);
    return () => (t.done = true);
  };
  return { timer, pending: () => timers.filter((t) => !t.done) };
}

/** A turn that ignores Stop, as a stuck session might: it ends only when the test says so. */
function stubborn(turn: FakeTurn): FakeTurn {
  turn.interrupt = async () => {
    turn.interrupted = true;
  };
  return turn;
}

describe("Park", { timeout: 30_000 }, () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let hub: EventHub;
  let events: HiveEvent[];
  let apps: ReturnType<typeof fakeApps>;
  let ports: ReturnType<typeof fakePorts>;
  let holdTimers: ReturnType<typeof captured>;
  let limit: LimitHold;
  let projectId: string;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = (gitService: GitService = git, parkWaitMs?: number) => {
    holdTimers = captured();
    limit = new LimitHold({ db, timer: holdTimers.timer });
    return new Hive({
      db, hub, git: gitService, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-03", apps, ports, limit, timer: captured().timer, ...(parkWaitMs ? { parkWaitMs } : {}),
    });
  };

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    hub = new EventHub();
    events = [];
    hub.subscribe((e) => events.push(e));
    format = makeSpecFormat();
    repo = makeRepo();
    apps = fakeApps();
    ports = fakePorts();
    hive = newHive();
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const lines = (chat: ChatItem[]) => chat.map((c) => (c.kind === "message" ? c.text : c.message));
  const refusal = async (p: () => Promise<unknown>) => {
    try {
      await p();
    } catch (error) {
      return [(error as { status: number }).status, (error as Error).message];
    }
    return null;
  };
  /** A moment, so the next start's rows are written after the Park's stamp, as a person's Start always is. */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  /** A card in Refine, its product owner's turn running and its setup done. */
  async function inRefine(title = "Font") {
    const card = hive.createCard(projectId, title, "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status !== "running");
    const po = runner.last;
    po.handlers.onSessionCreated();
    const detail = hive.card(card.id);
    return { id: card.id, po, worktree: detail.worktreePath!, branch: detail.branch! };
  }

  /** A card in Spec with a written spec, the spec writer's turn ended. */
  async function inSpec() {
    const s = await inRefine();
    await s.po.request.hiveTools!.writeBrief!(brief);
    await s.po.end();
    await hive.good(s.id, { skipMockup: true });
    const writer = runner.last;
    const specPath = hive.card(s.id).spec!.path;
    writeFileSync(join(s.worktree, specPath), SPEC);
    writer.handlers.onSessionCreated();
    await writer.end();
    return { ...s, writer, specPath };
  }

  /** A card whose spec is signed off, its planner running. */
  async function inPlan() {
    const s = await inSpec();
    hive.review(s.id);
    await runner.last.end({ kind: "ok", report: noFindings });
    await hive.signoff(s.id);
    const planner = runner.last;
    planner.handlers.onSessionCreated();
    return { ...s, planner };
  }

  /** A card in Build, its developer's first turn running. */
  async function inBuild() {
    const s = await inPlan();
    await s.planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    await waitFor(() => !(hive as unknown as { starting: Set<string> }).starting.has(s.id));
    return { ...s, developer };
  }

  /** A card in Check, its first reviewer running. */
  async function inCheck() {
    const s = await inBuild();
    await s.developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === 1);
    const reviewer = lastOf("reviewer");
    reviewer.handlers.onSessionCreated();
    return { ...s, reviewer };
  }

  /** A card in Try it: Check passed, and the developer's one spec issue was judged and kept. */
  async function inTryIt() {
    const s = await inCheck();
    await s.reviewer.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] } });
    await waitFor(() => hive.card(s.id).lane === "tryit");
    return s;
  }

  describe("from Build while the developer runs (How to verify, 1)", () => {
    it("stops the developer, commits its work to the branch, removes the worktree and keeps the branch", async () => {
      const { id, developer, worktree, branch, specPath } = await inBuild();
      writeFileSync(join(worktree, "half-done.ts"), "export const size = 1;\n");
      events.length = 0;

      const summary = await hive.park(id);

      expect(developer.interrupted).toBe(true);
      expect(summary).toMatchObject({ id, lane: "ideas", state: "needs-you", title: "Font", parkCount: 1 });
      const card = db.getCard(id)!;
      expect(card).toMatchObject({
        lane: "ideas", state: "needs-you", title: "Font", ideaTitle: "Font", branch: null, worktreePath: null, port: null,
        setup: null, brief: null, specPath: null, plan: null, build: null, check: null, amendment: null, checklist: null,
        reviewedSpecHash: null, keeperRounds: 0, judging: null, waiting: null,
      });
      expect(card.parkedAt).not.toBeNull();
      // The branch is kept, its tip is the checkpoint, and it holds the developer's uncommitted file.
      expect(repo.git("branch", "--list", branch)).toContain(branch);
      expect(repo.git("log", "-1", "--format=%s", branch)).toBe("Parked (unfinished): Printer font size");
      expect(repo.git("show", `${branch}:half-done.ts`)).toBe("export const size = 1;");
      expect(existsSync(worktree)).toBe(false);
      // The park event, and the page told.
      expect(db.eventsOf(id, ["park"], { all: true })).toEqual([{
        type: "park", at: card.parkedAt,
        data: { lane: "build", branch, specPath, mockup: null },
      }]);
      expect(events).toContainEqual({ type: "card.updated", card: expect.objectContaining({ id, lane: "ideas", parkCount: 1 }) });
      expect(hive.card(id).parks).toEqual([{ lane: "build", branch, at: card.parkedAt }]);
      // The card page shows nothing of the earlier start.
      expect(hive.card(id)).toMatchObject({ chat: [], issues: [], decisions: [], pending: null, turnRunning: false });
      expect(hive.card(id).history).toEqual({ plans: [], builds: [], checks: [], tryit: [] });
    });

    it("leaves the turn's row ended with its usage, and the session no longer running", async () => {
      const { id, developer } = await inBuild();
      await hive.park(id);
      const session = db.getSession(developer.request.sessionId)!;
      expect(session.turnRunning).toBe(false);
      expect(db.lastTurnFor(session.id)!.outcome).toBe("stopped");
      expect(db.lastTurnFor(session.id)!.endedAt).not.toBeNull();
    });
  });

  describe("the Card Moves rows", () => {
    it("parks from Refine with the product owner and the setup running", async () => {
      runner.holdSetup = true;
      const card = hive.createCard(projectId, "Font", "Make the printer font adjustable.");
      await hive.moveCard(card.id, "refine");
      await waitFor(() => runner.setupTurns.length === 1);
      const setup = runner.setupTurns[0]!;
      const po = runner.last;
      await hive.park(card.id);
      expect(po.interrupted).toBe(true);
      expect(setup.interrupted).toBe(true);
      expect(db.getCard(card.id)).toMatchObject({ lane: "ideas", setup: null, port: null });
    });

    it("parks from Mockup, keeping the mockup's files in the park event", async () => {
      const s = await inRefine();
      await s.po.request.hiveTools!.writeBrief!(brief);
      await s.po.end();
      await hive.good(s.id);
      const designer = runner.last;
      const folder = hive.card(s.id).mockup!.folder;
      writeFileSync(join(s.worktree, folder, "index.html"), "<p>x</p>");
      await designer.request.hiveTools!.setMockup!({ page: `${folder}/index.html` });
      await hive.park(s.id);
      expect(designer.interrupted).toBe(true);
      const [park] = db.eventsOf(s.id, ["park"], { all: true });
      expect(park!.data).toMatchObject({
        lane: "mockup", mockup: { folder, current: { kind: "pages", page: `${folder}/index.html` }, kept: null, files: ["index.html"] },
      });
      expect(db.getCard(s.id)!.mockup).toBeNull();
      expect(repo.git("show", `${s.branch}:${folder}/index.html`)).toBe("<p>x</p>");
    });

    it("parks from Spec while the blind review runs", async () => {
      const s = await inSpec();
      hive.review(s.id);
      const review = runner.last;
      expect(review.request.role.name).toBe("spec-reviewer");
      await hive.park(s.id);
      expect(review.interrupted).toBe(true);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", specPath: null, reviewedSpecHash: null, signoffAfterReview: false });
      // The stopped review writes no line, and nothing of it is remembered.
      expect((hive as unknown as { reviews: Map<string, unknown> }).reviews.has(s.id)).toBe(false);
      expect(db.eventsOf(s.id, ["park"], { all: true })[0]!.data).toMatchObject({ lane: "spec", specPath: s.specPath });
    });

    it("parks from Plan while the planner runs", async () => {
      const s = await inPlan();
      await hive.park(s.id);
      expect(s.planner.interrupted).toBe(true);
      expect(db.getCard(s.id)!.lane).toBe("ideas");
    });

    it("parks from Build while the spec keeper judges a block", async () => {
      const s = await inBuild();
      await s.developer.end({ kind: "ok", report: { ...built, status: "blocked", blockedReason: "No printers table." } });
      await waitFor(() => turnsOf("spec-writer").length === 2);
      const keeper = lastOf("spec-writer");
      expect(db.getCard(s.id)!.judging?.kind).toBe("blocking");
      await hive.park(s.id);
      expect(keeper.interrupted).toBe(true);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", judging: null, blockJudged: false });
    });

    it("parks from Check while the reviewer runs", async () => {
      const s = await inCheck();
      await hive.park(s.id);
      expect(s.reviewer.interrupted).toBe(true);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", check: null, checkRun: null });
    });

    it("parks from Try it, stopping the app the hive runs and sweeping the ports", async () => {
      const s = await inTryIt();
      const port = db.getCard(s.id)!.port!;
      apps.stopped.length = 0;
      ports.stopped.length = 0;
      await hive.park(s.id);
      expect(apps.stopped).toContain(s.id);
      expect(ports.stopped.some((p) => p.worktree === s.worktree && p.ports[0] === port)).toBe(true);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", appStopped: false });
    });

    it("refuses from Ideas, Ship and Done, in the spec's words", async () => {
      const idea = hive.createCard(projectId, "Idea", "Just an idea.");
      expect(await refusal(() => hive.park(idea.id))).toEqual([409, "Park sends a card back to Ideas from Refine through Try it."]);
      for (const lane of ["ship", "done"] as const) {
        db.updateCard(idea.id, { lane });
        expect(await refusal(() => hive.park(idea.id))).toEqual([409, "Park sends a card back to Ideas from Refine through Try it."]);
      }
    });

    it("refuses during another move, while Build brings in main, and for a card being deleted", async () => {
      const s = await inRefine();
      const internals = hive as unknown as { moving: Set<string>; starting: Set<string>; deleting: Set<string> };
      internals.moving.add(s.id);
      expect(await refusal(() => hive.park(s.id))).toEqual([409, "This card is already moving."]);
      internals.moving.delete(s.id);
      internals.starting.add(s.id);
      expect(await refusal(() => hive.park(s.id))).toEqual([409, "Build is bringing in main. Park once the developer runs."]);
      internals.starting.delete(s.id);
      internals.deleting.add(s.id);
      expect(await refusal(() => hive.park(s.id))).toEqual([404, "No such card."]);
      internals.deleting.delete(s.id);
      expect(db.getCard(s.id)!.lane).toBe("refine");
    });
  });

  describe("what Park closes (How to verify, 2)", () => {
    it("withdraws an open question, notes it, and leaves the Park line in the lane it left", async () => {
      const s = await inBuild();
      void s.developer.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "Round up or down?", header: "Rounding", multiSelect: false, options: [{ label: "Up", description: "" }] }],
      }, new AbortController().signal);
      await settle();
      const item = db.openPendingFor(s.id)!;
      expect(hive.forYou().items.some((i) => i.card.id === s.id)).toBe(true);
      events.length = 0;

      await hive.park(s.id);

      expect(db.openPendingFor(s.id)).toBeUndefined();
      const answer = db.db.prepare("SELECT answer FROM pending_items WHERE id = ?").get(item.id) as { answer: string };
      expect(JSON.parse(answer.answer)).toEqual({ withdrawn: true });
      expect(events).toContainEqual({ type: "pending.updated", cardId: s.id, pending: null });
      // An Ideas card waiting for nothing isn't on Home.
      expect(hive.forYou().items.some((i) => i.card.id === s.id)).toBe(false);

      const { visits } = await hive.cardVisits(s.id);
      const build = visits.find((v) => v.lane === "build")!;
      expect(lines(build.chat).slice(-2)).toEqual([
        "Not answered, the card was parked:\nRound up or down?",
        `Parked. The work is kept on ${s.branch}.`,
      ]);
      const after = visits[visits.indexOf(build) + 1]!;
      expect(after).toMatchObject({ lane: "ideas", n: 2, current: true });
      expect(after.cause).toMatchObject({ from: "build", kind: "other", detail: { line: expect.objectContaining({ text: `Parked. The work is kept on ${s.branch}.` }) } });
    });

    it("parks every issue nobody settled, and leaves the settled ones", async () => {
      const s = await inBuild();
      const ids = ["open", "judged", "severe", "waiting", "held", "kept", "spec-fixed"].map((status) => {
        const id = db.addIssue(s.id, { foundIn: "build", where: "Design", problem: status, guess: "x" });
        db.setIssueStatus([id], status as never);
        return id;
      });
      await hive.park(s.id);
      const statuses = db.issuesFor(s.id, { all: true }).map((i) => [i.problem, i.status]);
      expect(statuses).toEqual([
        ["open", "parked"], ["judged", "parked"], ["severe", "parked"], ["waiting", "parked"], ["held", "parked"],
        ["kept", "kept"], ["spec-fixed", "spec-fixed"],
      ]);
      expect(ids).toHaveLength(7);
      expect(hive.card(s.id).issues).toEqual([]);
    });
  });

  describe("waits for Claude's API", () => {
    it("cancels a limit wait: the header's count drops, and a lift starts nothing on the parked card", async () => {
      const s = await inBuild();
      const outcome: TurnOutcome = {
        kind: "error", message: LIMIT_TEXT,
        apiError: { kind: "limit", error: "rate_limit", text: LIMIT_TEXT, limit: { type: "five_hour", resetsAt: null } },
      };
      await s.developer.end(outcome);
      await waitFor(() => db.getCard(s.id)!.waiting !== null);
      expect(hive.limitWaiting()).toBe(1);
      expect(hive.card(s.id).waiting).toMatchObject({ kind: "limit" });

      await hive.park(s.id);

      expect(db.getCard(s.id)!.waiting).toBeNull();
      expect(hive.limitWaiting()).toBe(0);
      const before = runner.turns.length;
      hive.retryAll();
      await settle();
      expect(runner.turns.length).toBe(before);
      expect(db.getCard(s.id)!.lane).toBe("ideas");
    });

    it("cancels an API wait's timer", async () => {
      const s = await inBuild();
      await s.developer.end({
        kind: "error", message: "API Error: Overloaded",
        apiError: { kind: "passing", error: "overloaded", text: "API Error: Overloaded" },
      });
      await waitFor(() => db.getCard(s.id)!.waiting?.kind === "api");
      await hive.park(s.id);
      expect(db.getCard(s.id)!.waiting).toBeNull();
      expect((hive as unknown as { apiTimers: Map<string, unknown> }).apiTimers.has(s.id)).toBe(false);
    });

    it("starts no turn when the limit lifts while Park runs", async () => {
      hive.close();
      hive = newHive(git, 60_000);
      const s = await inBuild();
      await s.developer.end({
        kind: "error", message: LIMIT_TEXT,
        apiError: { kind: "limit", error: "rate_limit", text: LIMIT_TEXT, limit: { type: "five_hour", resetsAt: null } },
      });
      await waitFor(() => db.getCard(s.id)!.waiting !== null);
      // A setup session whose turn ignores Stop keeps Park waiting.
      runner.holdSetup = true;
      hive.setupAgain(s.id);
      await waitFor(() => runner.setupTurns.length === 2);
      const setup = stubborn(runner.setupTurns[1]!);
      const parking = hive.park(s.id);
      await settle();
      const before = runner.turns.length;
      hive.retryAll();
      await settle();
      expect(runner.turns.length).toBe(before);
      await setup.end({ kind: "ok", interrupted: true });
      await parking;
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", waiting: null });
    });
  });

  describe("a stopped turn that outlives the wait", () => {
    it("goes on after parkWaitMs, and the turn's late writes and end reach nothing", async () => {
      hive.close();
      hive = newHive(git, 50);
      const s = await inRefine();
      const po = stubborn(s.po);
      await hive.park(s.id);
      expect(po.interrupted).toBe(true);
      expect(db.getCard(s.id)!.lane).toBe("ideas");
      const sessionId = po.request.sessionId;
      expect(db.getSession(sessionId)!.turnRunning).toBe(true);
      const rows = () => db.chatsByLane(s.id, ["refine"], { all: true }).refine?.length ?? 0;
      const written = rows();

      po.handlers.onTextBlock("A late thought.");
      po.handlers.onChecklist({ kind: "create", id: "1", subject: "x" } as never);
      expect(await po.request.hiveTools!.writeBrief!(brief)).toBe("Not saved: the card was parked.");
      expect(await po.request.hiveTools!.setStatus!({ status: "ready" })).toBe("Not recorded: the card was parked.");
      expect(await po.handlers.canUseTool("AskUserQuestion", { questions: [] }, new AbortController().signal))
        .toMatchObject({ behavior: "deny", interrupt: true });
      await po.end({ kind: "ok", usage: { models: { opus: { input: 10, output: 5, cacheWrite: 0, cacheRead: 0 } }, subagents: [] } } as never);
      await settle();

      expect(rows()).toBe(written);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", brief: null, checklist: null, turnStatus: null, state: "needs-you" });
      expect(db.openPendingFor(s.id)).toBeUndefined();
      expect(db.getSession(sessionId)!.turnRunning).toBe(false);
      const turn = db.lastTurnFor(sessionId)!;
      expect(turn.endedAt).not.toBeNull();
      expect(turn.usage).not.toBeNull();
      // Its mark is gone with it.
      expect((hive as unknown as { parkedSessions: Set<string> }).parkedSessions.has(sessionId)).toBe(false);
    });
  });

  describe("while Park runs", () => {
    it("refuses everything that would start a turn or a process on the card", async () => {
      hive.close();
      hive = newHive(git, 60_000);
      const s = await inSpec();
      const writer = runner.last;
      // Chat with the spec writer, whose turn ignores Stop, and a question waits.
      hive.sendMessage(s.id, "One more thing.");
      const talk = stubborn(runner.last);
      void talk.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "Which?", header: "Pick", multiSelect: false, options: [{ label: "A", description: "" }] }],
      }, new AbortController().signal);
      await settle();
      const item = db.openPendingFor(s.id)!;
      expect(writer).toBeDefined();

      const parking = hive.park(s.id);
      await settle();
      const moving = [409, "This card is moving. Try again in a moment."];
      expect(await refusal(async () => hive.sendMessage(s.id, "Hello"))).toEqual(moving);
      expect(await refusal(async () => hive.retry(s.id))).toEqual(moving);
      expect(await refusal(async () => hive.review(s.id))).toEqual(moving);
      expect(await refusal(async () => hive.answer(item.id, { answers: { "Which?": "A" } }))).toEqual(moving);
      expect(await refusal(async () => hive.answer(item.id, { chat: "Let's talk." }))).toEqual(moving);
      expect(await refusal(async () => hive.setupAgain(s.id))).toEqual(moving);
      expect(await refusal(() => hive.park(s.id))).toEqual([409, "This card is already moving."]);
      expect(await refusal(() => hive.deleteCard(s.id))).toEqual(moving);
      // Stop is a no-op: Park is stopping everything already.
      expect(await refusal(() => hive.stop(s.id))).toBeNull();

      await talk.end({ kind: "ok", interrupted: true });
      await parking;
      expect(db.getCard(s.id)!.lane).toBe("ideas");
    });

    it("refuses the app's Start and Restart in Try it", async () => {
      hive.close();
      hive = newHive(git, 60_000);
      const s = await inTryIt();
      // Prepare it again, whose setup turn ignores Stop, keeps Park waiting.
      runner.holdSetup = true;
      const before = runner.setupTurns.length;
      hive.setupAgain(s.id);
      await waitFor(() => runner.setupTurns.length === before + 1);
      const setup = stubborn(runner.setupTurns.at(-1)!);
      const parking = hive.park(s.id);
      await settle();
      db.updateCard(s.id, { setup: { ...db.getCard(s.id)!.setup!, status: "done" } });
      const moving = [409, "This card is moving. Try again in a moment."];
      expect(await refusal(() => hive.appStart(s.id))).toEqual(moving);
      expect(await refusal(() => hive.appRestart(s.id))).toEqual(moving);
      await setup.end({ kind: "ok", interrupted: true });
      await parking;
      expect(db.getCard(s.id)!.lane).toBe("ideas");
    });

    it("stands down a setup that was listing files, without a session or a port", async () => {
      let release!: () => void;
      const listing = new Promise<void>((resolve) => (release = resolve));
      hive.close();
      hive = newHive({
        ...git,
        listLocalFiles: async (root: string) => {
          await listing;
          return git.listLocalFiles(root);
        },
      });
      const card = hive.createCard(projectId, "Font", "Make the printer font adjustable.");
      await hive.moveCard(card.id, "refine");
      await settle();
      const port = db.getCard(card.id)!.port;
      expect(port).not.toBeNull();
      await hive.park(card.id);
      const sessions = db.sessionsFor(card.id).length;
      release();
      await settle();
      await settle();
      expect(db.sessionsFor(card.id).length).toBe(sessions);
      expect(runner.setupTurns).toHaveLength(0);
      expect(db.getCard(card.id)).toMatchObject({ lane: "ideas", port: null, setup: null });
    });
  });

  describe("when git fails", () => {
    it("leaves the card as Stop would: the note, the role's own stopped line, and a 409 with the reason", async () => {
      hive.close();
      hive = newHive({ ...git, commitAll: async () => { throw new Error("index.lock exists"); } });
      const s = await inBuild();
      const result = await refusal(() => hive.park(s.id));
      expect(result![0]).toBe(409);
      expect(result![1]).toMatch(/^Park didn't finish: Index\.lock exists\.?$/i);
      const card = hive.card(s.id);
      expect(card).toMatchObject({ lane: "build", state: "needs-you", worktreePath: s.worktree, branch: s.branch, parkCount: 0 });
      expect(existsSync(s.worktree)).toBe(true);
      expect(lines(card.chat).slice(-2)).toEqual([
        expect.stringMatching(/^Park didn't finish: .*The card's work is still on its branch and in its worktree\.$/),
        "The developer was stopped.",
      ]);
      expect(card.chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });
      expect(db.getCard(s.id)!.parkedAt).toBeNull();
      expect((hive as unknown as { parkedSessions: Set<string> }).parkedSessions.size).toBe(0);

      // Retry works afterwards: the same developer carries on.
      hive.retry(s.id);
      await waitFor(() => turnsOf("developer").length === 2);
      expect(lastOf("developer").request.sessionId).toBe(s.developer.request.sessionId);
    });

    it("gives a Spec card its spec watch back", async () => {
      hive.close();
      hive = newHive({ ...git, removeWorktree: async () => { throw new Error("the worktree is locked"); } });
      const s = await inSpec();
      await refusal(() => hive.park(s.id));
      expect(db.getCard(s.id)!.lane).toBe("spec");
      // The watch is back: a spec change reaches the page with nothing else reading it.
      events.length = 0;
      writeFileSync(join(s.worktree, s.specPath), `${SPEC}\nChanged.\n`);
      await waitFor(() => events.some((e) => e.type === "spec.updated" && e.cardId === s.id), 5_000);
    });

    it("starts a Try it card's app again", async () => {
      hive.close();
      // Only Park's checkpoint fails: Build's own commits go through.
      hive = newHive({
        ...git,
        commitAll: async (worktree: string, message: string) => {
          if (message.startsWith("Parked")) throw new Error("disk full");
          return git.commitAll(worktree, message);
        },
      });
      const s = await inTryIt();
      const started = apps.started.length;
      await refusal(() => hive.park(s.id));
      expect(db.getCard(s.id)!.lane).toBe("tryit");
      // Park stopped it; it starts again, though the empty setup gives it nothing to run.
      expect(apps.stopped).toContain(s.id);
      await waitFor(() => apps.started.length > started);
      expect(apps.started.at(-1)!.cardId).toBe(s.id);
    });
  });

  describe("restarts", () => {
    it("finishes a Park the restart cut off after git, pruning the missing worktree", async () => {
      const s = await inBuild();
      await s.developer.end({ kind: "ok", report: { ...built, status: "blocked", blockedReason: "x" } });
      await waitFor(() => turnsOf("spec-writer").length === 2);
      await lastOf("spec-writer").end({ kind: "ok", report: keeperReport(lastOf("spec-writer").request.message) });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      repo.git("worktree", "remove", "--force", s.worktree);
      expect(existsSync(s.worktree)).toBe(false);
      await hive.park(s.id);
      expect(db.getCard(s.id)!.lane).toBe("ideas");
      expect(repo.git("worktree", "list")).not.toContain(s.worktree);
      expect(repo.git("branch", "--list", s.branch)).toContain(s.branch);
    });

    it("clears a parked card's lingering session without resuming it or adding a line", async () => {
      hive.close();
      hive = newHive(git, 20);
      const s = await inBuild();
      stubborn(s.developer);
      await hive.park(s.id);
      expect(db.getSession(s.developer.request.sessionId)!.turnRunning).toBe(true);
      const rows = db.chatsByLane(s.id, ["build", "ideas"], { all: true });
      const before = runner.turns.length;

      hive.close();
      hive = newHive();
      hive.recoverAfterRestart();
      await settle();

      expect(db.getSession(s.developer.request.sessionId)!.turnRunning).toBe(false);
      expect(runner.turns.length).toBe(before);
      expect(db.chatsByLane(s.id, ["build", "ideas"], { all: true })).toEqual(rows);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", state: "needs-you" });
    });
  });

  describe("starting again (How to verify, 3)", () => {
    it("begins fresh on hive/<slug>-2 from the latest main, with a new product owner that reads only the idea", async () => {
      const s = await inBuild();
      await hive.park(s.id);
      hive.updateIdea(s.id, { title: "Font", text: "Make the printer font adjustable, per printer.", waitsFor: null });
      writeFileSync(join(repo.root, "news.txt"), "new on main\n");
      repo.git("add", "news.txt");
      repo.git("commit", "-q", "-m", "news on main");
      await tick();

      await hive.moveCard(s.id, "refine");
      await waitFor(() => hive.card(s.id).setup?.status !== "running");

      const card = hive.card(s.id);
      expect(card.branch).toBe(`${s.branch}-2`);
      expect(existsSync(card.worktreePath!)).toBe(true);
      expect(existsSync(join(card.worktreePath!, "news.txt"))).toBe(true);
      expect(card.port).not.toBeNull();
      const po = lastOf("product-owner");
      expect(po.request.sessionId).not.toBe(s.po.request.sessionId);
      expect(po.request.resume).toBe(false);
      expect(po.request.message).toContain("Make the printer font adjustable, per printer.");
      expect(po.request.message).not.toContain("Labels are too small.");
      expect(po.request.message).not.toContain(s.specPath);
      // The card page holds only the new start.
      expect(card.chat.every((c) => c.at > db.getCard(s.id)!.parkedAt!)).toBe(true);
      expect(lines(card.chat)).not.toContain(`Parked. The work is kept on ${s.branch}.`);
      expect(card.history).toEqual({ plans: [], builds: [], checks: [], tryit: [] });
      expect(card.brief).toBeNull();
      expect(card.parks).toHaveLength(1);

      // History lists the earlier visits, then Ideas, then Refine 2; Tokens lists both starts.
      const { visits } = await hive.cardVisits(s.id);
      expect(visits.map((v) => [v.lane, v.n])).toEqual([
        ["ideas", 1], ["refine", 1], ["spec", 1], ["plan", 1], ["build", 1], ["ideas", 2], ["refine", 2],
      ]);
      const tokens = hive.cardTokens(s.id);
      const refine = tokens.lanes.find((l) => l.lane === "refine")!;
      expect(refine.rounds.map((r) => r.n)).toEqual([1, 2]);
    });

    it("shows the earlier start's Spec visit from the branch it was parked on", async () => {
      const s = await inSpec();
      hive.review(s.id);
      await runner.last.end({ kind: "ok", report: noFindings });
      // Leave Spec without a sign-off copy: the spec is read from git.
      await hive.park(s.id);
      await tick();
      await hive.moveCard(s.id, "refine");
      const { visits } = await hive.cardVisits(s.id);
      const spec = visits.find((v) => v.lane === "spec")!;
      expect(spec.artifact).toMatchObject({ lane: "spec", spec: { source: "git", path: s.specPath, text: SPEC } });
    });

    it("takes the next free number when hive/<slug>-2 is already there", async () => {
      const s = await inRefine();
      await hive.park(s.id);
      repo.git("branch", `${s.branch}-2`);
      await tick();
      await hive.moveCard(s.id, "refine");
      expect(hive.card(s.id).branch).toBe(`${s.branch}-3`);
    });
  });

  describe("waits for (How to verify, 4)", () => {
    it("leaves an idea that waits for the parked card waiting, with the lane Ideas", async () => {
      const s = await inBuild();
      const idea = hive.createCard(projectId, "Phase 2", "Builds on it.", null, undefined, s.id);
      await hive.park(s.id);
      expect(hive.board().cards.find((c) => c.id === idea.id)!.waitsFor).toEqual({ id: s.id, title: "Font", lane: "ideas" });
      expect(await refusal(() => hive.moveCard(idea.id, "refine"))).toEqual([409, "Start waits until “Font” is on main."]);
    });

    it("lets a parked card wait for another card, and lists it as ready once that card is on main", async () => {
      const other = await inRefine("Phase 1");
      const s = await inRefine("Font");
      await hive.park(s.id);
      hive.updateIdea(s.id, { title: "Font", text: "Make the printer font adjustable.", waitsFor: other.id });
      expect(hive.forYou().items.some((i) => i.card.id === s.id)).toBe(false);
      db.updateCard(other.id, { lane: "done" });
      const entry = hive.forYou().items.find((i) => i.card.id === s.id)!;
      expect(entry).toMatchObject({ kind: "ready" });
      expect(entry.actions.map((a) => a.id)).toEqual(["start"]);
    });
  });

  describe("Delete and project removal", () => {
    it("removes a parked idea's old branch", async () => {
      const s = await inBuild();
      const idea = hive.createCard(projectId, "Phase 2", "Builds on it.", null, undefined, s.id);
      await hive.park(s.id);
      expect(await deleteForGood(hive, s.id, [idea.id])).toEqual({ left: [] });
      expect(repo.git("branch", "--list", "hive/font*")).toBe("");
    });

    it("removes the old branch of a parked idea that goes with the deleted card's waiting chain", async () => {
      const first = await inRefine("Phase 1");
      const parked = await inRefine("Font");
      await hive.park(parked.id);
      // A parked card's Waits for can be set again: it now waits for the card about to be deleted.
      hive.updateIdea(parked.id, { title: "Font", text: "Make the printer font adjustable.", waitsFor: first.id });
      expect(hive.card(first.id).waitedBy.map((e) => e.id)).toEqual([parked.id]);
      expect(repo.git("branch", "--list", parked.branch)).toContain(parked.branch);

      expect(await deleteForGood(hive, first.id, [parked.id])).toEqual({ left: [] });
      expect(db.getCard(parked.id)).toBeUndefined();
      expect(repo.git("branch", "--list", "hive/phase-1*")).toBe("");
      expect(repo.git("branch", "--list", "hive/font*")).toBe("");
    });

    it("removes the current branch and the old one of a card started again", async () => {
      const s = await inRefine();
      await hive.park(s.id);
      await tick();
      await hive.moveCard(s.id, "refine");
      await waitFor(() => hive.card(s.id).setup?.status !== "running");
      expect(repo.git("branch", "--list", "hive/font*").split("\n")).toHaveLength(2);
      expect(await deleteForGood(hive, s.id)).toEqual({ left: [] });
      expect(repo.git("branch", "--list", "hive/font*")).toBe("");
    });

    it("lists a failing delete of an old branch in left, and deletes the card anyway", async () => {
      const s = await inRefine();
      await hive.park(s.id);
      hive.close();
      hive = newHive({ ...git, deleteBranch: async () => { throw new Error("the branch is checked out"); } });
      const { left } = await deleteForGood(hive, s.id);
      expect(left).toEqual([`The branch ${s.branch}: the branch is checked out.`]);
      expect(db.getCard(s.id)).toBeUndefined();
    });

    it("counts a parked idea whose old branch has commits not on main as unlanded", async () => {
      const s = await inRefine();
      writeFileSync(join(s.worktree, "work.txt"), "work\n");
      await hive.park(s.id);
      const removal = await hive.projectRemoval(projectId);
      expect(removal).toMatchObject({ cards: 1, unlanded: 1 });
    });
  });
});
