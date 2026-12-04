// Sign off & pause, Resume and Back to Spec from a pause (docs/specs/2026-12-03-pause-before-build.md), driven through a
// fake runner on a throwaway repo, on a database file so a restart can open it again. Covers the four Card Moves rows
// (Sign off & pause, Resume, Back to Spec on a paused card, Park on a paused card) and the How-to-verify bullets but the
// notification, which notifications.test.ts covers.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatItem, SendBackPoint } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";
import { LimitHold, type Schedule } from "./usage/limitHold";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const plan = {
  status: "done", blockedReason: null, missing: null, waitsFor: null,
  steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
  chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }],
  tests: ["clamps to 8–48"],
};
const built = { status: "done", blockedReason: null, summary: "Built.", departures: [], issues: [], decisions: [] };
const passing = { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] };
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };
const limit: SendBackPoint = { what: "The limit should be 32", kind: "spec", why: "The spec says 24." };
const reading = (points: SendBackPoint[]) => ({ status: "done", blockedReason: null, reason: "It changes the spec.", points });
const amended = { status: "done", blockedReason: null, summary: "The limit is now 32.", review: false, reason: "A small change." };

const PAUSED_NOTE = "Signed off and paused. The planner starts when you press Resume.";
const RESUMED_NOTE = "Resumed. The planner starts.";
const BACK_NOTE = "Back to Spec from the pause. Tell the spec writer what to change. The spec needs a new review and sign-off.";
const HOME_LINE = "Paused before the planner. Resume when you want it planned and built.";

/** A timer that never fires: the tests lift the limit hold with Retry all. */
function never(): Schedule {
  return () => () => {};
}

describe("Sign off & pause", { timeout: 30_000 }, () => {
  let dir: string;
  let dbPath: string;
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let hold: LimitHold;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let projectId: string;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = () => {
    hold = new LimitHold({ db, timer: never() });
    return new Hive({
      db, hub: new EventHub(), git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-03", ports: fakePorts(), apps: fakeApps(), limit: hold, timer: never(),
    });
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "hive-pause-"));
    dbPath = join(dir, "hive.db");
    db = new HiveDb(dbPath);
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    hive = newHive();
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    hive.close();
    db.close();
    repo.cleanup();
    format.cleanup();
    rmSync(dir, { recursive: true, force: true });
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const lastLine = (id: string): ChatItem => hive.card(id).chat.at(-1)!;
  const notes = (id: string) => hive.card(id).chat.flatMap((c) => (c.kind === "message" && c.from === "hive" ? [c.text] : []));
  const entry = (id: string) => hive.forYou().items.find((i) => i.card.id === id);
  const amendmentOf = (id: string) => db.amendmentsFor(id).at(-1)!;
  async function refusal(call: () => unknown): Promise<[number, string] | null> {
    try {
      await call();
    } catch (error) {
      return [(error as { status: number }).status, (error as Error).message];
    }
    return null;
  }

  /** A card in Spec with its spec written, its writer's first turn ended; the review hasn't run. */
  async function inSpec(title = "Font") {
    const card = hive.createCard(projectId, title, "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status !== "running");
    const po = runner.last;
    po.handlers.onSessionCreated();
    await po.request.hiveTools!.writeBrief!(brief);
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = lastOf("spec-writer");
    const detail = hive.card(card.id);
    const specFile = join(detail.worktreePath!, detail.spec!.path);
    writeFileSync(specFile, "# Printer font size\n\nThe limit is 24.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    return { id: card.id, writer, specFile, branch: detail.branch!, specPath: detail.spec!.path };
  }

  /** A card in Spec whose review is fresh. */
  async function reviewed(title = "Font") {
    const s = await inSpec(title);
    hive.review(s.id);
    await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
    expect(hive.card(s.id).spec?.review).toBe("fresh");
    return s;
  }

  /** A card signed off with Sign off & pause. */
  async function paused(title = "Font") {
    const s = await reviewed(title);
    await hive.signoffFromPage(s.id, { pause: true });
    return s;
  }

  /**
   * A card on Amendment 1 that you took over, with a skipped review, so Sign off is yours: through Build, Check and Try
   * it, sent back with a spec point, then you wrote in the Spec chat during the amendment's turn.
   */
  async function amendmentTakenOver() {
    const s = await reviewed();
    await hive.signoff(s.id);
    const planner = lastOf("planner");
    planner.handlers.onSessionCreated();
    await planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    await developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === 1);
    await lastOf("reviewer").end({ kind: "ok", report: passing });
    await waitFor(() => hive.card(s.id).lane === "tryit");
    await hive.feedback(s.id, { text: "The limit should be 32, not 24." });
    await lastOf("spec-writer").end({ kind: "ok", report: reading([limit]) });
    await waitFor(() => hive.card(s.id).lane === "spec" && hive.card(s.id).turnRunning);
    writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 32.\n\n## Amendments\n\n- 2026-12-03: The limit is 32.\n");
    const amender = lastOf("spec-writer");
    hive.sendMessage(s.id, "Also say 48 is the most any printer allows.");
    await amender.end({ kind: "ok", report: amended });
    await waitFor(() => hive.card(s.id).state === "needs-you");
    expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "skipped" } });
    expect(amendmentOf(s.id)).toMatchObject({ takenOver: true, signedOff: null });
    return { ...s, planner };
  }

  describe("Card Moves: Sign off & pause (How to verify, 1)", () => {
    it("signs off as Sign off does and leaves the card in Plan, paused, needs you, with no planner", async () => {
      const s = await reviewed();
      const turns = runner.turns.length;
      const summary = await hive.signoffFromPage(s.id, { pause: true });
      expect(summary).toMatchObject({ lane: "plan", state: "needs-you", paused: true });
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "needs-you", paused: true });
      expect(turnsOf("planner")).toHaveLength(0);
      expect(runner.turns.length).toBe(turns);
      expect(db.getSessionFor(s.id, "plan", "planner")).toBeUndefined();
      expect(hive.card(s.id).turnRunning).toBe(false);
      expect(lastLine(s.id)).toMatchObject({ kind: "message", from: "hive", text: PAUSED_NOTE });
      // The spec is committed and its copy kept, as at any sign-off.
      expect(repo.git("log", "--format=%s", s.branch)).toContain("Spec: Printer font size");
      expect(db.eventsOf(s.id, ["spec"]).map((e) => e.data.path)).toEqual([s.specPath]);
    });

    it("is refused exactly when Sign off is: before a review, and on a spec changed since it", async () => {
      const s = await inSpec();
      expect(await refusal(() => hive.signoffFromPage(s.id, { pause: true }))).toEqual([409, "Run the review first."]);
      hive.review(s.id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 28.\n");
      expect(await refusal(() => hive.signoffFromPage(s.id, { pause: true }))).toEqual([
        409, "The spec changed since the review. Review it again first.",
      ]);
      expect(await refusal(() => hive.signoff(s.id))).toEqual([409, "The spec changed since the review. Review it again first."]);
      expect(db.getCard(s.id)).toMatchObject({ lane: "spec", paused: false });
    });

    it("answers a pause that isn't true or false with a 400", async () => {
      const s = await reviewed();
      expect(await refusal(() => hive.signoffFromPage(s.id, { pause: "yes" } as never))).toEqual([400, "pause must be true or false."]);
      expect(db.getCard(s.id)!.lane).toBe("spec");
    });

    it("lists the card on Home as paused, with Resume first and Back to Spec, counted among the entries", async () => {
      const s = await paused();
      const item = entry(s.id)!;
      expect(item).toMatchObject({ kind: "paused", text: HOME_LINE, pending: null });
      expect(item.actions.map((a) => [a.id, a.label, a.primary, a.enabled])).toEqual([
        ["resume", "Resume", true, true], ["back-to-spec", "Back to Spec", false, true],
      ]);
      expect(hive.forYou().items.map((i) => i.card.id)).toContain(s.id);
      expect(hive.card(s.id).paused).toBe(true);
    });

    it("refuses Retry: a paused card has no failed turn", async () => {
      const s = await paused();
      expect(await refusal(() => hive.retry(s.id))).toEqual([409, "There is no failed turn to retry."]);
      expect(turnsOf("planner")).toHaveLength(0);
    });
  });

  describe("a restart (How to verify, 2)", () => {
    it("keeps the card paused in Plan, with the same Home entry and no planner", async () => {
      const s = await paused();
      const before = entry(s.id)!;
      const turns = runner.turns.length;
      hive.close();
      db.close();
      db = new HiveDb(dbPath);
      hive = newHive();
      hive.recoverAfterRestart();
      await new Promise((r) => setTimeout(r, 50));
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "needs-you", paused: true });
      expect(runner.turns.length).toBe(turns);
      const after = entry(s.id)!;
      expect(after).toMatchObject({ kind: "paused", text: HOME_LINE, since: before.since });
      expect(after.actions.map((a) => a.id)).toEqual(["resume", "back-to-spec"]);
      expect(lastLine(s.id)).toMatchObject({ text: PAUSED_NOTE });
    });
  });

  describe("Card Moves: Resume (How to verify, 3)", () => {
    it("starts the planner with the first sign-off's message, and a done plan moves the card to Build", async () => {
      const s = await paused();
      const summary = await hive.resume(s.id);
      expect(summary).toMatchObject({ lane: "plan", state: "working", paused: false });
      expect(notes(s.id)).toContain(RESUMED_NOTE);
      expect(notes(s.id).indexOf(RESUMED_NOTE)).toBeGreaterThan(notes(s.id).indexOf(PAUSED_NOTE));
      const planner = lastOf("planner");
      expect(turnsOf("planner")).toHaveLength(1);
      expect(planner.request.message).toBe(
        `The spec for this card is signed off: ${s.specPath}. Read it and the code, and write the build plan as your report.` +
          "\n\nNo other card of this project is under way.",
      );
      expect(entry(s.id)).toBeUndefined();
      planner.handlers.onSessionCreated();
      await planner.end({ kind: "ok", report: plan });
      await waitFor(() => hive.card(s.id).lane === "build");
      expect(db.getCard(s.id)!.paused).toBe(false);
    });

    it("is refused with 409 on a card that isn't paused, or isn't in Plan", async () => {
      const words = [409, "Only a paused card in Plan can resume."];
      const s = await reviewed();
      expect(await refusal(() => hive.resume(s.id))).toEqual(words);
      await hive.signoff(s.id);
      await lastOf("planner").end({ kind: "ok", report: { ...plan, status: "blocked", blockedReason: "It contradicts itself." } });
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: false });
      expect(await refusal(() => hive.resume(s.id))).toEqual(words);
      expect(turnsOf("planner")).toHaveLength(1);
    });

    it("leaves the planner waiting while the limit hold stands, off Home, and carries on when it lifts", async () => {
      const s = await paused();
      hold.hit({ type: "five_hour", resetsAt: new Date(Date.now() + 72 * 60_000).toISOString(), cardId: null });
      await hive.resume(s.id);
      expect(turnsOf("planner")).toHaveLength(0);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "working", paused: false, waiting: { kind: "limit", started: false } });
      expect(entry(s.id)).toBeUndefined();
      expect(notes(s.id).at(-1)).toContain("The 5-hour limit holds, so the planner doesn't start yet.");
      hive.retryAll();
      expect(turnsOf("planner")).toHaveLength(1);
      expect(lastOf("planner").request.message).toContain(`The spec for this card is signed off: ${s.specPath}.`);
    });

    it("sends the planner the amendment's diff inside an amendment you took over", async () => {
      const s = await amendmentTakenOver();
      const planners = turnsOf("planner").length;
      await hive.signoffFromPage(s.id, { pause: true });
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: true });
      expect(amendmentOf(s.id)).toMatchObject({ step: "plan", signedOff: "you" });
      expect(turnsOf("planner")).toHaveLength(planners);
      await hive.resume(s.id);
      expect(turnsOf("planner")).toHaveLength(planners + 1);
      const message = lastOf("planner").request.message;
      expect(message).toContain("This is Amendment 1 to the spec at");
      expect(message).toContain("Plan only what's left");
      expect(message).toContain("+The limit is 32.");
      expect(lastOf("planner").request.sessionId).toBe(s.planner.request.sessionId);
    });
  });

  describe("Card Moves: Back to Spec on a paused card (How to verify, 4)", () => {
    it("goes back to Spec, needs you, with no turn started and Sign off waiting for a new review", async () => {
      const s = await paused();
      const turns = runner.turns.length;
      const summary = await hive.backToSpec(s.id);
      expect(summary).toMatchObject({ lane: "spec", state: "needs-you", paused: false });
      expect(db.getCard(s.id)).toMatchObject({ lane: "spec", paused: false, reviewedSpecHash: null });
      expect(runner.turns.length).toBe(turns);
      expect(lastLine(s.id)).toMatchObject({ kind: "message", from: "hive", text: BACK_NOTE });
      expect(hive.card(s.id).spec?.review).toBe("none");
      expect(await refusal(() => hive.signoff(s.id))).toEqual([409, "Run the review first."]);
      expect(entry(s.id)).toMatchObject({ kind: "your-turn", text: "Reply to the spec writer, or press Review when the spec is ready." });

      // Your message resumes the spec writer's own session.
      hive.sendMessage(s.id, "Make the limit 32.");
      const writer = lastOf("spec-writer");
      expect(writer.request.sessionId).toBe(s.writer.request.sessionId);
      expect(writer.request.resume).toBe(true);
      expect(writer.request.message).toBe("Make the limit 32.");
    });

    it("keeps an amendment you took over open at step spec, its sign-off undone, and says so first", async () => {
      const s = await amendmentTakenOver();
      await hive.signoffFromPage(s.id, { pause: true });
      const turns = runner.turns.length;
      await hive.backToSpec(s.id);
      expect(runner.turns.length).toBe(turns);
      expect(db.getCard(s.id)).toMatchObject({ lane: "spec", paused: false, amendment: amendmentOf(s.id).id });
      expect(amendmentOf(s.id)).toMatchObject({
        n: 1, step: "spec", skippedHash: null, signedOff: null, reviewed: false, takenOver: true, summary: "The limit is now 32.",
      });
      expect(lastLine(s.id)).toMatchObject({ text: `Back to Spec, still Amendment 1. ${BACK_NOTE}` });
      expect(await refusal(() => hive.signoff(s.id))).toEqual([409, "Run the review first."]);
    });
  });

  describe("Card Moves: Park on a paused card", () => {
    it("parks it to Ideas, and the lane change clears the pause", async () => {
      const s = await paused();
      await hive.park(s.id);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", paused: false });
    });
  });

  describe("plain Sign off (How to verify, 5)", () => {
    it("starts the planner at once and never pauses", async () => {
      const s = await reviewed();
      await hive.signoffFromPage(s.id, {});
      expect(turnsOf("planner")).toHaveLength(1);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "working", paused: false });
      expect(notes(s.id)).not.toContain(PAUSED_NOTE);
    });

    it("never pauses a Review & sign off", async () => {
      const s = await inSpec();
      hive.review(s.id, undefined, { signoff: true });
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await waitFor(() => turnsOf("planner").length === 1);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: false });
    });
  });
});
