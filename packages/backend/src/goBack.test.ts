// Back to Refine and Back to Mockup before the card's first sign-off, and Stop closing a waiting question
// (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md), driven through a fake runner on a throwaway repo,
// with real git for Keep's commit and its undoing.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HiveEvent, PendingItem } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, type GitService } from "./hive";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, makeRepo, makeSpecFormat, settle, waitFor, type FakeTurn, type TempRepo } from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const QUESTION = {
  questions: [{ question: "Per printer or for all?", header: "Scope", multiSelect: false,
    options: [{ label: "Per printer", description: "" }, { label: "All printers", description: "" }] }],
};

describe("going back a lane before sign-off", () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let hive: Hive;
  let events: HiveEvent[];
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let gitService: GitService;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "conversation", instructions: `Be the ${name}.` });
  const newHive = () =>
    new Hive({
      db, hub, git: gitService, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-26",
    });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    runner = new FakeRunner();
    events = [];
    hub.subscribe((e) => events.push(e));
    format = makeSpecFormat();
    repo = makeRepo();
    gitService = git;
    hive = newHive();
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const commits = (worktree: string) => repo.git("-C", worktree, "log", "--format=%s").trim().split("\n");
  const sessionOf = (id: string, lane: "refine" | "mockup" | "spec", roleName: string) => db.getSessionFor(id, lane, roleName)!;

  async function endTurn(turn: FakeTurn, text: string) {
    turn.handlers.onTextBlock(text);
    turn.handlers.onSessionCreated();
    await turn.end();
  }

  /** A card in Refine whose product owner has written a brief and said one line. */
  async function refined() {
    if (hive.board().projects.length === 0) await hive.addProject(repo.root);
    const card = hive.createCard(hive.board().projects[0]!.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    await endTurn(po, "Here is a first brief.");
    return card.id;
  }

  /** A card in Spec by Good · skip to Spec, its spec writer stopped after writing part of a spec. */
  async function stoppedInSpec() {
    const id = await refined();
    await hive.good(id, { skipMockup: true });
    const card = hive.card(id);
    writeFileSync(join(card.worktreePath!, card.specPath!), "# Half a spec\n");
    runner.last.handlers.onSessionCreated();
    await hive.stop(id);
    await settle();
    return id;
  }

  /** A card in Mockup whose designer has written pages, named one and finished its turn. */
  async function withPages() {
    const id = await refined();
    await hive.good(id);
    const card = hive.card(id);
    const dir = join(card.worktreePath!, card.mockup!.folder);
    writeFileSync(join(dir, "index.html"), "<!doctype html><h1>Fonts</h1>\n");
    const designer = runner.last;
    await designer.request.hiveTools!.setMockup!({ page: `${card.mockup!.folder}/index.html` });
    await endTurn(designer, "Here is a first mockup.");
    return { id, worktree: card.worktreePath!, folder: card.mockup!.folder, dir };
  }

  /** The spec writer's turn ends with a spec on disk. */
  async function specWritten(id: string) {
    const card = hive.card(id);
    writeFileSync(join(card.worktreePath!, card.specPath!), "# Printer font size\n\nThe spec.\n");
    await endTurn(turnsOf("spec-writer").at(-1)!, "Here is the spec.");
  }

  it("takes a stopped Spec card back to Refine, dropping the draft, and the same product owner hears it once", async () => {
    const id = await stoppedInSpec();
    const before = hive.card(id);
    const specFile = join(before.worktreePath!, before.specPath!);
    expect(existsSync(specFile)).toBe(true);
    const po = sessionOf(id, "refine", "product-owner");

    await hive.goBack(id, "refine");
    const card = hive.card(id);
    expect(card.lane).toBe("refine");
    expect(card.state).toBe("needs-you");
    expect(card.brief?.title).toBe("Printer font size");
    expect(card.specPath).toBeNull();
    expect(existsSync(specFile)).toBe(false);
    expect(card.chat.some((c) => c.kind === "message" && c.text === "Here is a first brief.")).toBe(true);
    expect(card.chat.at(-1)).toMatchObject({ from: "hive", text: expect.stringMatching(/^Back from Spec/) });

    hive.sendMessage(id, "Actually, make it per printer.");
    const turn = runner.last;
    expect(turn.request.sessionId).toBe(po.id);
    expect(turn.request.resume).toBe(true);
    expect(turn.request.message).toMatch(/^Before this message, the hive sent the card back here from Spec/);
    expect(turn.request.message).toContain("The spec writer's draft is dropped.");
    expect(turn.request.message).toMatch(/Actually, make it per printer\.$/);
    await endTurn(turn, "Per printer it is.");
    hive.sendMessage(id, "Thanks.");
    expect(runner.last.request.message).toBe("Thanks.");
    await endTurn(runner.last, "You're welcome.");

    await hive.good(id);
    expect(hive.card(id).lane).toBe("mockup");
    expect(runner.last.request.role.name).toBe("designer");
  });

  it("drops an unread back note when the card moves on, so the next lane's session never sees it", async () => {
    const id = await stoppedInSpec();
    await hive.goBack(id, "refine");
    expect(sessionOf(id, "refine", "product-owner").backNote).not.toBeNull();
    await hive.good(id);
    expect(sessionOf(id, "refine", "product-owner").backNote).toBeNull();
  });

  it("undoes Keep's commit going back to Mockup, keeps the pages, and Keep commits them again", async () => {
    const m = await withPages();
    await hive.good(m.id, { keep: true });
    expect(commits(m.worktree)).toContain("Mockup: Printer font size");
    await specWritten(m.id);
    const designer = sessionOf(m.id, "mockup", "designer");
    const current = hive.card(m.id).mockup!.current;

    await hive.goBack(m.id, "mockup");
    const card = hive.card(m.id);
    expect(card.lane).toBe("mockup");
    expect(commits(m.worktree)).not.toContain("Mockup: Printer font size");
    expect(existsSync(join(m.dir, "index.html"))).toBe(true);
    expect(card.mockup!.kept).toBeNull();
    expect(card.mockup!.current).toEqual(current);
    expect(card.specPath).toBeNull();

    hive.sendMessage(m.id, "Make the field bigger.");
    expect(runner.last.request.sessionId).toBe(designer.id);
    expect(runner.last.request.message).toContain("The mockup's Keep is undone");
    await endTurn(runner.last, "Bigger now.");

    await hive.good(m.id, { keep: true });
    expect(commits(m.worktree)).toContain("Mockup: Printer font size");
    expect(hive.card(m.id).lane).toBe("spec");
  });

  it("gives the next spec writer your answers from the dropped Spec visit, without the old writer's text", async () => {
    const id = await refined();
    await hive.good(id, { skipMockup: true });
    const writer = runner.last;
    const oldSession = writer.request.sessionId;
    const decision = writer.handlers.canUseTool("AskUserQuestion", QUESTION, new AbortController().signal);
    await settle();
    const q = hive.card(id).pending as Extract<PendingItem, { kind: "question" }>;
    hive.answer(q.id, { answers: { "Per printer or for all?": "Per printer" } });
    await decision;
    writer.handlers.onTextBlock("The old writer's own reply, which mustn't carry over.");
    await specWritten(id);

    await hive.goBack(id, "refine");
    await hive.good(id, { skipMockup: true });
    const next = runner.last;
    expect(next.request.role.name).toBe("spec-writer");
    expect(next.request.sessionId).not.toBe(oldSession);
    expect(next.request.resume).toBe(false);
    expect(next.request.message).toContain("What the person told an earlier spec writer on this card:");
    expect(next.request.message).toContain("Asked: Per printer or for all?\nAnswered: Per printer");
    expect(next.request.message).not.toContain("The old writer's own reply");
    expect(next.request.message).not.toContain("Here is the spec.");
  });

  it("gives a first spec writer no earlier words", async () => {
    const id = await refined();
    await hive.good(id, { skipMockup: true });
    expect(runner.last.request.message).not.toContain("earlier spec writer");
  });

  describe("refusals, each leaving the card where it was", () => {
    it("refuses while the spec writer runs, while a question waits, and while the review runs or is applied", async () => {
      const id = await refined();
      await hive.good(id, { skipMockup: true });
      await expect(hive.goBack(id, "refine")).rejects.toMatchObject({ status: 409, message: "Wait for the spec writer to finish." });
      const writer = runner.last;
      void writer.handlers.canUseTool("AskUserQuestion", QUESTION, new AbortController().signal);
      await settle();
      await expect(hive.goBack(id, "refine")).rejects.toMatchObject({ status: 409, message: "Wait for the spec writer to finish." });
      const q = hive.card(id).pending!;
      hive.answer(q.id, { answers: { "Per printer or for all?": "Per printer" } });
      await settle();
      await specWritten(id);
      hive.review(id);
      await expect(hive.goBack(id, "refine")).rejects.toMatchObject({ status: 409, message: "Wait for the review to finish." });
      await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
      db.updateCard(id, { reviewApplying: true });
      await expect(hive.goBack(id, "refine")).rejects.toMatchObject({ status: 409, message: "Wait for the review to finish." });
      expect(hive.card(id).lane).toBe("spec");
    });

    it("refuses a card that was signed off in this start, and isn't offered there", async () => {
      const id = await stoppedInSpec();
      db.addEvent(id, "spec", { path: hive.card(id).specPath, text: "# Signed" }, "e-signed");
      expect(hive.card(id).signedOff).toBe(true);
      await expect(hive.goBack(id, "refine")).rejects.toMatchObject({
        status: 409, message: "Only a card that hasn't been signed off goes back to Refine or Mockup.",
      });
      expect(hive.card(id).lane).toBe("spec");
    });

    it("refuses Back to Mockup on a card that skipped Mockup, and either from the wrong lane", async () => {
      const id = await stoppedInSpec();
      await expect(hive.goBack(id, "mockup")).rejects.toMatchObject({
        status: 409, message: "This card skipped Mockup. Go back to Refine and say Good · on to Mockup.",
      });
      await hive.goBack(id, "refine");
      await expect(hive.goBack(id, "refine")).rejects.toMatchObject({ status: 409 });
      await expect(hive.goBack(id, "mockup")).rejects.toMatchObject({ status: 409 });
      expect(hive.card(id).lane).toBe("refine");
    });

    it("refuses on a git failure with the card in Spec and its spec watched, and a second press finishes", async () => {
      const m = await withPages();
      await hive.good(m.id, { keep: true });
      await specWritten(m.id);
      let fail = true;
      gitService = {
        ...git,
        takeBackMockup: async (...args: Parameters<typeof git.takeBackMockup>) => {
          if (fail) throw new Error("index.lock exists");
          return git.takeBackMockup(...args);
        },
      };
      hive.close();
      hive = newHive();
      await expect(hive.goBack(m.id, "refine")).rejects.toMatchObject({ status: 409, message: expect.stringContaining("index.lock") });
      const stuck = hive.card(m.id);
      expect(stuck.lane).toBe("spec");
      expect(stuck.mockup!.kept).toBe(true);
      expect(existsSync(join(m.worktree, stuck.specPath!))).toBe(true);
      fail = false;
      await hive.goBack(m.id, "refine");
      expect(hive.card(m.id).lane).toBe("refine");
      expect(commits(m.worktree)).not.toContain("Mockup: Printer font size");
    });
  });

  describe("Good after going back", () => {
    it("resumes the same designer with the brief as it now reads, keeping the mockup", async () => {
      const m = await withPages();
      const designer = sessionOf(m.id, "mockup", "designer");
      const current = hive.card(m.id).mockup!.current;
      await hive.goBack(m.id, "refine");
      expect(hive.card(m.id).lane).toBe("refine");
      expect(hive.card(m.id).mockup!.current).toEqual(current);

      await hive.good(m.id);
      const turn = runner.last;
      expect(turn.request.sessionId).toBe(designer.id);
      expect(turn.request.resume).toBe(true);
      expect(turn.request.message).toContain("The brief now reads:");
      expect(turn.request.message).toContain("Printer font size");
      expect(turn.request.message).not.toContain("draft spec was dropped");
      expect(turn.request.message).not.toContain("Before this message");
      const card = hive.card(m.id);
      expect(card.lane).toBe("mockup");
      expect(card.mockup!.current).toEqual(current);
      expect(card.mockup!.kept).toBeNull();
    });

    it("tells the resumed designer about a dropped draft and an undone Keep", async () => {
      const m = await withPages();
      await hive.good(m.id, { keep: true });
      await specWritten(m.id);
      await hive.goBack(m.id, "refine");
      await hive.good(m.id);
      expect(runner.last.request.message).toContain("The spec writer's draft spec was dropped.");
      expect(runner.last.request.message).toContain("The earlier Keep was undone");
    });

    it("treats Good · skip to Spec on a card that had a mockup as Don't keep", async () => {
      const m = await withPages();
      await hive.goBack(m.id, "refine");
      await hive.good(m.id, { skipMockup: true });
      expect(hive.card(m.id).lane).toBe("spec");
      expect(hive.card(m.id).mockup!.kept).toBe(false);
      expect(existsSync(join(m.dir, "index.html"))).toBe(true);
    });
  });

  it("closes a waiting question on Stop, so Good works afterwards", async () => {
    const id = await refined();
    hive.sendMessage(id, "One more thing.");
    const po = runner.last;
    const abort = new AbortController();
    const decision = po.handlers.canUseTool("AskUserQuestion", QUESTION, abort.signal);
    await settle();
    expect(db.openPendingFor(id)).toBeDefined();
    events.length = 0;
    abort.abort();
    await decision;
    await hive.stop(id);
    await settle();
    expect(db.openPendingFor(id)).toBeUndefined();
    expect(events.some((e) => e.type === "pending.updated" && e.cardId === id && e.pending === null)).toBe(true);
    await hive.good(id);
    expect(hive.card(id).lane).toBe("mockup");
  });

  it("makes the mockup folder only when it's missing on a resumed designer", async () => {
    const m = await withPages();
    await hive.goBack(m.id, "refine");
    mkdirSync(m.dir, { recursive: true });
    await hive.good(m.id);
    expect(existsSync(join(m.dir, "index.html"))).toBe(true);
  });
});
