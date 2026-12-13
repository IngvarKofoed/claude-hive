// Pause before the planner (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md), and the pause it leaves:
// Resume and Back to Spec from a pause (docs/specs/2026-12-03-pause-before-build.md). Driven through a fake runner on a
// throwaway repo, on a database file so a restart can open it again. Covers the Card Moves rows (a sign-off while the
// switch is on, Resume, Back to Spec on a paused card, Park on a paused card), the switch's route and lifetime, the
// race with a flip during sign-off, and the How-to-verify bullets the backend decides; notifications.test.ts covers
// the paused card's silence.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatItem, HiveEvent, PendingItem, SendBackPoint } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, makeRepo, makeSpecFormat, settle, waitFor, type FakeTurn, type TempRepo } from "./testing";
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
const decision = { kind: "decision", category: "UX", where: "Outcome", stakes: "Unclear.", options: ["A", "B"] };
const limit: SendBackPoint = { what: "The limit should be 32", kind: "spec", why: "The spec says 24." };
const reading = (points: SendBackPoint[]) => ({ status: "done", blockedReason: null, reason: "It changes the spec.", points });
const amended = (review = false) => ({
  status: "done", blockedReason: null, summary: "The limit is now 32.", review,
  reason: review ? "It changes the Outcome." : "A small change.",
});

const PAUSED_NOTE = "Signed off and paused: Pause before the planner was on. The planner starts when you press Resume.";
const RESUMED_NOTE = "Resumed. The planner starts.";
const BACK_NOTE = "Back to Spec from the pause. Tell the spec writer what to change. The spec needs a new review and sign-off.";
const HOME_LINE = "Paused before the planner. Resume when you want it planned and built.";
const OUTSIDE_SPEC = [409, "Pause before the planner is set in Spec."];
const RELOAD = [400, "Reload the page: pausing is now the Pause before the planner switch."];

/** A timer that never fires: the tests lift the limit hold with Retry all. */
function never(): Schedule {
  return () => () => {};
}

describe("Pause before the planner", { timeout: 30_000 }, () => {
  let dir: string;
  let dbPath: string;
  let db: HiveDb;
  let hub: EventHub;
  let events: HiveEvent[];
  let runner: FakeRunner;
  let hive: Hive;
  let hold: LimitHold;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let projectId: string;
  /** Runs inside the spec's commit at sign-off, before git commits: a flip while the spec commits. */
  let onSpecCommit: (() => void) | null;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const gitService = {
    ...git,
    commitFile: async (worktree: string, path: string, message: string) => {
      onSpecCommit?.();
      return git.commitFile(worktree, path, message);
    },
  };
  const newHive = () => {
    hold = new LimitHold({ db, timer: never() });
    hub = new EventHub();
    hub.subscribe((e) => events.push(e));
    return new Hive({
      db, hub, git: gitService, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-06", ports: fakePorts(), apps: fakeApps(), limit: hold, timer: never(),
    });
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "hive-pause-"));
    dbPath = join(dir, "hive.db");
    db = new HiveDb(dbPath);
    events = [];
    onSpecCommit = null;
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
  const specNotes = (id: string) => {
    const card = hive.card(id);
    return (card.lane === "spec" ? card.chat : card.pastChats.spec ?? [])
      .flatMap((c) => (c.kind === "message" && c.from === "hive" ? [c.text] : []));
  };
  const entry = (id: string) => hive.forYou().items.find((i) => i.card.id === id);
  const amendmentOf = (id: string) => db.amendmentsFor(id).at(-1)!;
  const cardUpdates = (id: string) => events.filter((e) => e.type === "card.updated" && e.card.id === id);
  const on = (id: string) => hive.setPauseBeforePlanner(id, true);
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

  /** A card paused by the switch: turned on, then plain Sign off. */
  async function paused(title = "Font") {
    const s = await reviewed(title);
    on(s.id);
    await hive.signoffFromPage(s.id, {});
    return s;
  }

  /**
   * A card on Amendment 1 whose spec writer is making the amendment, not taken over: through Build, Check and Try it,
   * sent back with a spec point. The amendment signs off on its own once its turn ends.
   */
  async function amending() {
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
    writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 32.\n\n## Amendments\n\n- 2026-12-06: The limit is 32.\n");
    expect(hive.card(s.id).pauseBeforePlanner).toBe(false);
    return { ...s, planner, amender: lastOf("spec-writer") };
  }

  /** A card on Amendment 1 that you took over, with a skipped review, so Sign off is yours. */
  async function amendmentTakenOver() {
    const s = await amending();
    hive.sendMessage(s.id, "Also say 48 is the most any printer allows.");
    await s.amender.end({ kind: "ok", report: amended() });
    await waitFor(() => hive.card(s.id).state === "needs-you");
    expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "skipped" } });
    expect(amendmentOf(s.id)).toMatchObject({ takenOver: true, signedOff: null });
    return s;
  }

  /** A card paused by an amendment's own sign-off: the switch turned on during the amendment's turn. */
  async function amendmentPaused(review = false) {
    const s = await amending();
    on(s.id);
    await s.amender.end({ kind: "ok", report: amended(review) });
    if (review) {
      await waitFor(() => turnsOf("spec-reviewer").length === 2);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
    }
    await waitFor(() => hive.card(s.id).lane === "plan");
    return s;
  }

  describe("the switch", () => {
    it("is off on a card entering Spec, and isn't refused before a review or while one runs", async () => {
      const s = await inSpec();
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", pauseBeforePlanner: false, spec: { review: "none" } });
      expect(hive.setPauseBeforePlanner(s.id, true)).toMatchObject({ lane: "spec", pauseBeforePlanner: true });
      expect(db.getCard(s.id)!.pauseBeforePlanner).toBe(true);
      hive.review(s.id);
      expect(hive.card(s.id).spec?.review).toBe("running");
      expect(hive.setPauseBeforePlanner(s.id, false)).toMatchObject({ pauseBeforePlanner: false });
      expect(hive.setPauseBeforePlanner(s.id, true)).toMatchObject({ pauseBeforePlanner: true });
    });

    it("answers anything but true or false with a 400, and a card outside Spec with a 409", async () => {
      const s = await inSpec();
      for (const value of ["yes", 1, null, undefined, {}]) {
        expect(await refusal(() => hive.setPauseBeforePlanner(s.id, value))).toEqual([400, "on must be true or false."]);
      }
      expect(db.getCard(s.id)!.pauseBeforePlanner).toBe(false);
      const idea = hive.createCard(projectId, "Idea", "Not started.");
      expect(await refusal(() => hive.setPauseBeforePlanner(idea.id, true))).toEqual(OUTSIDE_SPEC);
      const p = await paused("Paused");
      expect(await refusal(() => hive.setPauseBeforePlanner(p.id, true))).toEqual(OUTSIDE_SPEC);
    });

    it("is accepted while the spec writer's turn runs and while a turn waits for Claude's API, and sends card.updated", async () => {
      const s = await inSpec();
      hive.sendMessage(s.id, "Say the limit is 24 for every printer.");
      expect(hive.card(s.id).turnRunning).toBe(true);
      const before = cardUpdates(s.id).length;
      on(s.id);
      expect(cardUpdates(s.id).length).toBe(before + 1);
      expect(cardUpdates(s.id).at(-1)).toMatchObject({ card: { id: s.id, pauseBeforePlanner: true } });
      await lastOf("spec-writer").end();

      hold.hit({ type: "five_hour", resetsAt: new Date(Date.now() + 72 * 60_000).toISOString(), cardId: null });
      hive.review(s.id);
      expect(hive.card(s.id).waiting).not.toBeNull();
      hive.setPauseBeforePlanner(s.id, false);
      expect(cardUpdates(s.id).at(-1)).toMatchObject({ card: { pauseBeforePlanner: false } });
      expect(db.getCard(s.id)!.pauseBeforePlanner).toBe(false);
    });

    it("lasts until a sign-off pauses: a refused sign-off leaves it on", async () => {
      const s = await inSpec();
      on(s.id);
      expect(await refusal(() => hive.signoff(s.id))).toEqual([409, "Run the review first."]);
      hive.review(s.id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 28.\n");
      expect(await refusal(() => hive.signoffFromPage(s.id, {}))).toEqual([
        409, "The spec changed since the review. Review it again first.",
      ]);
      expect(db.getCard(s.id)).toMatchObject({ lane: "spec", paused: false, pauseBeforePlanner: true });
    });

    it("stays on when Review & sign off's sign-off fails and leaves Press Sign off", async () => {
      const s = await inSpec();
      on(s.id);
      onSpecCommit = () => {
        throw new Error("index.lock exists");
      };
      hive.review(s.id, undefined, { signoff: true });
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await waitFor(() => lastLine(s.id).kind === "error");
      expect(lastLine(s.id)).toMatchObject({ kind: "error", message: expect.stringContaining("Press Sign off.") });
      expect(db.getCard(s.id)).toMatchObject({ lane: "spec", paused: false, pauseBeforePlanner: true });
      onSpecCommit = null;
      await hive.signoff(s.id);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: true, pauseBeforePlanner: false });
    });

    it("is off again once a pause has moved the card, and after Park", async () => {
      const s = await paused();
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: true, pauseBeforePlanner: false });
      const t = await inSpec("Parked");
      on(t.id);
      await hive.park(t.id);
      expect(db.getCard(t.id)).toMatchObject({ lane: "ideas", pauseBeforePlanner: false });
    });
  });

  describe("Card Moves: a sign-off while Pause before the planner is on", () => {
    it("plain Sign off signs off and leaves the card in Plan, paused, needs you, with no planner", async () => {
      const s = await reviewed();
      on(s.id);
      const turns = runner.turns.length;
      const summary = await hive.signoffFromPage(s.id, {});
      expect(summary).toMatchObject({ lane: "plan", state: "needs-you", paused: true, pauseBeforePlanner: false });
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "needs-you", paused: true, pauseBeforePlanner: false });
      expect(turnsOf("planner")).toHaveLength(0);
      expect(runner.turns.length).toBe(turns);
      expect(db.getSessionFor(s.id, "plan", "planner")).toBeUndefined();
      expect(hive.card(s.id).turnRunning).toBe(false);
      expect(lastLine(s.id)).toMatchObject({ kind: "message", from: "hive", text: PAUSED_NOTE });
      // The spec is committed and its copy kept, as at any sign-off.
      expect(repo.git("log", "--format=%s", s.branch)).toContain("Spec: Printer font size");
      expect(db.eventsOf(s.id, ["spec"]).map((e) => e.data.path)).toEqual([s.specPath]);
    });

    it("Review & sign off on a spec with no review yet pauses once the review asks nothing (How to verify, 1)", async () => {
      const s = await inSpec();
      on(s.id);
      hive.review(s.id, undefined, { signoff: true });
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await waitFor(() => hive.card(s.id).lane === "plan");
      await settle();
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "needs-you", paused: true, pauseBeforePlanner: false });
      expect(specNotes(s.id).at(-1)).toBe("Signed off by itself: the review asked you nothing.");
      expect(lastLine(s.id)).toMatchObject({ kind: "message", from: "hive", text: PAUSED_NOTE });
      expect(turnsOf("planner")).toHaveLength(0);
      // The Sessions page lists no planner session after the sign-off.
      expect(db.getSessionFor(s.id, "plan", "planner")).toBeUndefined();
      expect(entry(s.id)).toMatchObject({ kind: "paused", text: HOME_LINE });
      expect(entry(s.id)!.actions.map((a) => a.id)).toEqual(["resume", "back-to-spec"]);
    });

    it("Send & sign off pauses once the review is applied", async () => {
      const s = await inSpec();
      on(s.id);
      await hive.reviewFromPage(s.id, {});
      await lastOf("spec-reviewer").end({ kind: "ok", report: { ...noFindings, findings: [decision] } });
      const writer = lastOf("spec-writer");
      const decided = writer.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "A or B?", header: "UX", multiSelect: false, options: [{ label: "A", description: "" }] }],
      }, new AbortController().signal);
      await settle();
      const item = hive.card(s.id).pending as Extract<PendingItem, { kind: "question" }>;
      expect(item).toMatchObject({ kind: "question", offersSignoff: true });
      hive.answer(item.id, { answers: { "A or B?": "A" }, signoff: true });
      await decided;
      writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 24, and A.\n");
      await writer.end();
      await waitFor(() => hive.card(s.id).lane === "plan");
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "needs-you", paused: true, pauseBeforePlanner: false });
      expect(specNotes(s.id).at(-1)).toBe("Signed off by itself after your answers.");
      expect(lastLine(s.id)).toMatchObject({ text: PAUSED_NOTE });
      expect(turnsOf("planner")).toHaveLength(0);
    });

    it("an amendment's own sign-off pauses, with its review skipped (How to verify, 3)", async () => {
      const s = await amendmentPaused();
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "needs-you", paused: true, pauseBeforePlanner: false });
      expect(amendmentOf(s.id)).toMatchObject({ step: "plan", signedOff: "auto", reviewed: false, takenOver: false });
      expect(specNotes(s.id).at(-1)).toBe("Amendment 1 signed off on its own, review skipped: A small change.");
      expect(lastLine(s.id)).toMatchObject({ text: PAUSED_NOTE });
      // Only the first sign-off's planner ran.
      expect(turnsOf("planner")).toHaveLength(1);
      expect(entry(s.id)).toMatchObject({ kind: "paused" });
    });

    it("an amendment's own sign-off pauses after the review it asked for", async () => {
      const s = await amendmentPaused(true);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: true });
      expect(amendmentOf(s.id)).toMatchObject({ step: "plan", signedOff: "auto", reviewed: true });
      expect(specNotes(s.id).at(-1)).toBe("Amendment 1 signed off on its own, reviewed.");
      expect(turnsOf("planner")).toHaveLength(1);
    });

    it("with the switch off, none pause and the planner starts", async () => {
      const a = await reviewed("Plain");
      await hive.signoffFromPage(a.id, {});
      expect(db.getCard(a.id)).toMatchObject({ lane: "plan", state: "working", paused: false });
      expect(notes(a.id)).not.toContain(PAUSED_NOTE);
      expect(turnsOf("planner")).toHaveLength(1);

      const b = await inSpec("Review and sign off");
      hive.review(b.id, undefined, { signoff: true });
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await waitFor(() => turnsOf("planner").length === 2);
      expect(db.getCard(b.id)).toMatchObject({ lane: "plan", paused: false });
    });

    it("an amendment's own sign-off with the switch off starts the planner", async () => {
      const s = await amending();
      await s.amender.end({ kind: "ok", report: amended() });
      await waitFor(() => turnsOf("planner").length === 2);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: false });
    });
  });

  describe("a flip during sign-off", () => {
    it("counts while the spec commits, since the switch is read at the move", async () => {
      const s = await reviewed();
      onSpecCommit = () => {
        onSpecCommit = null;
        on(s.id);
      };
      await hive.signoffFromPage(s.id, {});
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: true, pauseBeforePlanner: false });
      expect(turnsOf("planner")).toHaveLength(0);
    });

    it("is refused once the move has happened", async () => {
      const s = await reviewed();
      await hive.signoffFromPage(s.id, {});
      expect(await refusal(() => on(s.id))).toEqual(OUTSIDE_SPEC);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: false, pauseBeforePlanner: false });
      expect(turnsOf("planner")).toHaveLength(1);
    });
  });

  describe("Sign off from a page left open from before the switch", () => {
    it("refuses a body that carries pause at all with a 400, and signs off on an empty one", async () => {
      const s = await reviewed();
      expect(await refusal(() => hive.signoffFromPage(s.id, { pause: true }))).toEqual(RELOAD);
      expect(await refusal(() => hive.signoffFromPage(s.id, { pause: false }))).toEqual(RELOAD);
      expect(db.getCard(s.id)!.lane).toBe("spec");
      await hive.signoffFromPage(s.id, {});
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: false });
    });
  });

  describe("a paused card", () => {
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

  describe("a restart", () => {
    it("keeps a card the switch paused in Plan, with the same Home entry and no planner", async () => {
      const s = await paused();
      const before = entry(s.id)!;
      const turns = runner.turns.length;
      hive.close();
      db.close();
      db = new HiveDb(dbPath);
      hive = newHive();
      hive.recoverAfterRestart();
      await new Promise((r) => setTimeout(r, 50));
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "needs-you", paused: true, pauseBeforePlanner: false });
      expect(runner.turns.length).toBe(turns);
      const after = entry(s.id)!;
      expect(after).toMatchObject({ kind: "paused", text: HOME_LINE, since: before.since });
      expect(after.actions.map((a) => a.id)).toEqual(["resume", "back-to-spec"]);
      expect(lastLine(s.id)).toMatchObject({ text: PAUSED_NOTE });
    });
  });

  describe("Card Moves: Resume", () => {
    it("starts the planner with the first sign-off's message, and a done plan moves the card to Build", async () => {
      const s = await paused();
      const summary = await hive.resume(s.id);
      expect(summary).toMatchObject({ lane: "plan", state: "working", paused: false });
      expect(notes(s.id)).toContain(RESUMED_NOTE);
      expect(notes(s.id).indexOf(RESUMED_NOTE)).toBeGreaterThan(notes(s.id).indexOf(PAUSED_NOTE));
      const planner = lastOf("planner");
      expect(turnsOf("planner")).toHaveLength(1);
      // Main came in first, as at any planner start (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md).
      expect(planner.request.message).toBe(
        "Before this turn, the hive brought in main: it was already in this branch, so this worktree holds the latest main." +
          `\n\nThe spec for this card is signed off: ${s.specPath}. Read it and the code, and write the build plan as your report.` +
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

    it("reads the amendment's diff again and sends it to the planner", async () => {
      const s = await amendmentTakenOver();
      on(s.id);
      await hive.signoffFromPage(s.id, {});
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", paused: true });
      expect(amendmentOf(s.id)).toMatchObject({ step: "plan", signedOff: "you" });
      expect(turnsOf("planner")).toHaveLength(1);
      await hive.resume(s.id);
      expect(turnsOf("planner")).toHaveLength(2);
      const message = lastOf("planner").request.message;
      expect(message).toContain("This is Amendment 1 to the spec at");
      expect(message).toContain("Plan only what's left");
      expect(message).toContain("+The limit is 32.");
      expect(lastOf("planner").request.sessionId).toBe(s.planner.request.sessionId);
    });
  });

  describe("Card Moves: Back to Spec on a paused card", () => {
    it("goes back to Spec with the switch off; after a new review, plain Sign off starts the planner (How to verify, 2)", async () => {
      const s = await inSpec();
      on(s.id);
      hive.review(s.id, undefined, { signoff: true });
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await waitFor(() => hive.card(s.id).lane === "plan");
      const turns = runner.turns.length;
      const summary = await hive.backToSpec(s.id);
      expect(summary).toMatchObject({ lane: "spec", state: "needs-you", paused: false, pauseBeforePlanner: false });
      expect(db.getCard(s.id)).toMatchObject({ lane: "spec", paused: false, pauseBeforePlanner: false, reviewedSpecHash: null });
      expect(runner.turns.length).toBe(turns);
      expect(lastLine(s.id)).toMatchObject({ kind: "message", from: "hive", text: BACK_NOTE });
      expect(hive.card(s.id).spec?.review).toBe("none");
      expect(await refusal(() => hive.signoff(s.id))).toEqual([409, "Run the review first."]);
      expect(entry(s.id)).toMatchObject({ kind: "your-turn", text: "Reply to the spec writer, or press Review when the spec is ready." });

      hive.review(s.id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      await hive.signoffFromPage(s.id, {});
      expect(turnsOf("planner")).toHaveLength(1);
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "working", paused: false });
    });

    it("resumes the spec writer's own session on your message", async () => {
      const s = await paused();
      await hive.backToSpec(s.id);
      hive.sendMessage(s.id, "Make the limit 32.");
      const writer = lastOf("spec-writer");
      expect(writer.request.sessionId).toBe(s.writer.request.sessionId);
      expect(writer.request.resume).toBe(true);
      expect(writer.request.message).toBe("Make the limit 32.");
    });

    it("takes an amendment that signed off on its own over: after a fresh review it stays in Spec, and Sign off is yours (How to verify, 3)", async () => {
      const s = await amendmentPaused();
      const turns = runner.turns.length;
      await hive.backToSpec(s.id);
      expect(runner.turns.length).toBe(turns);
      expect(db.getCard(s.id)).toMatchObject({ lane: "spec", paused: false, pauseBeforePlanner: false, amendment: amendmentOf(s.id).id });
      expect(amendmentOf(s.id)).toMatchObject({
        n: 1, step: "spec", skippedHash: null, signedOff: null, reviewed: false, takenOver: true, summary: "The limit is now 32.",
      });
      expect(hive.card(s.id).amendment).toMatchObject({ n: 1, signedOff: null, takenOver: true });
      expect(lastLine(s.id)).toMatchObject({ text: `Back to Spec, still Amendment 1. ${BACK_NOTE}` });
      expect(await refusal(() => hive.signoff(s.id))).toEqual([409, "Run the review first."]);

      // Review without writing in the chat: once fresh, nothing signs off by itself.
      await hive.reviewFromPage(s.id, {});
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await settle();
      await settle();
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(specNotes(s.id)).not.toContain("Amendment 1 signed off on its own, reviewed.");
      expect(turnsOf("planner")).toHaveLength(1);
      await hive.signoffFromPage(s.id, {});
      expect(db.getCard(s.id)).toMatchObject({ lane: "plan", state: "working", paused: false });
      expect(amendmentOf(s.id)).toMatchObject({ step: "plan", signedOff: "you", reviewed: true });
      expect(turnsOf("planner")).toHaveLength(2);
    });

    it("keeps an amendment you took over taken over, at step spec, its sign-off undone", async () => {
      const s = await amendmentTakenOver();
      on(s.id);
      await hive.signoffFromPage(s.id, {});
      const turns = runner.turns.length;
      await hive.backToSpec(s.id);
      expect(runner.turns.length).toBe(turns);
      expect(amendmentOf(s.id)).toMatchObject({
        n: 1, step: "spec", skippedHash: null, signedOff: null, reviewed: false, takenOver: true, summary: "The limit is now 32.",
      });
      expect(lastLine(s.id)).toMatchObject({ text: `Back to Spec, still Amendment 1. ${BACK_NOTE}` });
    });
  });

  describe("Card Moves: Park on a paused card", () => {
    it("parks it to Ideas, and the lane change clears the pause", async () => {
      const s = await paused();
      await hive.park(s.id);
      expect(db.getCard(s.id)).toMatchObject({ lane: "ideas", paused: false, pauseBeforePlanner: false });
    });
  });
});
