// Try it's seeder (docs/specs/2026-12-03-test-data-for-try-it.md), driven through a fake runner, a fake app runner and
// fake ports on a throwaway repo, with real git for the worktree and its data folder.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LANES, type ChatItem, type Lane, type RulebookGroup } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { HttpError, Hive } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role, TurnOutcome } from "./sessions/types";
import { FakeProbe, FakeRunner, type FakeTurn, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";
import { LimitHold, type Schedule } from "./usage/limitHold";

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
const review = { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] };

const BULLETS = ["**Open:** the printer settings show a size field.", "**Clamp:** 60 becomes 48."];
const SPEC = [
  "# Printer font size", "", "## Outcome", "", "**What you get:**", "", "- A size per printer.", "",
  "**How to verify:**", "", ...BULLETS.map((b) => `- ${b}`), "", "## Design", "", "The spec.", "",
].join("\n");

/** A spec with no How-to-verify bullets and no kept mockup: Check's tester has nothing to do, so no seeder runs in Check. */
const SPEC_NO_BULLETS = [
  "# Printer font size", "", "## Outcome", "", "**What you get:**", "", "- A size per printer.", "", "## Design", "", "The spec.", "",
].join("\n");

type Data = { kind: "worktree" | "outside" | "none"; where: string } | null;
const IN_WORKTREE: Data = { kind: "worktree", where: ".hive-data/" };

/** A setup whose app has a page to open on the card's first port, and keeps its data where `data` says. */
const webSetup = (port: number, data: Data = IN_WORKTREE) => ({
  status: "done", blockedReason: null, installed: "npm install", test: "npm test", shared: ["the Redis on 6379"], notes: "",
  start: [{ what: "the app", command: `PORT=${port} npm run dev`, dir: ".", port, url: `http://localhost:${port}/`, open: true }],
  ...(data === null ? {} : { data }),
});
const tested = { status: "done", blockedReason: null, summary: "Checked.", mockup: "", issues: [], shared: [],
  bullets: BULLETS.map((_, i) => ({ n: i + 1, result: "pass", evidence: "Seen." })) };
const seeded = (extra: object = {}) => ({
  status: "done", blockedReason: null, summary: "Two printers, one at 60.", made: ["Two printers", "One printer at size 60"],
  where: ".hive-data/", ...extra,
});

const SEEDER_WORKS = "The seeder is preparing the test data. Wait for it, or Stop it to try the app as it is.";
const CHECK_START_NOTE =
  "The seeder is putting test data in the app, so the tester's How-to-verify checks start where they should. The tester starts " +
  "when it's done.";
const CARRY_ON = "Finish putting the app's data in the state the bullets start from, then end with your report.";
const START_NOTE =
  "The seeder is putting test data in the app, so the How-to-verify checks start where they should. The app starts when it's done.";

/** A captured timer: each wait the code asks for, fired by hand. */
function captured() {
  const timers: { fn: () => void; done: boolean }[] = [];
  const timer: Schedule = (_ms, fn) => {
    const t = { fn, done: false };
    timers.push(t);
    return () => (t.done = true);
  };
  const fire = () => {
    const t = timers.filter((x) => !x.done).at(-1);
    if (!t) throw new Error("No timer is pending");
    t.done = true;
    t.fn();
  };
  return { timer, fire };
}

describe("Try it's seeder", { timeout: 30_000 }, () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let hub: EventHub;
  let apps: ReturnType<typeof fakeApps>;
  let ports: ReturnType<typeof fakePorts>;
  let dataDir: string;
  let limit: LimitHold;
  let rules: RulebookGroup[];
  let setupLimitMs: number | undefined;
  let RESET: string;
  let apiTimers: ReturnType<typeof captured>;
  /** A promise the data folder's making waits for, when a test holds Check's seeder back before its turn exists. */
  let dataGate: Promise<void> | null;
  const gitService = (): typeof git => ({
    ...git,
    ensureDataFolder: async (path: string) => {
      if (dataGate) await dataGate;
      return git.ensureDataFolder(path);
    },
  });

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = () => {
    limit = new LimitHold({ db, timer: captured().timer });
    apiTimers = captured();
    return new Hive({
      db, hub, git: gitService(), runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir, today: () => "2026-12-03",
      apps, ports, dataDir, limit, timer: apiTimers.timer, ...(setupLimitMs ? { setupLimitMs } : {}),
      rulebooks: {
        get: () => (rules.length ? { path: "docs/hive/rulebook.md", blob: "b", groups: rules, unread: 0, changed: null } : null),
        refresh: async () => undefined,
        forget: () => undefined,
      } as never,
    });
  };

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    runner.holdSetup = true;
    hub = new EventHub();
    format = makeSpecFormat();
    repo = makeRepo();
    apps = fakeApps();
    ports = fakePorts();
    rules = [];
    setupLimitMs = undefined;
    dataGate = null;
    dataDir = mkdtempSync(join(tmpdir(), "hive-seeder-data-"));
    RESET = new Date(Math.ceil((Date.now() + 72 * 60_000) / 60_000) * 60_000).toISOString();
    hive = newHive();
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const notes = (id: string, lanes: Lane[] = LANES.map((l) => l.id)) =>
    Object.values(db.chatsByLane(id, lanes)).flat()
      .flatMap((c: ChatItem) => (c.kind === "message" && c.from === "hive" ? [c.text] : []));
  const lastLine = (id: string) => {
    const last = hive.card(id).chat.at(-1)!;
    return last.kind === "error" ? { error: last.message, actions: last.actions } : { note: last.text };
  };
  const appUp = (id: string) => hive.card(id).apps.some((a) => a.state === "running");
  const refusal = async (fn: () => unknown): Promise<[number, string] | null> => {
    try {
      await fn();
      return null;
    } catch (error) {
      if (error instanceof HttpError) return [error.status, error.message];
      throw error;
    }
  };

  /** A card through Build into Check, its first reviewer running; `bullets` false gives a spec the tester has nothing to check. */
  async function toCheck(data: Data = IN_WORKTREE, bullets = true) {
    await hive.addProject(repo.root);
    const project = hive.board().projects[0]!;
    const card = hive.createCard(project.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => runner.setupTurns.length === 1);
    expect(runner.setupTurns[0]!.request.message).toContain(`The data folder: ${join(hive.card(card.id).worktreePath!, ".hive-data")}`);
    await runner.setupTurns[0]!.end({ kind: "ok", report: webSetup(hive.card(card.id).port!, data) });
    await waitFor(() => hive.card(card.id).setup?.status !== "running");
    const worktree = hive.card(card.id).worktreePath!;
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = runner.last;
    writeFileSync(join(worktree, hive.card(card.id).spec!.path), bullets ? SPEC : SPEC_NO_BULLETS);
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(card.id);
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
    await hive.signoff(card.id);
    const planner = runner.last;
    planner.handlers.onSessionCreated();
    await planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    await developer.end({ kind: "ok", report: built });
    return { id: card.id, worktree, port: hive.card(card.id).port!, developer };
  }

  /**
   * A card in Try it by way of a spec with nothing for the tester to check: no tester and no seeder in Check, so Try it's
   * seeder is the one that runs.
   */
  async function inTryIt(data: Data = IN_WORKTREE) {
    const s = await toCheck(data, false);
    await passCheck(s.id);
    return s;
  }

  /** Check's round `round` passes with no tester's part (nothing to check); returns once the card is in Try it. */
  async function passCheck(id: string, round = 1) {
    await waitFor(() => turnsOf("reviewer").length === round);
    const reviewer = lastOf("reviewer");
    reviewer.handlers.onSessionCreated();
    await reviewer.end({ kind: "ok", report: review });
    await waitFor(() => hive.card(id).lane === "tryit");
  }

  /** A card in Check whose reviewer passed round 1 and whose seeder runs, before the tester. */
  async function checkSeeding(data: Data = IN_WORKTREE) {
    const s = await toCheck(data, true);
    await waitFor(() => turnsOf("reviewer").length === 1);
    const reviewer = lastOf("reviewer");
    reviewer.handlers.onSessionCreated();
    await reviewer.end({ kind: "ok", report: review });
    await waitFor(() => turnsOf("seeder").length === 1);
    const seeder = lastOf("seeder");
    seeder.handlers.onSessionCreated();
    return { ...s, reviewer, seeder };
  }

  /** Check's tester of `round` runs and passes every bullet; returns once the card is in Try it. */
  async function testerPasses(id: string, round = 1) {
    await waitFor(() => turnsOf("tester").length === round);
    const tester = lastOf("tester");
    tester.handlers.onSessionCreated();
    await tester.end({ kind: "ok", report: tested });
    await waitFor(() => hive.card(id).lane === "tryit");
  }

  /** A card in Try it, by way of Check's seeder and tester, with the seeder's end `outcome`. */
  async function inTryItSeededInCheck(outcome: TurnOutcome = { kind: "ok", report: seeded() }) {
    const s = await checkSeeding();
    await s.seeder.end(outcome);
    if (outcome.kind === "ok" && (outcome.report as { status?: string } | undefined)?.status === "done") {
      await testerPasses(s.id);
    } else {
      await waitFor(() => hive.card(s.id).state === "needs-you");
      await hive.moveOn(s.id);
      await testerPasses(s.id);
    }
    await waitFor(() => appUp(s.id));
    return s;
  }

  /** A card in Try it whose seeder runs. */
  async function seeding(data: Data = IN_WORKTREE) {
    const s = await inTryIt(data);
    await waitFor(() => turnsOf("seeder").length === 1);
    const seeder = lastOf("seeder");
    seeder.handlers.onSessionCreated();
    return { ...s, seeder };
  }

  /** The seeder's turn ends; waits until the card has settled. */
  async function seederEnds(id: string, seeder: FakeTurn, outcome: TurnOutcome) {
    await seeder.end(outcome);
    await waitFor(() => hive.card(id).state === "needs-you");
  }

  describe("a first visit", () => {
    it("runs the seeder before the app, in a Try it session labelled Test data, told what the data is for", async () => {
      const { id, seeder, worktree, port } = await seeding();
      const card = hive.card(id);
      expect(card.lane).toBe("tryit");
      expect(card.state).toBe("working");
      expect(card.turnRunning).toBe(true);
      expect(card.seed).toMatchObject({ state: "running", made: [], rules: [], endedAt: null, laterVisit: false });
      expect(card.seed!.startedAt).not.toBeNull();
      // No tester ran, and the app doesn't start until the seeder is done.
      expect(card.apps).toEqual([]);
      expect(apps.started.filter((s) => s.cardId === id)).toHaveLength(0);
      expect(turnsOf("tester")).toHaveLength(0);
      expect(notes(id, ["tryit"])).toContain(START_NOTE);
      expect(db.getSession(seeder.request.sessionId)).toMatchObject({ lane: "tryit", role: "seeder", label: "Test data" });
      expect(seeder.request.resume).toBe(false);
      expect(seeder.request.outputFormat).toBeDefined();
      expect(seeder.request.hiveTools).toBeUndefined();
      expect(seeder.request.mcp).toBeUndefined();
      const message = seeder.request.message;
      expect(message).toContain(`The spec is at ${card.specPath}.`);
      expect(message).toContain("- A size per printer.");
      expect(message).toContain("The spec has no How-to-verify bullets");
      expect(message).toContain("enters Try it");
      expect(message).toContain(`The data folder: ${join(worktree, ".hive-data")}.`);
      expect(message).toContain(`.hive-data/, in this worktree`);
      expect(message).toContain(`The card's ports: ${port}–${port + 9}.`);
      expect(message).toContain(`- the app: \`PORT=${port} npm run dev\` in ., on port ${port} (http://localhost:${port}/)`);
      expect(message).toContain("- the Redis on 6379");
      expect(message).not.toContain("This is another run.");
      // The data folder is there, and git ignores it.
      expect(readFileSync(join(worktree, ".hive-data", ".gitignore"), "utf8")).toBe("*\n");
    });

    it("gives the seeder the project's rules for it, and stores them on the seed", async () => {
      rules = [{ role: null, rules: ["Write in British English"] }, { role: "seeder", rules: ["Add cards in all lanes"] }];
      const { id, seeder } = await seeding();
      expect(seeder.request.extraInstructions).toContain("- Add cards in all lanes");
      expect(seeder.request.extraInstructions).toContain("- Write in British English");
      expect(hive.card(id).seed!.rules).toEqual(["Add cards in all lanes"]);
    });

    it("refuses Accept, Send back, the app's Start and Restart and Prepare it again while it seeds", async () => {
      const { id } = await seeding();
      expect(await refusal(() => hive.accept(id))).toEqual([409, SEEDER_WORKS]);
      expect(await refusal(() => hive.feedback(id, { text: "It crashes." }))).toEqual([409, SEEDER_WORKS]);
      expect(await refusal(() => hive.appStart(id))).toEqual([409, "The app starts once the seeder is done."]);
      expect(await refusal(() => hive.appRestart(id))).toEqual([409, "The app starts once the seeder is done."]);
      expect(await refusal(() => hive.setupAgain(id)))
        .toEqual([409, "The seeder is preparing the test data. Prepare it again once it's done."]);
      expect(await refusal(() => hive.prepareTestData(id)))
        .toEqual([409, "The seeder is preparing the test data already."]);
      // A setup's end, or anything else that starts the app, does nothing mid-seed.
      await (hive as unknown as { startApp(id: string): Promise<void> }).startApp(id);
      expect(hive.card(id).apps).toEqual([]);
    });

    it("refuses the seeder's questions", async () => {
      const { id, seeder } = await seeding();
      const decision = await seeder.handlers.canUseTool("AskUserQuestion", { questions: [] }, new AbortController().signal);
      expect(decision).toMatchObject({ behavior: "deny" });
      expect(hive.card(id).pending).toBeNull();
    });

    it("on done: stores what it made, sweeps the ports, says so last, starts the app, and needs you", async () => {
      const { id, seeder, worktree, port } = await seeding();
      const swept = ports.stopped.length;
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      const card = hive.card(id);
      expect(card.seed).toMatchObject({
        state: "ready", reason: null, summary: "Two printers, one at 60.", made: ["Two printers", "One printer at size 60"],
        where: ".hive-data/", laterVisit: false,
      });
      expect(card.seed!.endedAt).not.toBeNull();
      expect(ports.stopped.slice(swept).some((s) => s.worktree === worktree && s.ports[0] === port)).toBe(true);
      expect(lastLine(id)).toEqual({ note: `The test data is ready. The app is starting at http://localhost:${port}/.` });
      await waitFor(() => appUp(id));
      expect(card.state).toBe("needs-you");
      expect(notes(id, ["tryit"]).some((n) => n.includes("uncommitted"))).toBe(false);
      expect(repo.git("-C", worktree, "status", "--porcelain")).toBe("");
    });

    it("notes a tracked file the seeder changed as uncommitted work that won't land", async () => {
      const { id, seeder, worktree } = await seeding();
      writeFileSync(join(worktree, "app.txt"), "changed by the seeder\n");
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      expect(notes(id, ["tryit"]).some((n) => n.startsWith("The worktree has uncommitted changes after the seeder: ") &&
        n.includes("app.txt"))).toBe(true);
      expect(lastLine(id)).toMatchObject({ note: expect.stringMatching(/^The test data is ready\./) });
    });
  });

  describe("an end that doesn't finish", () => {
    it("Stop: the line with Retry, and the app starts on the data as it was left", async () => {
      const { id, seeder } = await seeding();
      await hive.stop(id);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(seeder.interrupted).toBe(true);
      expect(hive.card(id).seed).toMatchObject({ state: "didnt-finish", reason: "The seeder was stopped.", where: ".hive-data/" });
      expect(lastLine(id)).toEqual({ error: "The seeder was stopped.", actions: ["retry"] });
      await waitFor(() => appUp(id));
    });

    it("Retry on the seeder's line runs the seeder again, even with a failed Send back pick's words still waiting", async () => {
      const { id, seeder } = await seeding();
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      // Send back, and its pick is stopped: its words wait, and `judging` stays set.
      await hive.feedback(id, { text: "The label overlaps." });
      const picks = turnsOf("spec-writer").length;
      await hive.stop(id);
      await waitFor(() => !hive.card(id).turnRunning);
      expect(db.getCard(id)!.judging).toMatchObject({ kind: "send-back" });
      expect(hive.card(id).sendBack).not.toBeNull();
      // Prepare test data again, then the seeder is stopped: its line is the lane's last.
      await hive.prepareTestData(id);
      await waitFor(() => turnsOf("seeder").length === 2);
      await hive.stop(id);
      await waitFor(() => hive.card(id).state === "needs-you" && hive.card(id).seed!.state === "didnt-finish");
      expect(lastLine(id)).toEqual({ error: "The seeder was stopped.", actions: ["retry"] });
      await hive.retry(id);
      await waitFor(() => turnsOf("seeder").length === 3);
      expect(turnsOf("spec-writer")).toHaveLength(picks);
      expect(hive.card(id).seed!.state).toBe("running");
    });

    it("Retry on a failed Send back pick's line, written after the seeder's, reads your feedback again", async () => {
      const { id, seeder } = await seeding();
      await hive.stop(id);
      await waitFor(() => hive.card(id).state === "needs-you" && hive.card(id).seed!.state === "didnt-finish");
      expect(seeder.interrupted).toBe(true);
      await hive.feedback(id, { text: "The label overlaps." });
      const picks = turnsOf("spec-writer").length;
      await hive.stop(id);
      await waitFor(() => !hive.card(id).turnRunning);
      expect(lastLine(id)).toMatchObject({ actions: ["retry", "back-to-build", "back-to-spec"] });
      await hive.retry(id);
      await waitFor(() => turnsOf("spec-writer").length === picks + 1);
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(hive.card(id).seed!.state).toBe("didnt-finish");
    });

    it("Retry stops the app, resumes the same seeder session with the again paragraph, and starts the app after", async () => {
      const { id, seeder } = await seeding();
      await hive.stop(id);
      await waitFor(() => appUp(id));
      const stops = apps.stopped.length;
      await hive.retry(id);
      expect(apps.stopped.length).toBeGreaterThan(stops);
      expect(hive.card(id).apps).toEqual([]);
      await waitFor(() => turnsOf("seeder").length === 2);
      const again = lastOf("seeder");
      expect(again.request.sessionId).toBe(seeder.request.sessionId);
      expect(again.request.resume).toBe(true);
      expect(again.request.message).toContain("This is another run.");
      expect(hive.card(id).seed!.state).toBe("running");
      expect(hive.card(id).state).toBe("working");
      await seederEnds(id, again, { kind: "ok", report: seeded() });
      expect(hive.card(id).seed!.state).toBe("ready");
      await waitFor(() => appUp(id));
    });

    const ends: [string, () => TurnOutcome, string][] = [
      ["blocked", () => ({ kind: "ok", report: { ...seeded({ made: ["One printer"] }), status: "blocked", blockedReason: "No way to set a size 60." } }),
        "The seeder couldn't finish the test data: No way to set a size 60. Try it opened anyway, on the data as it left it."],
      ["no report", () => ({ kind: "ok" }), "The seeder didn't return a report. Try it opened anyway, on the data as it left it."],
      ["a failure", () => ({ kind: "error", message: "process exited" }), "The seeder failed: process exited."],
    ];
    for (const [what, outcome, line] of ends) {
      it(`${what}: didn't finish, with its line and Retry, and the app starts`, async () => {
        const { id, seeder } = await seeding();
        await seederEnds(id, seeder, outcome());
        expect(hive.card(id).seed!.state).toBe("didnt-finish");
        expect(lastLine(id)).toEqual({ error: line, actions: ["retry"] });
        await waitFor(() => appUp(id));
      });
    }

    it("keeps what a blocked run made before it stopped", async () => {
      const { id, seeder } = await seeding();
      await seederEnds(id, seeder, ends[0]![1]());
      expect(hive.card(id).seed).toMatchObject({
        state: "didnt-finish", reason: "The seeder couldn't finish the test data: No way to set a size 60.", made: ["One printer"],
      });
    });

    it("stops a seeder that runs longer than the setup's limit", async () => {
      setupLimitMs = 50;
      hive.close();
      hive = newHive();
      const { id, seeder } = await seeding();
      await waitFor(() => seeder.interrupted);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(lastLine(id)).toEqual({ error: "The seeder ran longer than 10 minutes and was stopped.", actions: ["retry"] });
      await waitFor(() => appUp(id));
    });

    it("on the plan's limit: the plain line and Retry, the hold set quietly, no pending retry, and the app starts", async () => {
      const { id, seeder } = await seeding();
      await seederEnds(id, seeder, {
        kind: "error", message: "You've hit your 5-hour limit",
        apiError: { kind: "limit", error: "rate_limit", text: "You've hit your 5-hour limit", limit: { type: "five_hour", resetsAt: RESET } },
      });
      expect(db.getCard(id)!.waiting).toBeNull();
      expect(limit.standing()).toMatchObject({ type: "five_hour" });
      expect(db.getSession(seeder.request.sessionId)!.retryOnLift).toBeNull();
      const last = lastLine(id);
      expect(last).toMatchObject({ actions: ["retry"] });
      expect((last as { error: string }).error).toMatch(/^The seeder hit the 5-hour limit\. It resets at \d\d:\d\d\. Retry then/);
      await waitFor(() => appUp(id));

      // Retry while the hold stands ends at once: Try it never waits for the limit.
      await hive.retry(id);
      await waitFor(() => hive.card(id).state === "needs-you" && hive.card(id).seed!.state === "didnt-finish");
      expect(turnsOf("seeder")).toHaveLength(1);
      expect((lastLine(id) as { error: string }).error).toMatch(/^The seeder didn't run: the 5-hour limit holds\. It resets at \d\d:\d\d\. Retry then\.$/);
      await waitFor(() => appUp(id));
    });
  });

  describe("a later visit", () => {
    it("starts the app on the data as it was left, with a note, when a bug brings the card back", async () => {
      const { id, seeder, developer } = await seeding();
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      await hive.feedback(id, { text: "It crashes with no printers.", lane: "build" });
      await waitFor(() => turnsOf("developer").length === 2);
      expect(lastOf("developer").request.sessionId).toBe(developer.request.sessionId);
      await lastOf("developer").end({ kind: "ok", report: built });
      await passCheck(id, 2);
      await waitFor(() => appUp(id));
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(notes(id, ["tryit"]))
        .toContain("The test data is as you left it: the seeder runs only the first time a card enters Try it.");
      expect(hive.card(id).seed).toMatchObject({ state: "ready", laterVisit: true });
    });

    it("Back to Try it from Ship starts the app only; Prepare test data again is refused outside Try it", async () => {
      const { id, seeder } = await seeding();
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      await waitFor(() => appUp(id));
      await hive.accept(id);
      expect(await refusal(() => hive.prepareTestData(id))).toEqual([409, "Test data is prepared only in Try it."]);
      await hive.backToTryIt(id);
      await waitFor(() => appUp(id));
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(notes(id, ["tryit"])).not.toContain(
        "The test data is as you left it: the seeder runs only the first time a card enters Try it.");
      expect(hive.card(id).seed).toMatchObject({ state: "ready", laterVisit: true });
    });

    it("Prepare test data again stops the app, resumes the seeder, and starts the app after", async () => {
      const { id, seeder } = await seeding();
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      await waitFor(() => appUp(id));
      await hive.prepareTestData(id);
      expect(hive.card(id).apps).toEqual([]);
      await waitFor(() => turnsOf("seeder").length === 2);
      const again = lastOf("seeder");
      expect(again.request.sessionId).toBe(seeder.request.sessionId);
      expect(again.request.message).toContain("This is another run.");
      expect(hive.card(id).state).toBe("working");
      await seederEnds(id, again, { kind: "ok", report: seeded({ made: ["Three printers"] }) });
      expect(hive.card(id).seed).toMatchObject({ state: "ready", made: ["Three printers"], laterVisit: false });
      await waitFor(() => appUp(id));
    });

    it("is seeding from the press on: while the app stops, a second press, Retry, Send back and Accept are refused", async () => {
      const { id, seeder } = await seeding();
      await seederEnds(id, seeder, { kind: "ok", report: { status: "blocked", blockedReason: "No seed command.", summary: "", made: [], where: "" } });
      await waitFor(() => appUp(id));
      // The app takes its time to stop.
      let release!: () => void;
      const stopping = new Promise<void>((resolve) => (release = resolve));
      const clear = apps.clear.bind(apps);
      apps.clear = async (cardId: string) => {
        await stopping;
        return clear(cardId);
      };
      const first = hive.prepareTestData(id);
      expect(hive.card(id).seed!.state).toBe("running");
      expect(hive.card(id).state).toBe("working");
      expect(await refusal(() => hive.prepareTestData(id))).toEqual([409, "The seeder is preparing the test data already."]);
      expect(await refusal(() => hive.retry(id))).toEqual([409, "A turn is already running."]);
      expect(await refusal(() => hive.feedback(id, { text: "It crashes." }))).toEqual([409, SEEDER_WORKS]);
      expect(await refusal(() => hive.accept(id))).toEqual([409, SEEDER_WORKS]);
      release();
      await first;
      await waitFor(() => turnsOf("seeder").length === 2);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(turnsOf("seeder")).toHaveLength(2);
      await seederEnds(id, lastOf("seeder"), { kind: "ok", report: seeded() });
      expect(hive.card(id).seed!.state).toBe("ready");
    });

    it("refuses Prepare test data again while it seeds, while a turn runs, while the setup runs, and while it moves", async () => {
      const { id, seeder } = await seeding();
      expect(await refusal(() => hive.prepareTestData(id))).toEqual([409, "The seeder is preparing the test data already."]);
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      // Your Send back, read by the spec keeper.
      await hive.feedback(id, { text: "The label overlaps." });
      expect(await refusal(() => hive.prepareTestData(id))).toEqual([409, "Wait for the running turn to finish."]);
      await hive.stop(id);
      await waitFor(() => !hive.card(id).turnRunning);
      hive.setupAgain(id);
      await waitFor(() => runner.setupTurns.length === 2);
      expect(await refusal(() => hive.prepareTestData(id)))
        .toEqual([409, "The worktree is being prepared. Prepare test data again once it's done."]);
      await runner.setupTurns[1]!.end({ kind: "ok", report: webSetup(hive.card(id).port!) });
      await waitFor(() => hive.card(id).setup?.status === "done");
      (hive as unknown as { moving: Set<string> }).moving.add(id);
      expect(await refusal(() => hive.prepareTestData(id))).toEqual([409, "This card is moving. Try again in a moment."]);
      (hive as unknown as { moving: Set<string> }).moving.delete(id);
    });
  });

  describe("no data inside the worktree", () => {
    it("enters Try it with no seeder for data kept outside, a note saying why, and the app at once", async () => {
      const { id } = await inTryIt({ kind: "outside", where: "a Postgres server on localhost:5432" });
      await waitFor(() => appUp(id));
      expect(turnsOf("seeder")).toHaveLength(0);
      const project = hive.card(id).projectName;
      const reason = `${project} keeps its data in a Postgres server on localhost:5432, outside the worktree, so the seeder didn't run.`;
      expect(hive.card(id).seed).toMatchObject({ state: "none", reason });
      expect(notes(id, ["tryit"])).toContain(`No test data: ${reason}`);
      expect(hive.card(id).state).toBe("needs-you");
    });

    it("says a setup from before the data field needs preparing again", async () => {
      const { id } = await inTryIt(null);
      await waitFor(() => appUp(id));
      expect(turnsOf("seeder")).toHaveLength(0);
      expect(notes(id, ["tryit"])).toContain("No test data: this worktree was set up before the hive tracked where the app " +
        "keeps its data. Prepare it again, then Prepare test data again.");
      // Prepare test data again reads the plan again: still none, with the same reason.
      await hive.prepareTestData(id);
      expect(turnsOf("seeder")).toHaveLength(0);
      expect(hive.card(id).seed!.state).toBe("none");
    });
  });

  describe("robustness", () => {
    it("seeds a Try it card that has no seed, such as one already there when the seeder came, on Prepare test data again", async () => {
      const { id, seeder } = await seeding();
      await seederEnds(id, seeder, { kind: "ok", report: seeded() });
      await waitFor(() => appUp(id));
      // As a card in Try it from before the seeder, or one whose wait for a setup a restart lost.
      db.updateCard(id, { seed: null });
      expect(hive.card(id).seed).toBeNull();
      await hive.prepareTestData(id);
      await waitFor(() => turnsOf("seeder").length === 2);
      expect(hive.card(id).seed!.state).toBe("running");
      await seederEnds(id, lastOf("seeder"), { kind: "ok", report: seeded() });
      expect(hive.card(id).seed!.state).toBe("ready");
    });

    it("ends a seeder the restart cut off with Retry, without resuming it, and starts the app", async () => {
      const { id } = await seeding();
      hive.close();
      apps = fakeApps();
      hive = newHive();
      hive.recoverAfterRestart();
      await waitFor(() => appUp(id));
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(hive.card(id).seed!.state).toBe("didnt-finish");
      expect(lastLine(id)).toEqual({ error: "The seeder was cut off by a restart.", actions: ["retry"] });
      expect(hive.card(id).state).toBe("needs-you");
      expect(hive.card(id).chat.filter((c) => c.kind === "error")).toHaveLength(1);
    });

    it("Park clears the seed, so a new start seeds afresh", async () => {
      const { id } = await seeding();
      await hive.park(id);
      expect(db.getCard(id)!.seed).toBeNull();
      expect(hive.card(id).seed).toBeNull();
    });

    it("Delete while it seeds stops it, and the card goes to the bin with its seed read as not finished", async () => {
      const { id, seeder, worktree } = await seeding();
      const { entry } = await hive.deleteCard(id);
      expect(seeder.interrupted).toBe(true);
      expect(entry.stopped).toEqual(["seeder"]);
      expect(db.getCard(id)).toBeUndefined();
      const binned = db.getCard(id, { binned: true })!;
      expect(binned.seed).toMatchObject({ state: "didnt-finish", reason: "The seeder was stopped." });
      // Its app didn't start after the stopped seeder: nothing starts on a card going to the bin.
      expect(apps.started.filter((s) => s.cardId === id)).toHaveLength(0);
      expect(binned.appStopped).toBe(true);
      expect(existsSync(worktree)).toBe(true);
    });
  });

  describe("Check's seeder", () => {
    const limitHit = (): TurnOutcome => ({
      kind: "error", message: "You've hit your 5-hour limit",
      apiError: { kind: "limit", error: "rate_limit", text: "You've hit your 5-hour limit", limit: { type: "five_hour", resetsAt: RESET } },
    });
    const blocked = (): TurnOutcome => ({
      kind: "ok", report: { ...seeded({ made: ["One printer"] }), status: "blocked", blockedReason: "No way to set a size 60." },
    });
    const overloaded = (): TurnOutcome => ({
      kind: "error", message: "API Error: Overloaded", apiError: { kind: "passing", error: "overloaded", text: "API Error: Overloaded" },
    });
    const checkLine = (id: string) => {
      const last = hive.card(id).chat.at(-1)!;
      return last.kind === "error" ? { error: last.message, actions: last.actions } : { note: last.text };
    };
    const WAY_ON = ["retry", "move-on"];

    it("runs in Check before the tester, in a Check session labelled Test data, and starts the tester when it's done", async () => {
      const { id, seeder, worktree } = await checkSeeding();
      const card = hive.card(id);
      expect(card.lane).toBe("check");
      expect(card.state).toBe("working");
      expect(turnsOf("tester")).toHaveLength(0);
      expect(card.seed).toMatchObject({ state: "running", lane: "check", made: [], endedAt: null });
      expect(notes(id, ["check"])).toContain(CHECK_START_NOTE);
      expect(db.getSession(seeder.request.sessionId)).toMatchObject({ lane: "check", role: "seeder", label: "Test data" });
      expect(seeder.request.message).toContain(`The card "${card.title}" is in Check. The reviewer has read the branch; the tester checks the How-to-verify bullets in a browser on the app next, and then the person tries them in Try it.`);
      expect(seeder.request.message).toContain(`1. ${BULLETS[0]}`);
      expect(seeder.request.message).toContain(`The data folder: ${join(worktree, ".hive-data")}.`);

      await seeder.end({ kind: "ok", report: seeded() });
      await waitFor(() => turnsOf("tester").length === 1);
      const after = hive.card(id);
      expect(after.seed).toMatchObject({
        state: "ready", lane: "check", made: ["Two printers", "One printer at size 60"], summary: "Two printers, one at 60.",
      });
      expect(after.checkRun).toMatchObject({ round: 1, seeded: true });
      expect(notes(id, ["check"])).toContain("The test data is ready. The tester starts.");
      expect(after.state).toBe("working");
      const message = lastOf("tester").request.message;
      expect(message).toContain("The test data: before your round, the seeder put the app's data in the state the bullets start from.");
      expect(message).toContain("Two printers");
      expect(message).toContain("One printer at size 60");
      expect(message).toContain("Two printers, one at 60.");
    });

    it("seeds before the tester's set-aside, so the put back leaves the seeder's data", async () => {
      const { id, seeder, worktree } = await checkSeeding();
      writeFileSync(join(worktree, ".hive-data", "db.json"), "seeded");
      await seeder.end({ kind: "ok", report: seeded() });
      await waitFor(() => turnsOf("tester").length === 1);
      const tester = lastOf("tester");
      tester.handlers.onSessionCreated();
      expect(readFileSync(join(dataDir, "set-aside", id, "files", ".hive-data", "db.json"), "utf8")).toBe("seeded");
      writeFileSync(join(worktree, ".hive-data", "db.json"), "changed by the tester");
      await tester.end({ kind: "ok", report: tested });
      await waitFor(() => hive.card(id).lane === "tryit");
      expect(readFileSync(join(worktree, ".hive-data", "db.json"), "utf8")).toBe("seeded");
      expect(existsSync(join(dataDir, "set-aside", id))).toBe(false);
    });

    it("tells the tester a seed that didn't finish, and one from an earlier round", async () => {
      const { id, seeder } = await checkSeeding();
      await seeder.end(blocked());
      await waitFor(() => hive.card(id).state === "needs-you");
      await hive.moveOn(id);
      await waitFor(() => turnsOf("tester").length === 1);
      const message = lastOf("tester").request.message;
      expect(message).toContain("The seeder didn't finish the test data. What it made:");
      expect(message).toContain("One printer");
      expect(message).toContain("The seeder couldn't finish the test data: No way to set a size 60.");
    });

    it("leaves a round whose Stop came before the seeder's turn existed stopped, with Retry and Move on, and the round unlanded", async () => {
      let release!: () => void;
      const s = await toCheck();
      dataGate = new Promise<void>((resolve) => (release = resolve));
      await waitFor(() => turnsOf("reviewer").length === 1);
      const reviewer = lastOf("reviewer");
      reviewer.handlers.onSessionCreated();
      await reviewer.end({ kind: "ok", report: review });
      await waitFor(() => hive.card(s.id).seed?.state === "running");
      expect(turnsOf("seeder")).toHaveLength(0);
      const stopping = hive.stop(s.id);
      release();
      await stopping;
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(turnsOf("seeder")).toHaveLength(0);
      expect(checkLine(s.id)).toEqual({ error: "The seeder was stopped.", actions: WAY_ON });
      expect(hive.card(s.id).seed).toMatchObject({ state: "didnt-finish", lane: "check" });
      expect(hive.card(s.id).checkRun).not.toBeNull();
      expect(hive.card(s.id).check).toBeNull();
      expect(turnsOf("tester")).toHaveLength(0);
    });

    it("Stop while its turn runs gives the stopped line with Retry and Move on, and the round isn't landed", async () => {
      const { id, seeder } = await checkSeeding();
      await hive.stop(id);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(seeder.interrupted).toBe(true);
      expect(checkLine(id)).toEqual({ error: "The seeder was stopped.", actions: WAY_ON });
      expect(hive.card(id).checkRun).not.toBeNull();
      expect(hive.card(id).check).toBeNull();
      expect(hive.card(id).lane).toBe("check");
      expect(turnsOf("tester")).toHaveLength(0);
    });

    const ends: [string, () => TurnOutcome, string][] = [
      ["a blocked report", blocked, "The seeder couldn't finish the test data: No way to set a size 60."],
      ["no report", () => ({ kind: "ok" }), "The seeder didn't return a report."],
      ["a failure", () => ({ kind: "error", message: "process exited" }), "The seeder failed: process exited."],
    ];
    for (const [what, outcome, line] of ends) {
      it(`${what}: its line with Retry and Move on, without Try it's tail, and no tester`, async () => {
        const { id, seeder } = await checkSeeding();
        await seederEnds(id, seeder, outcome());
        expect(checkLine(id)).toEqual({ error: line, actions: WAY_ON });
        expect(hive.card(id).seed).toMatchObject({ state: "didnt-finish", lane: "check" });
        expect(hive.card(id).lane).toBe("check");
        expect(turnsOf("tester")).toHaveLength(0);
        expect(apps.started).toHaveLength(0);
      });
    }

    it("keeps what a blocked run made before it stopped", async () => {
      const { id, seeder } = await checkSeeding();
      await seederEnds(id, seeder, blocked());
      expect(hive.card(id).seed).toMatchObject({ made: ["One printer"], where: ".hive-data/" });
    });

    it("stops a seeder that runs longer than the setup's limit, with Retry and Move on", async () => {
      setupLimitMs = 50;
      hive.close();
      hive = newHive();
      const { id, seeder } = await checkSeeding();
      await waitFor(() => seeder.interrupted);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(checkLine(id)).toEqual({ error: "The seeder ran longer than 10 minutes and was stopped.", actions: WAY_ON });
    });

    it("Retry runs it again in the same Check session, told what the last run made, and its done end starts the tester", async () => {
      const { id, seeder } = await checkSeeding();
      await seederEnds(id, seeder, blocked());
      await hive.retry(id);
      await waitFor(() => turnsOf("seeder").length === 2);
      const again = lastOf("seeder");
      expect(again.request.sessionId).toBe(seeder.request.sessionId);
      expect(again.request.resume).toBe(true);
      expect(again.request.message).toContain("This is another run.");
      expect(again.request.message).toContain("What the last run made:");
      expect(again.request.message).toContain("One printer");
      expect(again.request.message).toContain("is in Check");
      expect(hive.card(id).state).toBe("working");
      again.handlers.onSessionCreated();
      await again.end({ kind: "ok", report: seeded() });
      await waitFor(() => turnsOf("tester").length === 1);
      expect(hive.card(id).seed).toMatchObject({ state: "ready", lane: "check" });
      expect(lastOf("tester").request.message).toContain("the seeder put the app's data in the state the bullets start from");
    });

    it("Move on runs the tester on the data as it was left, and lands the round", async () => {
      const { id, seeder } = await checkSeeding();
      await seederEnds(id, seeder, blocked());
      await hive.moveOn(id);
      await waitFor(() => turnsOf("tester").length === 1);
      expect(notes(id, ["check"])).toContain("You moved on without the test data. The tester runs on the data as the seeder left it.");
      expect(hive.card(id).lane).toBe("check");
      await testerPasses(id);
      expect(hive.card(id).check).toMatchObject({ round: 1 });
      expect(hive.card(id).seed).toMatchObject({ state: "didnt-finish", lane: "check" });
      expect(turnsOf("seeder")).toHaveLength(1);
    });

    it("waits for the plan's limit when it hits it, and carries on in the same session at the lift", async () => {
      const { id, seeder } = await checkSeeding();
      await seeder.end(limitHit());
      await waitFor(() => db.getCard(id)!.waiting !== null);
      expect(db.getCard(id)!.waiting).toMatchObject({ kind: "limit", what: "turn", sessionId: seeder.request.sessionId });
      expect(hive.card(id).state).toBe("working");
      expect(hive.card(id).waiting).not.toBeNull();
      hive.retryAll();
      await waitFor(() => turnsOf("seeder").length === 2);
      const again = lastOf("seeder");
      expect(again.request.sessionId).toBe(seeder.request.sessionId);
      expect(again.request.message).toContain(CARRY_ON);
      expect(db.getCard(id)!.waiting).toBeNull();
      again.handlers.onSessionCreated();
      await again.end({ kind: "ok", report: seeded() });
      await waitFor(() => turnsOf("tester").length === 1);
    });

    it("is held back while the limit holds, and starts at the lift", async () => {
      const s = await toCheck();
      await waitFor(() => turnsOf("reviewer").length === 1);
      const reviewer = lastOf("reviewer");
      reviewer.handlers.onSessionCreated();
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      await reviewer.end({ kind: "ok", report: review });
      await waitFor(() => db.getCard(s.id)!.waiting !== null);
      expect(turnsOf("seeder")).toHaveLength(0);
      expect(db.getCard(s.id)!.waiting).toMatchObject({ kind: "limit", started: false });
      expect(hive.card(s.id).state).toBe("working");
      hive.retryAll();
      await waitFor(() => turnsOf("seeder").length === 1);
      expect(lastOf("seeder").request.message).toContain("is in Check");
    });

    it("Stop on a waiting seeder gives the stopped line with Retry and Move on", async () => {
      const { id, seeder } = await checkSeeding();
      await seeder.end(limitHit());
      await waitFor(() => db.getCard(id)!.waiting !== null);
      await hive.stop(id);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(db.getCard(id)!.waiting).toBeNull();
      expect(checkLine(id)).toEqual({ error: "The seeder was stopped.", actions: WAY_ON });
    });

    it("tries a passing failure again after the waits, and the fourth gives its line with Retry and Move on", async () => {
      const { id, seeder } = await checkSeeding();
      await seeder.end(overloaded());
      await waitFor(() => db.getCard(id)!.waiting?.kind === "api");
      expect(db.getCard(id)!.waiting).toMatchObject({ kind: "api", attempt: 1 });
      for (let n = 2; n <= 4; n++) {
        apiTimers.fire();
        await waitFor(() => turnsOf("seeder").length === n);
        const turn = lastOf("seeder");
        expect(turn.request.sessionId).toBe(seeder.request.sessionId);
        if (n === 2) expect(turn.request.message).toContain("Your last turn stopped on an API error.");
        turn.handlers.onSessionCreated();
        await turn.end(overloaded());
      }
      await waitFor(() => hive.card(id).state === "needs-you");
      const line = checkLine(id) as { error: string; actions: string[] };
      expect(line.error).toMatch(/^The seeder failed 4 times in /);
      expect(line.actions).toEqual(WAY_ON);
      expect(db.getCard(id)!.waiting).toBeNull();
    });

    it("refuses Set up again while it runs", async () => {
      const { id } = await checkSeeding();
      expect((await refusal(() => hive.setupAgain(id)))![0]).toBe(409);
    });

    it("leaves changes outside the data folder noted, stored, and told to the developer on the next entry to Build", async () => {
      const { id, seeder, worktree, developer } = await checkSeeding();
      writeFileSync(join(worktree, "app.txt"), "changed by the seeder\n");
      await seeder.end({ kind: "ok", report: seeded() });
      await waitFor(() => turnsOf("tester").length === 1);
      expect(notes(id, ["check"]).some((n) => n.startsWith("The seeder left changes outside its data folder:") && n.includes("app.txt")))
        .toBe(true);
      expect(hive.card(id).seed!.changed.some((c) => c.includes("app.txt"))).toBe(true);
      const tester = lastOf("tester");
      tester.handlers.onSessionCreated();
      await tester.end({ kind: "ok", report: { ...tested, bullets: [{ n: 1, result: "fail", evidence: "No." }, { n: 2, result: "pass", evidence: "Seen." }] } });
      await waitFor(() => turnsOf("developer").length === 2);
      const message = lastOf("developer").request.message;
      expect(lastOf("developer").request.sessionId).toBe(developer.request.sessionId);
      expect(message).toContain("Before Check's tester, the seeder left these changes outside its data folder");
      expect(message).toContain("app.txt");
      expect(hive.card(id).seed!.changed).toEqual([]);
    });
  });

  describe("Try it after a seed in Check", () => {
    it("starts no seeder, notes the data came from before Check's tester, and reads as no later visit; a later visit says as you left it", async () => {
      const { id, developer } = await inTryItSeededInCheck();
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(notes(id, ["tryit"])).toContain(
        "The test data was prepared before Check's tester. The tester worked on it and its changes were put back, so the app opens on the seeder's data.");
      expect(hive.card(id).seed).toMatchObject({ state: "ready", lane: "check", laterVisit: false });
      expect(hive.card(id).state).toBe("needs-you");

      await hive.feedback(id, { text: "It crashes with no printers.", lane: "build" });
      await waitFor(() => turnsOf("developer").length === 2);
      expect(lastOf("developer").request.sessionId).toBe(developer.request.sessionId);
      await lastOf("developer").end({ kind: "ok", report: built });
      await waitFor(() => turnsOf("reviewer").length === 2);
      await lastOf("reviewer").end({ kind: "ok", report: review });
      await testerPasses(id, 2);
      await waitFor(() => appUp(id));
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(lastOf("tester").request.message).toContain("Test data was prepared earlier.");
      expect(notes(id, ["tryit"]))
        .toContain("The test data is as you left it: the seeder runs only the first time a card enters Try it.");
      expect(hive.card(id).seed).toMatchObject({ state: "ready", laterVisit: true });
    });

    it("after a seeder that didn't finish and Move on, opens with its own note and seed didnt-finish in Check's lane", async () => {
      const { id } = await inTryItSeededInCheck({ kind: "error", message: "process exited" });
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(hive.card(id).seed).toMatchObject({ state: "didnt-finish", lane: "check", laterVisit: false });
      expect(notes(id, ["tryit"])).toContain(
        "The seeder didn't finish before Check's tester, so the app opens on the data as it left it. Prepare test data again runs it again.");
    });

    it("Prepare test data again runs a new Try it seeder session, told what the Check run made", async () => {
      const { id, seeder } = await inTryItSeededInCheck();
      await hive.prepareTestData(id);
      await waitFor(() => turnsOf("seeder").length === 2);
      const again = lastOf("seeder");
      expect(again.request.sessionId).not.toBe(seeder.request.sessionId);
      expect(db.getSession(again.request.sessionId)).toMatchObject({ lane: "tryit", role: "seeder" });
      expect(again.request.message).toContain("enters Try it");
      expect(again.request.message).toContain("This is another run.");
      expect(again.request.message).toContain("What the last run made:");
      expect(again.request.message).toContain("Two printers");
      expect(hive.card(id).seed).toMatchObject({ state: "running", lane: "tryit" });
      await seederEnds(id, again, { kind: "ok", report: seeded() });
      expect(hive.card(id).seed).toMatchObject({ state: "ready", lane: "tryit" });
    });
  });

  describe("a restart", () => {
    it("resumes a Check seeder's running turn once, with the restart's carry-on words", async () => {
      const { id, seeder } = await checkSeeding();
      hive.close();
      hive = newHive();
      hive.recoverAfterRestart();
      await waitFor(() => turnsOf("seeder").length === 2);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(turnsOf("seeder")).toHaveLength(2);
      const resumed = lastOf("seeder");
      expect(resumed.request.sessionId).toBe(seeder.request.sessionId);
      expect(resumed.request.resume).toBe(true);
      expect(resumed.request.message).toContain(`Your last turn was cut off when the hive stopped. ${CARRY_ON}`);
      expect(hive.card(id).state).toBe("working");
    });

    it("ends a Check seed that has no turn and no wait with Retry and Move on, and no tester line", async () => {
      const { id, seeder } = await checkSeeding();
      hive.close();
      db.updateSession(seeder.request.sessionId, { turnRunning: false });
      hive = newHive();
      hive.recoverAfterRestart();
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(turnsOf("seeder")).toHaveLength(1);
      expect(hive.card(id).seed).toMatchObject({ state: "didnt-finish", lane: "check" });
      const errors = hive.card(id).chat.filter((c) => c.kind === "error");
      expect(errors.at(-1)).toMatchObject({ message: "The seeder was cut off by a restart.", actions: ["retry", "move-on"] });
      expect(errors.some((c) => c.kind === "error" && c.message === "The tester hasn't started yet.")).toBe(false);
      expect(hive.card(id).chat.at(-1)).toMatchObject({ message: "The seeder was cut off by a restart." });
    });
  });
});
