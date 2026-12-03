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
const START_NOTE =
  "The seeder is putting test data in the app, so the How-to-verify checks start where they should. The app starts when it's done.";

/** A captured timer: each wait the code asks for, fired by hand. */
function captured() {
  const timer: Schedule = () => () => undefined;
  return { timer };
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

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = () => {
    limit = new LimitHold({ db, timer: captured().timer });
    return new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir, today: () => "2026-12-03",
      apps, ports, dataDir, limit, timer: captured().timer, ...(setupLimitMs ? { setupLimitMs } : {}),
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

  /** A card through Build and Check's passing round into Try it; returns once the seeder has started, or the app. */
  async function inTryIt(data: Data = IN_WORKTREE) {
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
    writeFileSync(join(worktree, hive.card(card.id).spec!.path), SPEC);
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
    await passCheck(card.id);
    return { id: card.id, worktree, port: hive.card(card.id).port!, developer };
  }

  /** Check's round `round` passes, the tester's part too; returns once the card is in Try it. */
  async function passCheck(id: string, round = 1) {
    await waitFor(() => turnsOf("reviewer").length === round);
    const reviewer = lastOf("reviewer");
    reviewer.handlers.onSessionCreated();
    await reviewer.end({ kind: "ok", report: review });
    await waitFor(() => turnsOf("tester").length === round);
    const tester = lastOf("tester");
    tester.handlers.onSessionCreated();
    await tester.end({ kind: "ok", report: tested });
    await waitFor(() => hive.card(id).lane === "tryit");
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
      // The tester's run started the app; nothing has started it since it was cleared for Try it.
      expect(card.apps).toEqual([]);
      expect(apps.started.filter((s) => s.cardId === id)).toHaveLength(1);
      expect(notes(id, ["tryit"])).toContain(START_NOTE);
      expect(db.getSession(seeder.request.sessionId)).toMatchObject({ lane: "tryit", role: "seeder", label: "Test data" });
      expect(seeder.request.resume).toBe(false);
      expect(seeder.request.outputFormat).toBeDefined();
      expect(seeder.request.hiveTools).toBeUndefined();
      expect(seeder.request.mcp).toBeUndefined();
      const message = seeder.request.message;
      expect(message).toContain(`The spec is at ${card.specPath}.`);
      expect(message).toContain("- A size per printer.");
      expect(message).toContain(`1. ${BULLETS[0]}`);
      expect(message).toContain(`2. ${BULLETS[1]}`);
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

    it("Delete while it seeds stands its turn down", async () => {
      const { id, seeder, worktree } = await seeding();
      await hive.deleteCard(id);
      expect(seeder.interrupted).toBe(true);
      expect(db.getCard(id)).toBeUndefined();
      expect(existsSync(worktree)).toBe(false);
    });
  });
});
