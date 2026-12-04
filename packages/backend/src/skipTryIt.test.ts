// Skip Try it when there's nothing to try (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md), driven
// through a fake runner, a fake app runner and fake ports on a throwaway repo, with real git for the worktree.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LANES, type ChatItem, type Lane, type PendingItem, type SendBackPoint } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, type FakeTurn, keeperReport, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";
import { LimitHold, type Schedule } from "./usage/limitHold";

const brief = {
  title: "Planner wording", problem: "Plans are long.", whoItsFor: "Whoever reads plans",
  whatDoneLooksLike: ["Shorter plans"], outOfScope: [], openPoints: [],
};
const plan = {
  status: "done", blockedReason: null,
  steps: [{ title: "Reword the role", detail: "Shorter.", chunk: "core", check: "read it" }],
  chunks: [{ name: "core", owns: ["roles/planner.md"], model: "opus" }],
  tests: ["roles.test.ts"],
};
const built = { status: "done", blockedReason: null, summary: "Reworded the planner.", departures: [], issues: [], decisions: [] };
const storage = { where: "Design, Storage", problem: "The spec names a file that doesn't exist.", guess: "roles/plan.md" };
const review = { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], smallBugs: [], issues: [] };
const clampBug = { where: "roles/planner.md:3", problem: "The old wording is still there." };
const docBug = { where: "docs/CONCEPT.md:10", problem: "A typo." };

const REASON = "Only the planner's instructions change, so there's nothing to open in the app.";
const BULLETS = ["**Plan:** a new plan has at most 5 steps.", "**Read:** the planner reads the rulebook."];
const specWith = (reason: string | null) => [
  "# Planner wording", "", "## Outcome", "", "**What you get:**", "", "- Shorter plans.", "",
  "**How to verify:**", "", ...BULLETS.map((b) => `- ${b}`), "",
  ...(reason === null ? [] : ["**Nothing to try:**", "", reason, ""]),
  "## Design", "", "The spec.", "",
].join("\n");

const IN_WORKTREE = { kind: "worktree" as const, where: ".hive-data/" };
const webSetup = (port: number) => ({
  status: "done", blockedReason: null, installed: "npm install", test: "npm test", shared: [], notes: "",
  start: [{ what: "the app", command: `PORT=${port} npm run dev`, dir: ".", port, url: `http://localhost:${port}/`, open: true }],
  data: IN_WORKTREE,
});
/** The tester passes the first bullet and can't verify the second. */
const tested = {
  status: "done", blockedReason: null, summary: "Checked.", mockup: "", issues: [], shared: [],
  bullets: [{ n: 1, result: "pass", evidence: "Seen." }, { n: 2, result: "cant-verify", evidence: "No rulebook here." }],
};
const seeded = { status: "done", blockedReason: null, summary: "One project.", made: ["One project"], where: ".hive-data/" };
const crash: SendBackPoint = { what: "The plan still has 9 steps", kind: "bug", why: "The spec says 5." };

const ROUND_LIMIT = (found: string) =>
  `Round 2 still found ${found}, and Check runs only 2 rounds without you. Back to Build gives the developer one more ` +
  "round; Move on takes the card to Ship as built.";
const SKIP_NOTE =
  `Try it is skipped: ${REASON} Land on main when you're ready, or press Back to Try it to try it after all.`;
const SHIP_SMALL = "Check left 1 small bug as it is: it's listed under Check. Back to Try it, then Send back, can ask for any of them.";
const SHIP_TESTER = "The tester passed 1 of the 2 How-to-verify bullets. 1 wasn't tried: Ship lists it.";

describe("skipping Try it", { timeout: 30_000 }, () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let apps: ReturnType<typeof fakeApps>;
  let dataDir: string;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const timer: Schedule = () => () => undefined;

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    runner.holdSetup = true;
    format = makeSpecFormat();
    repo = makeRepo();
    apps = fakeApps();
    dataDir = mkdtempSync(join(tmpdir(), "hive-skip-data-"));
    hive = new Hive({
      db, hub: new EventHub(), git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-04", apps, ports: fakePorts(), dataDir, limit: new LimitHold({ db, timer }), timer, parkWaitMs: 2_000,
    });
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
  const lastLine = (id: string, lane: Lane) => db.lastChatItem(id, lane);
  const appStarts = (id: string) => apps.started.filter((s) => s.cardId === id).length;
  const settled = (id: string) => waitFor(() => hive.card(id).lane !== "check" || hive.card(id).state === "needs-you");
  const question = (id: string) => hive.card(id).pending as Extract<PendingItem, { kind: "question" }> | null;
  const entry = (id: string) => hive.forYou().items.find((i) => i.card.id === id);

  /** A card whose spec is signed off with `spec` on disk, and whose developer runs. */
  async function inBuild(spec = specWith(REASON)) {
    await hive.addProject(repo.root);
    const card = hive.createCard(hive.board().projects[0]!.id, "Planner", "Make the planner's plans shorter.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => runner.setupTurns.length === 1);
    await runner.setupTurns[0]!.end({ kind: "ok", report: webSetup(hive.card(card.id).port!) });
    await waitFor(() => hive.card(card.id).setup?.status !== "running");
    const worktree = hive.card(card.id).worktreePath!;
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = runner.last;
    const specFile = join(worktree, hive.card(card.id).spec!.path);
    writeFileSync(specFile, spec);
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
    return { id: card.id, worktree, specFile, developer };
  }

  /** The developer reports done; returns Check's reviewer once it runs. */
  async function built_(developer: FakeTurn, report: object = built) {
    const reviewers = turnsOf("reviewer").length;
    await developer.end({ kind: "ok", report });
    await waitFor(() => turnsOf("reviewer").length === reviewers + 1);
    return lastOf("reviewer");
  }

  /** The reviewer's and the tester's parts of a round; returns once the round has landed. */
  async function round(id: string, reviewer: FakeTurn, reviewerReport: object = review, testerReport: object = tested) {
    const testers = turnsOf("tester").length;
    reviewer.handlers.onSessionCreated();
    await reviewer.end({ kind: "ok", report: reviewerReport });
    await waitFor(() => turnsOf("tester").length === testers + 1);
    const tester = lastOf("tester");
    tester.handlers.onSessionCreated();
    await tester.end({ kind: "ok", report: testerReport });
    await waitFor(() => hive.card(id).check?.round !== undefined && !db.getCard(id)!.checkRun);
  }

  /** A card that went from a passing round straight to Ship. */
  async function skipped(reviewerReport: object = { ...review, smallBugs: [docBug] }) {
    const s = await inBuild();
    await round(s.id, await built_(s.developer), reviewerReport);
    await waitFor(() => hive.card(s.id).lane === "ship");
    return s;
  }

  /** A card whose round 2 still found a bug, in Check with Back to Build and Move on. */
  async function pastTheRoundLimit(spec = specWith(REASON)) {
    const s = await inBuild(spec);
    await round(s.id, await built_(s.developer), { ...review, bugs: [clampBug] });
    await waitFor(() => turnsOf("developer").length === 2);
    await round(s.id, await built_(lastOf("developer")), { ...review, bugs: [clampBug] });
    await settled(s.id);
    return s;
  }

  describe("a passing round", () => {
    it("lands in Ship, not Try it, with no app, no seeder, and Ship's three notes in order", async () => {
      const { id } = await inBuild();
      await round(id, await built_(lastOf("developer")), { ...review, smallBugs: [docBug] });
      await waitFor(() => hive.card(id).lane === "ship");
      // The tester's run started the app once; nothing has started it since.
      expect(appStarts(id)).toBe(1);
      expect(hive.card(id).apps).toEqual([]);
      expect(turnsOf("seeder")).toHaveLength(0);
      expect(db.sessionsFor(id).filter((s) => s.role === "seeder" || s.label === "Test data")).toEqual([]);
      expect(hive.card(id).seed).toBeNull();
      // No seeder before Check's tester either (docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md).
      expect(notes(id, ["check"])).toContain("No test data before the tester: the card goes on to Ship, not Try it.");
      expect(hive.board().cards.find((c) => c.id === id)!.skippedTryIt).toEqual({ reason: REASON, movedOn: null });
      expect(hive.card(id).skippedTryIt).toEqual({ reason: REASON, movedOn: null });
      expect(notes(id, ["check"]).at(-1)).toBe(
        "Round 1: no bugs. The tester passed 1 bullet and couldn't verify 1. On to Ship: the spec says there's nothing to try.");
      expect(notes(id, ["ship"])).toEqual([SKIP_NOTE, SHIP_SMALL, SHIP_TESTER]);
      expect(db.visitsFor(id).some((v) => v.lane === "tryit")).toBe(false);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(entry(id)).toMatchObject({ kind: "land", text: `Ready to land on main. Try it was skipped: ${REASON}` });
    });

    it("leaves a spec without the line going through Check's seeder and Try it, as today", async () => {
      const { id } = await inBuild(specWith(null));
      const reviewer = await built_(lastOf("developer"));
      reviewer.handlers.onSessionCreated();
      await reviewer.end({ kind: "ok", report: review });
      // docs/specs/2026-12-04-seed-the-test-data-before-check-s-tester.md: the seeder runs before the tester.
      await waitFor(() => turnsOf("seeder").length === 1);
      const seeder = lastOf("seeder");
      expect(db.getSession(seeder.request.sessionId)).toMatchObject({ lane: "check", label: "Test data" });
      seeder.handlers.onSessionCreated();
      await seeder.end({ kind: "ok", report: seeded });
      await waitFor(() => turnsOf("tester").length === 1);
      lastOf("tester").handlers.onSessionCreated();
      await lastOf("tester").end({ kind: "ok", report: tested });
      await waitFor(() => hive.card(id).lane === "tryit");
      expect(hive.card(id).skippedTryIt).toBeNull();
      expect(notes(id, ["check"]).at(-1)).toBe("Round 1: no bugs. The tester passed 1 bullet and couldn't verify 1.");
      expect(notes(id, ["check"])).not.toContain("No test data before the tester: the card goes on to Ship, not Try it.");
      await waitFor(() => hive.card(id).apps.some((a) => a.state === "running"));
      expect(turnsOf("seeder")).toHaveLength(1);
    });

    it("says the round limit's Move on goes to Try it for a card whose spec has no line", async () => {
      const { id } = await pastTheRoundLimit(specWith(null));
      expect(lastLine(id, "check")).toMatchObject({
        kind: "error", message: ROUND_LIMIT("1 bug").replace("to Ship as built", "to Try it as built"),
      });
    });
  });

  describe("the spec keeper's ways out", () => {
    it("a judged batch with nothing to ask takes a skipping card to Ship", async () => {
      const { id } = await inBuild();
      const writers = turnsOf("spec-writer").length;
      await round(id, await built_(lastOf("developer")), { ...review, issues: [storage] });
      await waitFor(() => turnsOf("spec-writer").length === writers + 1);
      const keeper = lastOf("spec-writer");
      await keeper.end({ kind: "ok", report: keeperReport(keeper.request.message, () => ({ verdict: "spec-wrong" })) });
      await waitFor(() => hive.card(id).lane === "ship");
      expect(notes(id, ["check"]).at(-1))
        .toBe("The spec keeper judged the issues: 1 spec fix. On to Ship: the spec says there's nothing to try.");
      expect(notes(id, ["ship"])).toEqual([SKIP_NOTE, SHIP_TESTER]);
      expect(hive.card(id).skippedTryIt).toEqual({ reason: REASON, movedOn: null });
    });

    it("Keep it as built answers take a skipping card to Ship, and the ask note says so first", async () => {
      const { id } = await inBuild();
      const writers = turnsOf("spec-writer").length;
      await round(id, await built_(lastOf("developer")), { ...review, issues: [storage] });
      await waitFor(() => turnsOf("spec-writer").length === writers + 1);
      const keeper = lastOf("spec-writer");
      await keeper.end({
        kind: "ok",
        report: keeperReport(keeper.request.message, () => ({ verdict: "spec-wrong", level: "changes-signoff", recommendation: "Keep it." })),
      });
      await waitFor(() => question(id) !== null);
      expect(notes(id, ["check"]).at(-1)).toBe("The spec keeper judged the issues: 1 for you. The card waits here for your " +
        "answer, then goes back to Build if you ask for a code change, otherwise on to Ship.");
      const q = question(id)!;
      hive.answer(q.id, { answers: { [q.questions[0]!.question]: "Keep it as built" } });
      await lastOf("spec-writer").end();
      await waitFor(() => hive.card(id).lane === "ship");
      expect(notes(id, ["check"]).at(-1)).toBe("Your answers are in. On to Ship: the spec says there's nothing to try.");
      expect(notes(id, ["ship"])).toEqual([SKIP_NOTE, SHIP_TESTER]);
    });
  });

  describe("Move on", () => {
    it("past round 2's bugs takes a skipping card to Ship, and Ship and Home say Check didn't pass", async () => {
      const { id } = await pastTheRoundLimit();
      const line = ROUND_LIMIT("1 bug");
      expect(lastLine(id, "check")).toMatchObject({ kind: "error", message: line, actions: ["back-to-build", "move-on"] });
      await hive.moveOn(id);
      expect(hive.card(id).lane).toBe("ship");
      expect(notes(id, ["check"]).at(-1)).toBe("You moved the card on to Ship as built.");
      expect(hive.card(id).skippedTryIt).toEqual({ reason: REASON, movedOn: line });
      expect(db.getCard(id)!.movedOn).toBeNull();
      expect(notes(id, ["ship"])[0]).toBe(`Try it is skipped: ${REASON} Check didn't pass: you moved the card on past ` +
        `“${line}”. Land on main when you're ready, or press Back to Try it to try it after all.`);
      expect(turnsOf("seeder")).toHaveLength(0);
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(entry(id)).toMatchObject({
        kind: "land", text: `Check didn't pass, and you moved it on. Try it was skipped: ${REASON}`,
      });
    });

    it("past a tester that didn't finish takes a skipping card to Ship", async () => {
      const { id } = await inBuild();
      const reviewer = await built_(lastOf("developer"));
      reviewer.handlers.onSessionCreated();
      await reviewer.end({ kind: "ok", report: review });
      await waitFor(() => turnsOf("tester").length === 1);
      await lastOf("tester").end({ kind: "ok", report: { ...tested, status: "blocked", blockedReason: "No browser." } });
      await settled(id);
      const line = "The tester couldn't check the bullets: No browser.";
      expect(lastLine(id, "check")).toMatchObject({ kind: "error", message: line });
      await hive.moveOn(id);
      expect(hive.card(id)).toMatchObject({ lane: "ship", skippedTryIt: { reason: REASON, movedOn: line } });
      expect(hive.card(id).check?.tester).toMatchObject({ outcome: "didnt-finish" });
    });

    it("past a failed keeper turn takes a skipping card to Ship, its issues not judged", async () => {
      const { id } = await inBuild();
      const writers = turnsOf("spec-writer").length;
      await round(id, await built_(lastOf("developer")), { ...review, issues: [storage] });
      await waitFor(() => turnsOf("spec-writer").length === writers + 1);
      await lastOf("spec-writer").end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", judgments: [] } });
      await settled(id);
      const line = "The spec keeper didn't judge every issue.";
      expect(lastLine(id, "check")).toMatchObject({ kind: "error", message: line, actions: ["retry", "move-on"] });
      await hive.moveOn(id);
      expect(notes(id, ["check"]).at(-1)).toBe("You moved the card on to Ship past the spec keeper. Its issues aren't judged.");
      expect(hive.card(id)).toMatchObject({ lane: "ship", skippedTryIt: { reason: REASON, movedOn: line } });
    });

    it("after a severe verdict says the card goes on to Ship after your answers", async () => {
      const { id } = await inBuild();
      const writers = turnsOf("spec-writer").length;
      await round(id, await built_(lastOf("developer")), { ...review, issues: [storage] });
      await waitFor(() => turnsOf("spec-writer").length === writers + 1);
      const keeper = lastOf("spec-writer");
      await keeper.end({
        kind: "ok", report: keeperReport(keeper.request.message, () => ({ verdict: "code-wrong", level: "severe", recommendation: "Rethink." })),
      });
      await settled(id);
      await hive.moveOn(id);
      expect(notes(id, ["check"]).at(-1)).toBe("You moved the card on as built. The spec keeper's questions wait here for " +
        "your answers, then the card goes back to Build if you ask for a code change, otherwise on to Ship.");
      expect(db.getCard(id)!.movedOn).toMatch(/^The spec keeper found a severe issue in Design, Storage/);
    });

    it("past the round limit with open issues goes through the as-built keeper and your answers to Ship", async () => {
      const s = await inBuild();
      await round(s.id, await built_(s.developer), { ...review, bugs: [clampBug] });
      await waitFor(() => turnsOf("developer").length === 2);
      await round(s.id, await built_(lastOf("developer")), { ...review, bugs: [clampBug], issues: [storage] });
      await settled(s.id);
      const line = ROUND_LIMIT("1 bug");
      const writers = turnsOf("spec-writer").length;
      await hive.moveOn(s.id);
      expect(notes(s.id, ["check"])).toContain("You moved the card on to Ship as built.");
      await waitFor(() => turnsOf("spec-writer").length === writers + 1);
      const keeper = lastOf("spec-writer");
      expect(keeper.request.message).toContain("The person moved the card on to Ship as built. Judge these spec issues:");
      await keeper.end({ kind: "ok", report: keeperReport(keeper.request.message, () => ({ verdict: "code-wrong" })) });
      await waitFor(() => question(s.id) !== null);
      expect(notes(s.id, ["check"]).at(-1)).toMatch(/otherwise on to Ship\.$/);
      const q = question(s.id)!;
      hive.answer(q.id, { answers: { [q.questions[0]!.question]: "Keep it as built" } });
      await lastOf("spec-writer").end();
      await waitFor(() => hive.card(s.id).lane === "ship");
      expect(hive.card(s.id).skippedTryIt).toEqual({ reason: REASON, movedOn: line });
    });
  });

  describe("after the skip", () => {
    const shipToBuild = (id: string) =>
      (hive as unknown as { shipToBuild(id: string, text: string): void }).shipToBuild(id, "A conflict with main.");

    it("a skipped card Ship sends back to Build returns to Ship, keeping its reason when the line is gone", async () => {
      const { id, specFile } = await skipped();
      shipToBuild(id);
      await waitFor(() => turnsOf("developer").length === 2);
      expect(hive.card(id)).toMatchObject({ lane: "build", skippedTryIt: { reason: REASON, movedOn: null } });
      writeFileSync(specFile, specWith(null));
      await round(id, await built_(lastOf("developer")));
      await waitFor(() => hive.card(id).lane === "ship");
      expect(notes(id, ["check"]).at(-1)).toMatch(/ Back to Ship\.$/);
      expect(hive.card(id).skippedTryIt).toEqual({ reason: REASON, movedOn: null });
      // Ship's notes were written once, at the skip.
      expect(notes(id, ["ship"]).filter((n) => n.startsWith("Try it is skipped"))).toHaveLength(1);

      // A spec that gives a new reason replaces it.
      shipToBuild(id);
      await waitFor(() => turnsOf("developer").length === 3);
      writeFileSync(specFile, specWith("Only docs change."));
      await round(id, await built_(lastOf("developer")));
      await waitFor(() => hive.card(id).lane === "ship");
      expect(hive.card(id).skippedTryIt).toEqual({ reason: "Only docs change.", movedOn: null });
    });

    it("Park clears skippedTryIt and movedOn", async () => {
      const { id } = await skipped();
      shipToBuild(id);
      await waitFor(() => turnsOf("developer").length === 2);
      db.updateCard(id, { movedOn: "A line." });
      await hive.park(id);
      expect(db.getCard(id)).toMatchObject({ lane: "ideas", skippedTryIt: null, movedOn: null });
    });

    it("Back to Try it opens Try it as a first visit: Try it's notes, the seeder, then the app; once tried, always tried", async () => {
      const { id } = await skipped();
      const starts = appStarts(id);
      await hive.backToTryIt(id);
      expect(hive.card(id)).toMatchObject({ lane: "tryit", skippedTryIt: null });
      await waitFor(() => turnsOf("seeder").length === 1);
      const seeder = lastOf("seeder");
      seeder.handlers.onSessionCreated();
      expect(hive.card(id).seed).toMatchObject({ state: "running" });
      expect(db.getSession(seeder.request.sessionId)).toMatchObject({ lane: "tryit", role: "seeder", label: "Test data" });
      expect(appStarts(id)).toBe(starts);
      expect(notes(id, ["tryit"])).toEqual(expect.arrayContaining([
        "Check left 1 small bug as it is: it's listed under Check. Send back can ask for any of them.",
        "The tester passed 1 of the 2 How-to-verify bullets. 1 is yours to try, in the test guide.",
      ]));
      await seeder.end({ kind: "ok", report: seeded });
      await waitFor(() => appStarts(id) === starts + 1);

      // Send back a bug: the fix comes back to Try it, not Ship, though the spec still has the line.
      await hive.feedback(id, { text: "The plan still has 9 steps." });
      const reader = lastOf("spec-writer");
      await reader.end({
        kind: "ok", report: { status: "done", blockedReason: null, reason: "A bug.", points: [crash] },
      });
      await waitFor(() => hive.card(id).lane === "build");
      await waitFor(() => turnsOf("developer").length === 2);
      await round(id, await built_(lastOf("developer")));
      await waitFor(() => hive.card(id).lane === "tryit");
      expect(hive.card(id).skippedTryIt).toBeNull();
      // A later visit: the app starts on the data as it was left, and the seeder doesn't run again.
      await waitFor(() => hive.card(id).apps.some((a) => a.state === "running"));
      expect(turnsOf("seeder")).toHaveLength(1);
    });
  });
});
