// The Build lane (docs/specs/2026-11-26-build-lane-developer.md), driven through a fake runner on a throwaway repo.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { chatAsMessage, chatResult, Hive } from "./hive";
import { fakePorts, type PortService } from "./preview/ports";
import type { Role } from "./sessions/types";
import { DEVELOPER_SCHEMA } from "./spec/reports";
import { FakeProbe, FakeRunner, type FakeTurn, keeperReport, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};

const plan = {
  status: "done", blockedReason: null,
  steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
  chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }, { name: "ui", owns: ["src/ui.ts"], model: "sonnet" }],
  tests: ["clamps to 8–48"],
};

const done = {
  status: "done", blockedReason: null,
  summary: "Added a font size per printer.",
  departures: [{ step: "Add the setting", what: "Stored it in prefs.json", why: "There is no settings table." }],
  issues: [{ where: "Design, Storage", problem: "The spec names a settings table that doesn't exist.", guess: "prefs.json" }],
  decisions: [{ what: "Default size 12", alternative: "Default size 10" }],
};

const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

/** The git service as a plain object, so a test can make one call fail. */
const gitDeps = { ...git };

describe("Build lane", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let brokenRoles: Set<string>;
  let hub: EventHub;
  let events: HiveEvent[];

  const role = (name: string): Role => {
    if (brokenRoles.has(name)) throw new Error(`roles/${name}.md is broken`);
    return { name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "conversation", instructions: `Be the ${name}.` };
  };
  const newHive = (more: { ports?: PortService } = {}) =>
    new Hive({ db, hub, git: gitDeps, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir, today: () => "2026-11-26", ...more });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    events = [];
    hub.subscribe((e) => events.push(e));
    runner = new FakeRunner();
    brokenRoles = new Set();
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

  /** End a turn and wait for the hive to finish handling it, git included. */
  async function endTurn(turn: FakeTurn, outcome: Parameters<FakeTurn["end"]>[0], id: string) {
    await turn.end(outcome);
    await waitFor(() => hive.card(id).state === "needs-you" || hive.card(id).lane !== "build");
  }

  /**
   * The developer reports blocked; the spec keeper judges the block `no-change` (not about the spec), so the card
   * stops with Retry and Back to Spec (docs/specs/2026-11-28-spec-keeper.md, A blocked build).
   */
  async function blocked(id: string, developer: FakeTurn, reason: string) {
    const keepers = turnsOf("spec-writer").length;
    await developer.end({ kind: "ok", report: { ...done, status: "blocked", blockedReason: reason } });
    await waitFor(() => turnsOf("spec-writer").length === keepers + 1);
    const keeper = lastOf("spec-writer");
    await endTurn(keeper, { kind: "ok", report: keeperReport(keeper.request.message) }, id);
  }

  /** A card whose spec is signed off and whose planner is running. */
  async function inPlan() {
    await hive.addProject(repo.root);
    const project = hive.board().projects[0]!;
    const card = hive.createCard(project.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done"); // the worktree's setup, in the background
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(card.id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(card.id);
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
    await hive.signoff(card.id);
    return { id: card.id, worktree: detail.worktreePath!, planner: runner.last };
  }

  /** A card in Build, its developer's first turn running. */
  async function inBuild() {
    const s = await inPlan();
    await s.planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    return { ...s, developer };
  }

  describe("starting the developer", () => {
    it("brings in main, then starts the developer with the spec, the merge and the plan", async () => {
      const { id, developer } = await inBuild();
      const card = hive.card(id);
      expect(card.lane).toBe("build");
      expect(card.state).toBe("working");
      expect(card.chat[0]).toMatchObject({ kind: "message", from: "hive", text: "Main was already in." });
      expect(developer.request.resume).toBe(false);
      expect(developer.request.outputFormat).toBe(DEVELOPER_SCHEMA);
      expect(developer.request.role.model).toBe("opus");
      expect(developer.request.message).toContain(card.spec!.path);
      expect(developer.request.message).toContain("Bringing in main: main was already in this branch.");
      expect(developer.request.message).toContain("1. Add the setting [chunk: core]");
      expect(developer.request.message).toContain("- ui (sonnet): src/ui.ts");
    });

    it("merges new commits on main into the card's branch first", async () => {
      const s = await inPlan();
      writeFileSync(join(repo.root, "news.txt"), "new on main\n");
      repo.git("add", "news.txt");
      repo.git("commit", "-q", "-m", "news on main");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => turnsOf("developer").length === 1);
      expect(hive.card(s.id).chat[0]).toMatchObject({ text: "Brought in main: 1 new commit." });
      expect(existsSync(join(s.worktree, "news.txt"))).toBe(true);
    });

    it("hands a merge that stopped on conflicts to the developer as its first job", async () => {
      const s = await inPlan();
      writeFileSync(join(s.worktree, "app.txt"), "card\n");
      sh(s.worktree, "commit", "-qam", "card change");
      writeFileSync(join(repo.root, "app.txt"), "main\n");
      repo.git("commit", "-qam", "main change");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => turnsOf("developer").length === 1);
      expect(hive.card(s.id).chat[0]).toMatchObject({ text: expect.stringContaining("stopped on conflicts in app.txt") });
      expect(lastOf("developer").request.message).toMatch(/conflicts in app\.txt\. Resolve them and commit the merge first/);
    });

    it("offers Retry when the role can't load, and Retry brings in main and starts the developer", async () => {
      const s = await inPlan();
      brokenRoles.add("developer");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => hive.card(s.id).chat.some((c) => c.kind === "error"));
      expect(hive.card(s.id)).toMatchObject({ lane: "build", state: "needs-you", turnRunning: false });
      expect(hive.card(s.id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });

      brokenRoles.clear();
      hive.retry(s.id);
      await waitFor(() => turnsOf("developer").length === 1);
      expect(lastOf("developer").request.message).toContain("Bringing in main");
    });
  });

  describe("announcing Build's turn", () => {
    it("Retry after a failed start emits turn.started at once, before the merge, and turn.ended once the developer ends", async () => {
      const s = await inPlan();
      brokenRoles.add("developer");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => hive.card(s.id).chat.some((c) => c.kind === "error"));
      brokenRoles.clear();
      events.length = 0;
      hive.retry(s.id);
      expect(events.map((e) => e.type)).toContain("turn.started");
      expect(turnsOf("developer")).toHaveLength(0);
      await waitFor(() => turnsOf("developer").length === 1);
      expect(events.filter((e) => e.type === "turn.ended")).toHaveLength(0);
      await endTurn(lastOf("developer"), { kind: "error", message: "cut off" }, s.id);
      expect(events.filter((e) => e.type === "turn.ended")).toHaveLength(1);
    });

    it("emits one turn.ended when the runner can't start the developer, and offers Retry", async () => {
      const s = await inPlan();
      vi.spyOn(runner, "start").mockImplementationOnce(() => { throw new Error("spawn failed"); });
      events.length = 0;
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => hive.card(s.id).chat.some((c) => c.kind === "error"));
      expect(events.filter((e) => e.type === "turn.ended")).toHaveLength(1);
      expect(hive.card(s.id).chat.at(-1)).toMatchObject({
        kind: "error", message: expect.stringContaining("Build couldn't start: spawn failed"), actions: ["retry"],
      });
    });
  });

  describe("the developer's report", () => {
    it("stores a done report, commits what's left, lists the changed files, and moves the card to Check", async () => {
      const { id, worktree, developer } = await inBuild();
      writeFileSync(join(worktree, "fonts.ts"), "export const size = 12;\n");
      await endTurn(developer, { kind: "ok", report: done }, id);

      const card = hive.card(id);
      expect(card.lane).toBe("check");
      expect(card.build).toMatchObject({ summary: "Added a font size per printer.", departures: done.departures });
      expect(card.build!.files).toContainEqual({ path: "fonts.ts", added: 1, removed: 0 });
      expect(card.build!.files.some((f) => f.path.startsWith("docs/specs/"))).toBe(true);
      expect(card.issues).toEqual([
        {
          id: expect.any(String), foundIn: "build", where: "Design, Storage", problem: done.issues[0]!.problem, guess: "prefs.json",
          status: "open", judgment: null, answer: null,
        },
      ]);
      expect(card.decisions).toEqual([
        { id: expect.any(String), lane: "build", what: "Default size 12", alternative: "Default size 10", source: "developer" },
      ]);
      expect(sh(worktree, "log", "-1", "--format=%s")).toBe("Build: Printer font size");
      expect(sh(worktree, "status", "--porcelain")).toBe("");
      expect(sh(repo.root, "status", "--porcelain")).toBe("");
    });

    it("keeps a blocked report in Build with Retry and Back to Spec, once the spec keeper finds it isn't about the spec", async () => {
      const { id, developer } = await inBuild();
      await blocked(id, developer, "No printers table.");
      const card = hive.card(id);
      expect(card.lane).toBe("build");
      expect(card.build).toBeNull();
      expect(card.chat.at(-1)).toMatchObject({
        kind: "error", message: "The developer couldn't build this: No printers table. The spec keeper: Not about the spec.",
        actions: ["retry", "back-to-spec"],
      });
    });

    it("lets a missing report be retried in the same session", async () => {
      const { id, developer } = await inBuild();
      await endTurn(developer, { kind: "ok" }, id);
      expect(hive.card(id).chat.at(-1)).toMatchObject({ message: "The developer didn't return a report.", actions: ["retry", "back-to-spec"] });
      hive.retry(id);
      expect(runner.last.request.sessionId).toBe(developer.request.sessionId);
      expect(runner.last.request.message).toBe(developer.request.message);
    });

    // docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md: Retry sends the same message, so Back to Spec stays.
    it("says a hook blocked the developer's message, with Retry and Back to Spec", async () => {
      const { id, developer } = await inBuild();
      await endTurn(developer, { kind: "error", message: "A UserPromptSubmit hook blocked the message: Secret", blockedByHook: "Secret" }, id);
      expect(hive.card(id).chat.at(-1)).toMatchObject({
        kind: "error", message: "A UserPromptSubmit hook blocked the message to the developer, so the developer never started: Secret.",
        actions: ["retry", "back-to-spec"],
      });
    });

    it("offers Retry after Stop", async () => {
      const { id, developer } = await inBuild();
      await hive.stop(id);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(developer.interrupted).toBe(true);
      expect(hive.card(id).chat.at(-1)).toMatchObject({ message: "The developer was stopped.", actions: ["retry"] });
    });

    it("doesn't count a done report while the merge of main is unfinished", async () => {
      const s = await inPlan();
      writeFileSync(join(s.worktree, "app.txt"), "card\n");
      sh(s.worktree, "commit", "-qam", "card change");
      writeFileSync(join(repo.root, "app.txt"), "main\n");
      repo.git("commit", "-qam", "main change");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => turnsOf("developer").length === 1);
      await endTurn(lastOf("developer"), { kind: "ok", report: done }, s.id);

      const card = hive.card(s.id);
      expect(card.lane).toBe("build");
      expect(card.build).toBeNull();
      expect(card.issues).toEqual([]);
      expect(card.chat.at(-1)).toMatchObject({
        message: "The developer reported done, but the merge of main isn't finished.", actions: ["retry", "back-to-spec"],
      });
    });

    it("keeps the report when git refuses the checkpoint, and Retry commits it without running the developer again", async () => {
      const { id, worktree, developer } = await inBuild();
      writeFileSync(join(worktree, "fonts.ts"), "export const size = 12;\n");
      const lock = join(sh(worktree, "rev-parse", "--absolute-git-dir"), "index.lock");
      writeFileSync(lock, "");
      await endTurn(developer, { kind: "ok", report: done }, id);
      expect(hive.card(id)).toMatchObject({ lane: "build", build: { summary: done.summary } });
      expect(hive.card(id).issues).toHaveLength(1);
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });

      execFileSync("rm", [lock]);
      const turns = runner.turns.length;
      hive.retry(id);
      await waitFor(() => hive.card(id).lane === "check");
      // The only new turn is Check's reviewer: the developer didn't run again.
      expect(runner.turns.length).toBe(turns + 1);
      expect(runner.last.request.role.name).toBe("reviewer");
      expect(hive.card(id).build!.files).toContainEqual({ path: "fonts.ts", added: 1, removed: 0 });
      expect(hive.card(id).issues).toHaveLength(1);
    });
  });

  // docs/changelog/2026-12-24-setup-follows-claude-md.md
  describe("a CLAUDE.md that changed since the setup", () => {
    const setupReport = (test: string) => ({
      status: "done", blockedReason: null, installed: "", start: [], test, shared: [], notes: "",
    });

    /** Main raised its test timeout while the card was planned; the developer is done, and the setup runs again. */
    async function refreshing() {
      const s = await inPlan();
      writeFileSync(join(repo.root, "CLAUDE.md"), "Run the tests with timeout 900.\n");
      repo.git("add", "CLAUDE.md");
      repo.git("commit", "-q", "-m", "longer timeout");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => turnsOf("developer").length === 1);
      expect(runner.setupTurns).toHaveLength(1);
      runner.holdSetup = true;
      const developer = lastOf("developer");
      developer.handlers.onSessionCreated();
      await developer.end({ kind: "ok", report: done });
      await waitFor(() => runner.setupTurns.length === 2);
      return { ...s, setup: runner.setupTurns[1]! };
    }

    it("runs the setup again before Check, and Check starts once with the new test command", async () => {
      const { id, setup } = await refreshing();
      expect(hive.card(id)).toMatchObject({ lane: "build", state: "working" });
      expect(turnsOf("reviewer")).toHaveLength(0);
      await setup.end({ kind: "ok", report: setupReport("timeout 900 npm test") });
      await waitFor(() => turnsOf("reviewer").length === 1);
      expect(hive.card(id).lane).toBe("check");
      expect(hive.card(id).setup).toMatchObject({ status: "done", test: "timeout 900 npm test" });
      expect(hive.card(id).setup!.previous).toBeUndefined();
      expect(runner.setupTurns).toHaveLength(2);
      expect(turnsOf("developer")).toHaveLength(1);
    });

    it("goes on to Check with the earlier setup when the new one doesn't finish", async () => {
      const { id, setup } = await refreshing();
      await setup.end({ kind: "ok", report: { ...setupReport(""), status: "blocked", blockedReason: "The install hung." } });
      await waitFor(() => turnsOf("reviewer").length === 1);
      expect(hive.card(id).setup).toMatchObject({ status: "done", installed: "Nothing to install." });
      expect(runner.setupTurns).toHaveLength(2);
    });

    it("goes on to Check with the earlier setup after Stop", async () => {
      const { id } = await refreshing();
      await hive.stop(id);
      await waitFor(() => turnsOf("reviewer").length === 1);
      expect(hive.card(id).setup).toMatchObject({ status: "done", installed: "Nothing to install." });
    });

    it("resumes the setup after a restart, and still reaches Check on the earlier one if it fails", async () => {
      const { id, setup } = await refreshing();
      setup.handlers.onSessionCreated();
      const before = runner.setupTurns.length;
      const restarted = newHive();
      restarted.recoverAfterRestart();
      await waitFor(() => runner.setupTurns.length === before + 1);
      expect(restarted.card(id).state).toBe("working");
      await runner.setupTurns.at(-1)!.end({ kind: "ok" });
      await waitFor(() => restarted.card(id).lane === "check");
      expect(restarted.card(id).setup).toMatchObject({ status: "done", installed: "Nothing to install." });
      restarted.close();
    });

    it("stops what the developer left on the card's ports before the setup's turn starts", async () => {
      const order: string[] = [];
      const ports = fakePorts();
      ports.stopListeners = async () => { order.push(`stop, ${runner.setupTurns.length} setups`); return []; };
      hive.close();
      hive = newHive({ ports });
      await refreshing();
      expect(order).toEqual(["stop, 1 setups"]);
    });

    it("reads as working while the setup runs, after Retry of a failed checkpoint too", async () => {
      const { id, worktree, developer } = await inBuild();
      writeFileSync(join(worktree, "CLAUDE.md"), "Run the tests with timeout 900.\n");
      const commitAll = vi.spyOn(gitDeps, "commitAll").mockRejectedValueOnce(new Error("index.lock exists"));
      runner.holdSetup = true;
      await endTurn(developer, { kind: "ok", report: done }, id);
      commitAll.mockRestore();
      expect(hive.card(id)).toMatchObject({ lane: "build", state: "needs-you" });
      await hive.retry(id);
      await waitFor(() => runner.setupTurns.length === 2);
      expect(hive.card(id)).toMatchObject({ lane: "build", state: "working" });
      await runner.setupTurns[1]!.end({ kind: "ok", report: setupReport("timeout 900 npm test") });
      await waitFor(() => hive.card(id).lane === "check");
    });

    it("runs a setup that had failed again too", async () => {
      const { id, worktree, developer } = await inBuild();
      db.updateCard(id, { setup: { ...hive.card(id).setup!, status: "failed", reason: "No install step." } });
      writeFileSync(join(worktree, "CLAUDE.md"), "Install with npm ci.\n");
      await endTurn(developer, { kind: "ok", report: done }, id);
      expect(runner.setupTurns).toHaveLength(2);
      expect(hive.card(id)).toMatchObject({ lane: "check", setup: { status: "done" } });
    });

    it("leaves the setup alone when no CLAUDE.md changed", async () => {
      const { id, worktree, developer } = await inBuild();
      writeFileSync(join(worktree, "README.md"), "docs\n");
      await endTurn(developer, { kind: "ok", report: done }, id);
      expect(hive.card(id).lane).toBe("check");
      expect(runner.setupTurns).toHaveLength(1);
    });
  });

  describe("Back to Spec from Build", () => {
    it("commits the partial work, reaches the spec writer, and resumes the same developer after a new sign-off", async () => {
      const { id, worktree, developer, planner } = await inBuild();
      writeFileSync(join(worktree, "half.ts"), "// half done\n");
      await blocked(id, developer, "No printers table.");

      await hive.backToSpec(id);
      expect(hive.card(id).lane).toBe("spec");
      expect(sh(worktree, "log", "-1", "--format=%s")).toBe("Build (unfinished): Printer font size");
      const writer = runner.last;
      expect(writer.request.role.name).toBe("spec-writer");
      expect(writer.request.message).toMatch(/The developer couldn't build from the signed-off spec/);
      expect(writer.request.message).toContain("No printers table.");

      const path = join(worktree, hive.card(id).spec!.path);
      writeFileSync(path, "# Printer font size\n\nRevised.\n");
      await writer.end();
      hive.review(id);
      await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
      await hive.signoff(id);
      expect(runner.last.request.sessionId).toBe(planner.request.sessionId);
      await runner.last.end({ kind: "ok", report: plan });
      await waitFor(() => turnsOf("developer").length === 2);
      const again = lastOf("developer");
      expect(again.request.sessionId).toBe(developer.request.sessionId);
      expect(again.request.resume).toBe(true);
      expect(again.request.message).toMatch(/revised and signed off again/);
    });

    it("aborts an unfinished merge of main before committing the partial work", async () => {
      const s = await inPlan();
      writeFileSync(join(s.worktree, "app.txt"), "card\n");
      sh(s.worktree, "commit", "-qam", "card change");
      writeFileSync(join(repo.root, "app.txt"), "main\n");
      repo.git("commit", "-qam", "main change");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => turnsOf("developer").length === 1);
      await blocked(s.id, lastOf("developer"), "Can't resolve.");

      await hive.backToSpec(s.id);
      expect(await git.mergeInProgress(s.worktree)).toBe(false);
      expect(readFileSync(join(s.worktree, "app.txt"), "utf8")).toBe("card\n");
      expect(sh(s.worktree, "status", "--porcelain")).toBe("");
    });

    it("is refused for a build that isn't blocked", async () => {
      const { id } = await inBuild();
      await expect(hive.backToSpec(id)).rejects.toThrow(/Wait for the developer/);
    });
  });

  describe("after a restart", () => {
    it("resumes a cut-off developer turn", async () => {
      await inBuild();
      const before = runner.turns.length;
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(runner.turns.length).toBe(before + 1);
      expect(runner.last.request.message).toMatch(/Carry on with what you were doing, then end with your report/);
      expect(runner.last.request.resume).toBe(true);
      restarted.close();
    });

    it("offers Retry on a card in Build that never started, and Retry starts it", async () => {
      const s = await inPlan();
      brokenRoles.add("developer");
      await s.planner.end({ kind: "ok", report: plan });
      await waitFor(() => hive.card(s.id).chat.some((c) => c.kind === "error"));
      // As for a card planned before this slice: no developer, and no error line yet.
      db.db.prepare("DELETE FROM events WHERE type = 'error'").run();
      brokenRoles.clear();

      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(restarted.card(s.id).chat.at(-1)).toMatchObject({ kind: "error", message: "Build hasn't started yet.", actions: ["retry"] });
      restarted.recoverAfterRestart(); // a second start doesn't add a second line
      expect(restarted.card(s.id).chat.filter((c) => c.kind === "error")).toHaveLength(1);
      restarted.retry(s.id);
      await waitFor(() => turnsOf("developer").length === 1);
      restarted.close();
    });

    it("offers Retry on a stored report whose checkpoint the hive never committed", async () => {
      const { id, worktree, developer } = await inBuild();
      writeFileSync(join(worktree, "fonts.ts"), "x\n");
      const lock = join(sh(worktree, "rev-parse", "--absolute-git-dir"), "index.lock");
      writeFileSync(lock, "");
      await endTurn(developer, { kind: "ok", report: done }, id);
      db.db.prepare("DELETE FROM events WHERE type = 'error'").run();
      execFileSync("rm", [lock]);

      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(restarted.card(id).chat.at(-1)).toMatchObject({ message: expect.stringMatching(/checkpoint wasn't committed/) });
      restarted.retry(id);
      await waitFor(() => restarted.card(id).lane === "check");
      restarted.close();
    });
  });

  it("puts the developer's questions to you on the card", async () => {
    const { id, developer } = await inBuild();
    const answer = developer.handlers.canUseTool(
      "AskUserQuestion",
      { questions: [{ question: "Round up or down?", header: "Rounding", options: [{ label: "Up", description: "" }], multiSelect: false }] },
      new AbortController().signal,
    );
    await waitFor(() => hive.card(id).pending !== null);
    expect(hive.card(id)).toMatchObject({ state: "needs-you", pending: { kind: "question" } });
    hive.answer(hive.card(id).pending!.id, { answers: { "Round up or down?": "Up" } });
    await expect(answer).resolves.toMatchObject({ behavior: "allow" });
  });

  it("keeps the developer's turn going after Chat about this, so it asks again and still reaches Check", async () => {
    const { id, developer } = await inBuild();
    const asked = developer.handlers.canUseTool(
      "AskUserQuestion",
      { questions: [{ question: "Round up or down?", header: "Rounding", options: [{ label: "Up", description: "" }], multiSelect: false }] },
      new AbortController().signal,
    );
    await waitFor(() => hive.card(id).pending !== null);
    const entry = hive.forYou().items.find((i) => i.card.id === id)!;
    expect(entry.kind).toBe("question");
    hive.answer(entry.pending!.id, { chat: "What does the spec say about rounding?" });

    const result = await asked;
    expect(result).toMatchObject({ behavior: "deny" });
    expect(result).not.toHaveProperty("interrupt");
    const message = (result as { message: string }).message;
    expect(message).toContain("What does the spec say about rounding?");
    expect(message).toContain("Don't end your turn to wait for them.");
    expect(message.startsWith("The person wants to clarify these questions")).toBe(false);
    expect(hive.card(id)).toMatchObject({ state: "working", pending: null });
    expect(hive.forYou().items.find((i) => i.card.id === id)).toBeUndefined();

    // The developer asks again, carrying its reply in the question: a new For you entry.
    const again = developer.handlers.canUseTool(
      "AskUserQuestion",
      { questions: [{ question: "The spec says round half up. Up then?", header: "Rounding", options: [{ label: "Up", description: "" }], multiSelect: false }] },
      new AbortController().signal,
    );
    await waitFor(() => hive.card(id).pending !== null);
    const second = hive.forYou().items.find((i) => i.card.id === id)!;
    expect(second).toMatchObject({ kind: "question" });
    expect(second.pending!.id).not.toBe(entry.pending!.id);
    hive.answer(second.pending!.id, { answers: { "The spec says round half up. Up then?": "Up" } });
    await expect(again).resolves.toMatchObject({ behavior: "allow" });

    await endTurn(developer, { kind: "ok", report: done }, id);
    await waitFor(() => hive.card(id).lane === "check");
    expect(hive.card(id).state).not.toBe("stopped");
  });

  // docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md, Ask-again wording.
  describe("Chat about this's press in Build", () => {
    const rounding = { questions: [{ question: "Round up or down?", header: "Rounding", options: [{ label: "Up", description: "" }], multiSelect: false }] };
    const notesOf = (id: string) =>
      hive.card(id).chat.filter((c) => c.kind === "message" && c.text.startsWith("Not answered, to talk it over:"));

    it("stamps the question talking and keeps the turn waiting until your words come", async () => {
      const { id, developer } = await inBuild();
      let settled = false;
      const asked = developer.handlers.canUseTool("AskUserQuestion", rounding, new AbortController().signal);
      void asked.then(() => (settled = true));
      await waitFor(() => hive.card(id).pending !== null);
      const itemId = hive.card(id).pending!.id;
      events.length = 0;
      hive.answer(itemId, { talk: true });

      expect(hive.card(id)).toMatchObject({ state: "needs-you", pending: { id: itemId, talking: true } });
      expect(events).toContainEqual(expect.objectContaining({ type: "pending.updated", cardId: id, pending: expect.objectContaining({ id: itemId, talking: true }) }));
      expect(notesOf(id)).toMatchObject([{ from: "hive", text: "Not answered, to talk it over:\nRound up or down?" }]);
      expect(hive.forYou().items.find((i) => i.card.id === id)).toMatchObject({ kind: "question" });
      await new Promise((r) => setTimeout(r, 20));
      expect(settled).toBe(false);

      expect(() => hive.answer(itemId, { talk: true })).toThrow(expect.objectContaining({ status: 409, message: "You're already talking it over." }));
      expect(() => hive.answer(itemId, { answers: { "Round up or down?": "Up" } })).toThrow(
        expect.objectContaining({ status: 409, message: "You chose to talk this over: write in the chat." }),
      );
      expect(() => hive.answer(itemId, { chat: "/compact" })).toThrow(expect.objectContaining({ status: 409 }));

      hive.answer(itemId, { chat: "What does the spec say about rounding?" });
      await expect(asked).resolves.toEqual({
        behavior: "deny", message: chatResult("What does the spec say about rounding?", "ask-again"),
      });
      expect(hive.card(id)).toMatchObject({ state: "working", pending: null });
      expect(notesOf(id)).toHaveLength(1);
      expect(hive.card(id).chat.at(-1)).toMatchObject({ from: "you", text: "What does the spec say about rounding?" });
    });

    it("sends your words on a talking question whose turn is gone as a new turn, asking again", async () => {
      const { id, developer } = await inBuild();
      void developer.handlers.canUseTool("AskUserQuestion", rounding, new AbortController().signal);
      await waitFor(() => hive.card(id).pending !== null);
      const itemId = hive.card(id).pending!.id;
      hive.answer(itemId, { talk: true });
      const restarted = newHive();
      restarted.recoverAfterRestart(); // the developer's cut-off turn carries on
      const resumed = runner.last;
      restarted.answer(itemId, { chat: "Why not down?" });
      const sent = [...(runner.last === resumed ? [] : [runner.last.request.message]), ...resumed.pushed];
      expect(sent).toEqual([chatAsMessage(rounding.questions, "Why not down?", "ask-again")]);
      expect(notesOf(id)).toHaveLength(1);
      restarted.close();
    });
  });
});
