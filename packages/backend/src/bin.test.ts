// The bin for deleted cards (docs/specs/2026-12-14-bin-for-deleted-cards.md), driven through a fake runner on a
// throwaway repo: Delete stops the card and bins it, Restore brings it back with nothing running, and the hour, Delete
// for good, Empty the bin and a project's removal delete it as Delete did before. Covers the Card Moves rows for
// Delete, Restore, and the hour and Delete for good.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatItem, HiveEvent } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, HttpError, type GitService } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role, TurnOutcome } from "./sessions/types";
import { LimitHold, type Schedule } from "./usage/limitHold";
import { FakeProbe, FakeRunner, type FakeTurn, makeRepo, makeSpecFormat, settle, waitFor, type TempRepo } from "./testing";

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
const passed = { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] };
const SPEC = "# Printer font size\n\nThe spec as signed off.\n";
const LIMIT_TEXT = "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)";
const CUT_OFF = "The last turn was cut off when the card was deleted. Retry carries on.";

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

describe("the bin", { timeout: 30_000 }, () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let hub: EventHub;
  let events: HiveEvent[];
  let apps: ReturnType<typeof fakeApps>;
  let ports: ReturnType<typeof fakePorts>;
  let logged: string[];
  let projectId: string;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = (opts: { gitService?: GitService; parkWaitMs?: number; binHourMs?: number } = {}) => {
    const limit = new LimitHold({ db, timer: captured().timer });
    return new Hive({
      db, hub, git: opts.gitService ?? git, runner, probe: new FakeProbe(), role, log: (m) => logged.push(m),
      specFormatDir: format.dir, today: () => "2026-12-14", apps, ports, limit, timer: captured().timer,
      ...(opts.parkWaitMs ? { parkWaitMs: opts.parkWaitMs } : {}), binHourMs: opts.binHourMs ?? 60_000,
    });
  };

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    hub = new EventHub();
    events = [];
    logged = [];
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
  const lastLine = (id: string, lane: Parameters<HiveDb["chatFor"]>[1]) => {
    const last = db.chatFor(id, lane).at(-1);
    return last?.kind === "error" ? { error: last.message, actions: last.actions } : { note: (last as { text?: string })?.text };
  };
  const rows = (id: string) => (db.db.prepare("SELECT COUNT(*) AS n FROM events WHERE card_id = ?").get(id) as { n: number }).n;
  const refusal = async (fn: () => unknown): Promise<[number, string] | null> => {
    try {
      await fn();
      return null;
    } catch (error) {
      if (error instanceof HttpError) return [error.status, error.message];
      throw error;
    }
  };
  const restart = (opts: Parameters<typeof newHive>[0] = {}) => {
    hive.close();
    hive = newHive(opts);
    hive.recoverAfterRestart();
  };

  /** A card in Refine, its product owner's turn running and its setup done. */
  async function inRefine(title = "Font") {
    const card = hive.createCard(projectId, title, "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status !== "running");
    const po = runner.last;
    po.handlers.onSessionCreated();
    const detail = hive.card(card.id);
    return { id: card.id, po, worktree: detail.worktreePath!, branch: detail.branch!, port: detail.port! };
  }

  /** A card whose spec is signed off, its planner running. */
  async function inPlan(title = "Font") {
    const s = await inRefine(title);
    await s.po.request.hiveTools!.writeBrief!(brief);
    await s.po.end();
    await hive.good(s.id, { skipMockup: true });
    const writer = runner.last;
    writeFileSync(join(s.worktree, hive.card(s.id).spec!.path), SPEC);
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(s.id);
    await runner.last.end({ kind: "ok", report: noFindings });
    await hive.signoff(s.id);
    const planner = runner.last;
    planner.handlers.onSessionCreated();
    return { ...s, planner };
  }

  /** A card in Build, its developer's first turn running. */
  async function inBuild(title = "Font") {
    const s = await inPlan(title);
    await s.planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1 && lastOf("developer").request.cwd === s.worktree);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    await waitFor(() => !(hive as unknown as { starting: Set<string> }).starting.has(s.id));
    return { ...s, developer };
  }

  /** A card in Try it: Check passed. */
  async function inTryIt() {
    const s = await inBuild();
    await s.developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === 1);
    await lastOf("reviewer").end({ kind: "ok", report: passed });
    await waitFor(() => hive.card(s.id).lane === "tryit");
    await waitFor(() => hive.card(s.id).state === "needs-you");
    return s;
  }

  describe("Delete (How to verify, 1)", () => {
    it("takes a Build card off the page at the press, stops the developer, and keeps its worktree and branch", async () => {
      const s = await inBuild();
      const sessionId = s.developer.request.sessionId;
      events.length = 0;
      ports.stopped.length = 0;

      const pending = hive.deleteCard(s.id);
      // At the press, before the developer's turn has ended.
      expect(events).toContainEqual({ type: "card.deleted", cardId: s.id });
      expect(hive.binState(s.id)).toBe("binning");
      const { entry } = await pending;

      expect(s.developer.interrupted).toBe(true);
      expect(existsSync(s.worktree)).toBe(true);
      expect(repo.git("branch", "--list", s.branch)).toContain(s.branch);
      expect(ports.stopped.some((p) => p.worktree === s.worktree && p.ports[0] === s.port)).toBe(true);
      expect(lastLine(s.id, "build")).toEqual({ error: "The developer was stopped.", actions: ["retry"] });
      expect(entry).toMatchObject({
        card: { id: s.id, projectId, title: "Printer font size", lane: "build", branch: s.branch },
        stopped: ["developer"], ideas: [],
      });
      expect(Date.parse(entry.goesAt) - Date.parse(entry.binnedAt)).toBe(60_000);
      expect(db.getCard(s.id)).toBeUndefined();
      expect(db.getCard(s.id, { binned: true })!.binned).toMatchObject({ with: null, stopped: ["developer"] });
      expect(db.getSession(sessionId)!.turnRunning).toBe(false);
      expect(hive.binState(s.id)).toBe("binned");
      expect(events.at(-1)).toEqual({ type: "bin.updated", count: 1 });
      // Nothing of it reached the page after the press.
      expect(events.filter((e) => e.type === "card.updated" && e.card.id === s.id)).toEqual([]);
      expect(hive.bin()).toEqual([entry]);
    });

    it("leaves the card out of the Board, Home, the Ideas page and the Waits for picker, while binning and once binned", async () => {
      const s = await inBuild();
      const idea = hive.createCard(projectId, "Later", "Unrelated.");
      stubborn(s.developer);
      const pending = hive.deleteCard(s.id);
      const seen = () => [
        hive.board().cards.some((c) => c.id === s.id),
        hive.forYou().items.some((i) => i.card.id === s.id),
        hive.waitOptions(projectId, idea.id).options.some((o) => o.id === s.id),
      ];
      expect(seen()).toEqual([false, false, false]);
      await s.developer.end({ kind: "ok", interrupted: true });
      await pending;
      expect(seen()).toEqual([false, false, false]);
      // An idea is left out of its project's Ideas page the same way.
      const { entry } = await hive.deleteCard(idea.id);
      expect(hive.projectIdeas(projectId).ideas).toEqual([]);
      expect(entry.card.lane).toBe("ideas");
      expect(() => hive.card(s.id)).toThrow();
    });

    it("is refused with Stop's words while a start brings in main", async () => {
      const s = await inRefine();
      (hive as unknown as { starting: Set<string> }).starting.add(s.id);
      db.updateCard(s.id, { lane: "build" });
      expect(await refusal(() => hive.deleteCard(s.id))).toEqual([409, "Build is bringing in main. Delete once the developer runs."]);
      (hive as unknown as { starting: Set<string> }).starting.delete(s.id);
      expect(hive.binState(s.id)).toBeNull();
    });

    it("bins the card anyway when the app's clear and a turn's interrupt both throw, and logs both", async () => {
      hive.close();
      hive = newHive({ parkWaitMs: 50 });
      const s = await inBuild();
      s.developer.interrupt = async () => {
        throw new Error("the session is gone");
      };
      apps.clear = async () => {
        throw new Error("the app won't stop");
      };
      const { entry } = await hive.deleteCard(s.id);
      expect(entry.stopped).toEqual(["developer"]);
      expect(db.getCard(s.id, { binned: true })!.binned).not.toBeNull();
      expect(logged.some((m) => m.includes("the session is gone"))).toBe(true);
      expect(logged.some((m) => m.includes("the app won't stop"))).toBe(true);
    });

    it("stamps after Park's wait when a turn never ends; its late end writes nothing, and Restore gives the cut-off line", async () => {
      hive.close();
      hive = newHive({ parkWaitMs: 50 });
      const s = await inBuild();
      stubborn(s.developer);
      await hive.deleteCard(s.id);
      expect(db.getCard(s.id, { binned: true })!.binned).not.toBeNull();
      const written = rows(s.id);

      s.developer.handlers.onTextBlock("A late thought.");
      await s.developer.end({ kind: "ok", report: built });
      await settle();
      expect(rows(s.id) - written).toBe(0);
      expect(db.getCard(s.id, { binned: true })!.lane).toBe("build");

      hive.restore(s.id);
      expect(lastLine(s.id, "build")).toEqual({ error: CUT_OFF, actions: ["retry"] });
      expect(db.getCard(s.id)).toMatchObject({ lane: "build", state: "needs-you" });
      expect(db.getSession(s.developer.request.sessionId)!.turnRunning).toBe(false);
    });

    it("ends a limit wait as Stop ends it, and the header's count drops", async () => {
      const s = await inBuild();
      const outcome: TurnOutcome = {
        kind: "error", message: LIMIT_TEXT,
        apiError: { kind: "limit", error: "rate_limit", text: LIMIT_TEXT, limit: { type: "five_hour", resetsAt: null } },
      };
      await s.developer.end(outcome);
      await waitFor(() => db.getCard(s.id)!.waiting !== null);
      expect(hive.limitWaiting()).toBe(1);
      const { entry } = await hive.deleteCard(s.id);
      expect(entry.stopped).toEqual(["developer"]);
      expect(hive.limitWaiting()).toBe(0);
      expect(db.getCard(s.id, { binned: true })!.waiting).toBeNull();
      expect(lastLine(s.id, "build")).toEqual({ error: "The developer was stopped.", actions: ["retry"] });
      const before = runner.turns.length;
      hive.retryAll();
      await settle();
      expect(runner.turns.length).toBe(before);
    });

    it("stops a Build waiting for its setup with the developer's stopped line, and starts no developer", async () => {
      const s = await inPlan();
      runner.holdSetup = true;
      db.updateCard(s.id, { setup: null });
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => runner.setupTurns.length === 2);
      expect(turnsOf("developer")).toHaveLength(0);
      const { entry } = await hive.deleteCard(s.id);
      expect(entry.stopped).toEqual(["developer"]);
      expect(turnsOf("developer")).toHaveLength(0);
      hive.restore(s.id);
      expect(lastLine(s.id, "build")).toEqual({ error: "The developer was stopped.", actions: ["retry"] });
      expect(db.getCard(s.id)).toMatchObject({ lane: "build", state: "needs-you" });
      await hive.retry(s.id);
      await waitFor(() => turnsOf("developer").length === 1);
    });
  });

  describe("Restore (How to verify, 1)", () => {
    it("brings a Build card back stopped, with Retry, which runs the developer in the same session", async () => {
      const s = await inBuild();
      const sessionId = s.developer.request.sessionId;
      await hive.deleteCard(s.id);
      events.length = 0;

      const { restored } = hive.restore(s.id);

      expect(restored).toEqual([expect.objectContaining({ id: s.id, lane: "build", state: "needs-you" })]);
      expect(hive.card(s.id)).toMatchObject({ lane: "build", turnRunning: false });
      expect(lastLine(s.id, "build")).toEqual({ error: "The developer was stopped.", actions: ["retry"] });
      expect(events).toContainEqual({ type: "card.updated", card: expect.objectContaining({ id: s.id }) });
      expect(events.at(-1)).toEqual({ type: "bin.updated", count: 0 });
      expect(hive.bin()).toEqual([]);
      expect(hive.binState(s.id)).toBeNull();

      const before = runner.turns.length;
      await hive.retry(s.id);
      expect(runner.turns.length).toBe(before + 1);
      expect(runner.last.request).toMatchObject({ sessionId, resume: true });
    });

    it("brings a Try it card back with its app stopped, and starts no app", async () => {
      const s = await inTryIt();
      const setup = db.getCard(s.id)!.setup!;
      db.updateCard(s.id, {
        setup: { ...setup, start: [{ what: "the app", command: `PORT=${s.port} npm run dev`, dir: ".", port: s.port, url: `http://localhost:${s.port}/`, open: true }] },
      });
      await hive.appStart(s.id);
      await waitFor(() => apps.status(s.id).length === 1);
      await hive.deleteCard(s.id);
      expect(apps.stopped).toContain(s.id);
      const started = apps.started.length;

      hive.restore(s.id);
      await settle();
      expect(db.getCard(s.id)).toMatchObject({ lane: "tryit", appStopped: true, state: "needs-you" });
      expect(apps.started.length).toBe(started);
    });

    it("brings back a card whose turn was cut off at a restart with the cut-off line", async () => {
      hive.close();
      hive = newHive({ parkWaitMs: 20 });
      const s = await inRefine();
      stubborn(s.po);
      await hive.deleteCard(s.id);
      expect(db.getSession(s.po.request.sessionId)!.turnRunning).toBe(true);
      restart();
      expect(db.getSession(s.po.request.sessionId)!.turnRunning).toBe(false);
      hive.restore(s.id);
      expect(lastLine(s.id, "refine")).toEqual({ error: CUT_OFF, actions: ["retry"] });
      expect(db.getCard(s.id)!.state).toBe("needs-you");
    });

    it("refuses an idea whose Waits for card is in the bin, and anything after Delete for good or during a removal", async () => {
      const a = await inRefine("Phase 1");
      const b = hive.createCard(projectId, "Phase 2", "After it.", null, undefined, a.id);
      // Binned on its own first, then the card it waits for.
      await hive.deleteCard(b.id);
      await hive.deleteCard(a.id);
      expect(hive.bin().map((e) => e.card.id)).toEqual([a.id, b.id]);
      expect(await refusal(() => hive.restore(b.id))).toEqual([409, "Restore “Phase 1” first: this idea waits for it."]);

      const removing = (hive as unknown as { removingProjects: Set<string> }).removingProjects;
      removing.add(projectId);
      expect(await refusal(() => hive.restore(a.id))).toEqual([404, "It's gone for good."]);
      removing.delete(projectId);

      await hive.deleteForGood(a.id);
      expect(await refusal(() => hive.restore(a.id))).toEqual([404, "It's gone for good."]);
      // The idea that waited for it went with it, or it would come back reading as ready.
      expect(db.getCard(b.id, { binned: true })).toBeUndefined();
      expect(hive.bin()).toEqual([]);
    });
  });

  describe("the ideas that wait for it (How to verify, 2)", () => {
    it("go to the bin with the card, are listed under its entry, and come back with it", async () => {
      const s = await inBuild();
      const b = hive.createCard(projectId, "Phase 2", "The second phase.", null, undefined, s.id).id;
      const c = hive.createCard(projectId, "Phase 3", "The third phase.", null, undefined, b).id;
      events.length = 0;

      const { entry } = await hive.deleteCard(s.id, [b, c]);

      expect(events.filter((e) => e.type === "card.deleted")).toEqual([
        { type: "card.deleted", cardId: s.id }, { type: "card.deleted", cardId: b }, { type: "card.deleted", cardId: c },
      ]);
      expect(db.getCard(b, { binned: true })!.binned).toMatchObject({ with: s.id, stopped: [] });
      expect(db.getCard(c, { binned: true })!.binned).toMatchObject({ with: s.id });
      expect(entry.ideas).toEqual([{ id: b, title: "Phase 2" }, { id: c, title: "Phase 3" }]);
      expect(hive.bin()).toEqual([entry]);
      expect(hive.projectIdeas(projectId).ideas).toEqual([]);

      events.length = 0;
      const { restored } = hive.restore(s.id);
      expect(restored.map((r) => r.id)).toEqual([s.id, b, c]);
      for (const id of [s.id, b, c]) {
        expect(events).toContainEqual({ type: "card.updated", card: expect.objectContaining({ id }) });
        expect(db.getCard(id)!.binned).toBeNull();
      }
      expect(hive.projectIdeas(projectId).ideas.map((i) => i.card.id)).toEqual([b, c]);
      expect(hive.card(s.id).waitedBy.map((w) => w.id)).toEqual([b, c]);
    });
  });

  describe("restarts and the hour (How to verify, 3)", () => {
    it("keeps the entry across a restart with the same time, and runs nothing of it", async () => {
      hive.close();
      hive = newHive({ parkWaitMs: 20 });
      const s = await inBuild();
      stubborn(s.developer);
      const { goesAt } = (await hive.deleteCard(s.id)).entry;
      const sessionId = s.developer.request.sessionId;
      expect(db.getSession(sessionId)!.turnRunning).toBe(true);
      const turns = runner.turns.length;
      const started = apps.started.length;
      const written = rows(s.id);

      restart();
      await settle();

      expect(hive.bin()).toEqual([expect.objectContaining({ card: expect.objectContaining({ id: s.id }), goesAt })]);
      expect(runner.turns.length).toBe(turns);
      expect(apps.started.length).toBe(started);
      expect(rows(s.id)).toBe(written);
      expect(db.getSession(sessionId)!.turnRunning).toBe(false);
      expect(db.getCard(s.id, { binned: true })!.lane).toBe("build");
    });

    it("deletes the entry for good when its hour is up, worktree, branches, rows and a binned idea waiting for it", async () => {
      hive.close();
      hive = newHive({ binHourMs: 50 });
      const s = await inRefine();
      const idea = hive.createCard(projectId, "Later", "Waits for it.", null, undefined, s.id).id;
      // The idea binned on its own, before the card it waits for.
      await hive.deleteCard(idea);
      await hive.deleteCard(s.id);
      events.length = 0;
      await waitFor(() => !db.getCard(s.id, { binned: true }));
      expect(existsSync(s.worktree)).toBe(false);
      expect(repo.git("branch", "--list", s.branch)).toBe("");
      expect(rows(s.id)).toBe(0);
      expect(db.getCard(idea, { binned: true })).toBeUndefined();
      await waitFor(() => hive.bin().length === 0);
      expect(events.filter((e) => e.type === "bin.updated").at(-1)).toEqual({ type: "bin.updated", count: 0 });
    });

    it("deletes an entry whose hour fell due during a restart once recovery is done", async () => {
      const s = await inRefine();
      await hive.deleteCard(s.id);
      // The first hive keeps it for a minute; the second starts after its hour is up.
      restart({ binHourMs: 50 });
      await waitFor(() => !db.getCard(s.id, { binned: true }));
      expect(existsSync(s.worktree)).toBe(false);
      expect(repo.git("branch", "--list", s.branch)).toBe("");
    });
  });

  describe("Delete for good and Empty the bin (How to verify, 4)", () => {
    it("answers what git left, removes git and rows, and leaves the bin empty", async () => {
      const one = await inRefine("One");
      await one.po.end();
      const two = await inRefine("Two");
      await two.po.end();
      const three = hive.createCard(projectId, "Three", "Just an idea.").id;
      await hive.deleteCard(one.id);
      await hive.deleteCard(two.id);
      await hive.deleteCard(three);
      expect(hive.bin().map((e) => e.card.id)).toEqual([three, two.id, one.id]);

      expect(await hive.deleteForGood(one.id)).toEqual({ left: [] });
      expect(existsSync(one.worktree)).toBe(false);
      expect(rows(one.id)).toBe(0);
      expect(hive.bin().map((e) => e.card.id)).toEqual([three, two.id]);

      events.length = 0;
      expect(await hive.emptyBin()).toEqual({ left: [] });
      expect(existsSync(two.worktree)).toBe(false);
      expect(repo.git("branch", "--list", two.branch)).toBe("");
      for (const id of [two.id, three]) expect(db.getCard(id, { binned: true })).toBeUndefined();
      expect(hive.bin()).toEqual([]);
      expect(events.filter((e) => e.type === "bin.updated").at(-1)).toEqual({ type: "bin.updated", count: 0 });
    });

    it("names each card's leftovers in Empty the bin's left", async () => {
      const s = await inRefine();
      await s.po.end();
      await hive.deleteCard(s.id);
      hive.close();
      hive = newHive({ gitService: { ...git, removeWorktree: async () => { throw new Error("the worktree is locked"); } } });
      const { left } = await hive.emptyBin();
      expect(left[0]).toBe(`Font: The worktree ${s.worktree}: the worktree is locked.`);
    });
  });

  describe("a project's removal and the ports", () => {
    it("deletes a binned card for good with its project, and counts it in the question first", async () => {
      const s = await inRefine();
      await s.po.end();
      await hive.deleteCard(s.id);
      expect(await hive.projectRemoval(projectId)).toMatchObject({ cards: 1 });
      events.length = 0;
      await hive.removeProject(projectId);
      expect(db.getCard(s.id, { binned: true })).toBeUndefined();
      expect(existsSync(s.worktree)).toBe(false);
      expect(events).toContainEqual({ type: "bin.updated", count: 0 });
    });

    it("never hands a binned card's port block to another card", async () => {
      const s = await inRefine();
      await s.po.end();
      await hive.deleteCard(s.id);
      const other = await inRefine("Other");
      expect(other.port).not.toBe(s.port);
    });
  });

  it("keeps a message sent as the stopped turn ends, and Restore offers Retry, which sends it in the same session", async () => {
    const s = await inRefine();
    // The turn takes no more input: your message waits for its end, as a follow-up.
    s.po.inputEnded = true;
    hive.sendMessage(s.id, "Per printer, please.");
    const turns = runner.turns.length;
    await hive.deleteCard(s.id);
    expect(runner.turns.length).toBe(turns);
    hive.restore(s.id);
    expect(lastLine(s.id, "refine")).toEqual({
      error: "Your message wasn't sent: the card was deleted before the turn ended. Retry sends it.", actions: ["retry"],
    });
    await hive.retry(s.id);
    expect(runner.turns.length).toBe(turns + 1);
    expect(runner.last.request).toMatchObject({ sessionId: s.po.request.sessionId, message: "Per printer, please." });
  });

  // docs/specs/2026-12-14-commands-in-all-chats.md: the follow-ups run a group at a time, so only the first is kept.
  it("keeps the first group of follow-ups for Retry and says the rest weren't sent when a command waited behind the stopped turn", async () => {
    const s = await inRefine();
    s.po.inputEnded = true;
    hive.sendMessage(s.id, "Per printer, please.");
    hive.sendMessage(s.id, "/context");
    hive.sendMessage(s.id, "And the margins?");
    await hive.deleteCard(s.id);
    hive.restore(s.id);
    expect(lastLine(s.id, "refine")).toEqual({
      error: "Your message wasn't sent: the card was deleted before the turn ended. Retry sends it. " +
        "The 2 messages after it weren't sent either: send them again once Retry's turn has ended.",
      actions: ["retry"],
    });
    await hive.retry(s.id);
    expect(runner.last.request).toMatchObject({ sessionId: s.po.request.sessionId, message: "Per printer, please." });
    const turns = runner.turns.length;
    await runner.last.end();
    expect(runner.turns).toHaveLength(turns);
  });

  it("starts no seeder on Restore when Try it's seeder waited for a setup Delete caught listing files", async () => {
    const s = await inTryIt();
    const internals = hive as unknown as { seederWaitsForSetup: Set<string> };
    // A setup listing its files, with no turn yet, that Try it's seeder waits for.
    db.updateCard(s.id, { setup: { ...db.getCard(s.id)!.setup!, status: "running" } });
    internals.seederWaitsForSetup.add(s.id);
    const seed = db.getCard(s.id)!.seed;
    await hive.deleteCard(s.id);
    expect(internals.seederWaitsForSetup.has(s.id)).toBe(false);
    hive.restore(s.id);
    await settle();
    expect(turnsOf("seeder")).toHaveLength(0);
    expect(db.getCard(s.id)).toMatchObject({ lane: "tryit", seed });
    expect(db.getCard(s.id)!.setup!.status).not.toBe("running");
  });

  it("stores the message of a turn a hand-off starts during Delete, so Retry after Restore sends that one", async () => {
    const s = await inRefine();
    await s.po.end();
    const internals = hive as unknown as {
      binning: Set<string>; startTurn: (cardId: string, sessionId: string, message: string) => void;
    };
    // A hand-off that was handling a report as Delete came: it calls startTurn, which starts nothing for the card.
    internals.binning.add(s.id);
    const turns = runner.turns.length;
    internals.startTurn(s.id, s.po.request.sessionId, "The batch to judge.");
    internals.binning.delete(s.id);
    expect(runner.turns.length).toBe(turns);
    expect(db.getSession(s.po.request.sessionId)!.lastMessage).toBe("The batch to judge.");
  });

  it("puts a binned card's chat lines back with it, Restore's own included", async () => {
    const s = await inRefine();
    s.po.handlers.onTextBlock("Reading the repo.");
    await hive.deleteCard(s.id);
    hive.restore(s.id);
    const chat: ChatItem[] = hive.card(s.id).chat;
    expect(chat.some((c) => c.kind === "message" && c.text === "Reading the repo.")).toBe(true);
  });
});
