// The Spec and Plan lanes (docs/specs/2026-11-26-spec-lane-review-gate.md), driven through a fake runner.
import Database from "better-sqlite3";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HiveEvent, PendingItem } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { answerAsMessage, Hive } from "./hive";
import {
  type Finding, findingsMessage, PLAN_SCHEMA, REVIEW_SCHEMA, SIGNOFF_LINE, withoutSignoffLine,
} from "./spec/reports";
import { readReviewNote } from "./spec/reviewNote";
import {
  FakeProbe, FakeRunner, holdOnce, makeRepo, makeSpecFormat, settle, waitedForYou, waitFor, type TempRepo,
} from "./testing";

const brokenRoles = new Set<string>();
const role = (name: string) => {
  if (brokenRoles.has(name)) throw new Error(`roles/${name}.md is broken`);
  return { name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "conversation", instructions: `Be the ${name}.` };
};

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: ["Fonts"], openPoints: [],
};

const plan = {
  status: "done", blockedReason: null,
  steps: [{ title: "Add the setting", detail: "…", chunk: "core", check: "unit test" }],
  chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }],
  tests: ["clamps to 8–48"],
};

describe("Spec and Plan lanes", () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let hive: Hive;
  let events: HiveEvent[];
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  /** Makes Sign off's spec commit fail, as a held index.lock would. */
  let failSpecCommit: boolean;
  /** Holds a commit the test arms, such as a sign-off's spec commit, to stand in the middle of it. */
  let commitHold: ReturnType<typeof holdOnce<[string, string, string]>>;
  const gitService = {
    ...git,
    commitFile: async (worktree: string, path: string, message: string) => {
      await commitHold.pass(worktree, path, message);
      if (failSpecCommit) throw new Error("index.lock exists");
      return git.commitFile(worktree, path, message);
    },
  };
  const holdSpecCommit = () => commitHold.arm((_worktree, _path, message) => message.startsWith("Spec: "));

  const newHive = () =>
    new Hive({
      db, hub, git: gitService, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-26",
    });

  beforeEach(() => {
    brokenRoles.clear();
    failSpecCommit = false;
    commitHold = holdOnce();
    db = new HiveDb(":memory:");
    hub = new EventHub();
    runner = new FakeRunner();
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

  /** A card in Refine whose product owner has written a brief and finished its turn. */
  async function refined() {
    await hive.addProject(repo.root);
    const project = hive.board().projects[0]!;
    const card = hive.createCard(project.id, "Font", "Make the printer font adjustable. Some find it too small.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done"); // the worktree's setup, in the background
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onTextBlock("Here is a first brief.");
    po.handlers.onSessionCreated();
    await po.end();
    return card.id;
  }

  /** A card in Spec whose writer has written the spec file and finished its turn. */
  async function specWritten(text = "# Printer font size\n\nThe spec.\n") {
    const id = await refined();
    await hive.good(id, { skipMockup: true });
    const writer = runner.last;
    const card = hive.card(id);
    writeFileSync(join(card.worktreePath!, card.spec!.path), text);
    writer.handlers.onSessionCreated();
    await writer.end();
    return { id, writer, path: join(card.worktreePath!, card.spec!.path) };
  }

  const reviewer = () => runner.last;
  const report = (findings: unknown[]) => ({ kind: "ok" as const, report: { status: "done", blockedReason: null, summary: "", findings } });
  const fix: Finding = { kind: "fix", category: "Completeness", where: "Design", stakes: "A gap.", options: ["Add it"] };
  const decision: Finding = { kind: "decision", category: "UX", where: "Outcome", stakes: "Unclear.", options: ["A", "B"] };

  describe("Good", () => {
    it("skips Mockup to Spec and starts the spec writer with the brief, the chat and the format", async () => {
      const id = await refined();
      await hive.good(id, { skipMockup: true });
      const card = hive.card(id);
      expect(card.lane).toBe("spec");
      expect(card.mockup).toBeNull();
      expect(card.spec).toMatchObject({ path: "docs/specs/2026-11-26-printer-font-size.md", text: null, review: "none" });
      expect(existsSync(join(card.worktreePath!, "docs", "specs"))).toBe(true);
      const writer = runner.last;
      expect(writer.request.role.name).toBe("spec-writer");
      expect(writer.request.extraInstructions).toContain("What a spec contains");
      expect(writer.request.message).toContain("Title: Font");
      expect(writer.request.message).toContain("The idea: Make the printer font adjustable. Some find it too small.");
      expect(writer.request.message).toContain("Problem: Labels are too small.");
      expect(writer.request.message).toContain("product owner: Here is a first brief.");
      expect(writer.request.message).toContain("docs/specs/2026-11-26-printer-font-size.md");
      expect(writer.request.message).toContain("The person skipped Mockup, so there's no mockup.");
      expect(writer.request.message).not.toContain("The Mockup chat:");
      expect(card.chat).toEqual([]); // Refine's chat stays in Refine
    });

    it("is refused while the product owner works, or without the spec format", async () => {
      await hive.addProject(repo.root);
      const card = hive.createCard(hive.board().projects[0]!.id, "Font", "An idea.");
      await hive.moveCard(card.id, "refine");
      await expect(hive.good(card.id, { skipMockup: true })).rejects.toMatchObject({ status: 409 });
      await expect(hive.good(card.id)).rejects.toMatchObject({ status: 409 });
      await runner.last.end();
      format.cleanup();
      await expect(hive.good(card.id, { skipMockup: true })).rejects.toThrow(/spec format is missing/);
    });
  });

  describe("the review gate", () => {
    it("records the spec as reviewed when the review finds nothing, and Sign off commits it and starts the planner", async () => {
      const { id } = await specWritten();
      hive.review(id);
      const rev = reviewer();
      expect(rev.request).toMatchObject({ outputFormat: REVIEW_SCHEMA });
      // Kept on disk, so the card's Sessions page has its feed (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md).
      expect(rev.request.persist).toBeUndefined();
      expect(rev.request.message).toContain("For the reviewer");
      expect(hive.card(id).spec!.review).toBe("running");
      expect(() => hive.sendMessage(id, "more")).toThrow(/Wait for the review/);
      await rev.end(report([]));
      expect(hive.card(id).spec!.review).toBe("fresh");

      await hive.signoff(id);
      const card = hive.card(id);
      expect(card.lane).toBe("plan");
      expect(repo.git("log", "--format=%s", card.branch!, "-1")).toBe("Spec: Printer font size");
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(runner.last.request).toMatchObject({ outputFormat: PLAN_SCHEMA });
      expect(runner.last.request.role.name).toBe("planner");
    });

    it("sends findings to the writer, and a finished review turn makes the spec reviewed", async () => {
      const { id, path } = await specWritten();
      hive.review(id);
      await reviewer().end(report([fix, decision]));
      const writer = runner.last;
      expect(writer.request.role.name).toBe("spec-writer");
      expect(writer.request.message).toContain("[fix] Completeness, at Design");
      expect(writer.request.message).toContain("[decision] UX, at Outcome");
      expect(hive.card(id).spec!.review).toBe("applying");
      expect(hive.card(id).chat.some((c) => c.kind === "message" && c.from === "hive" && /1 fix and 1 decision/.test(c.text))).toBe(true);
      expect(() => hive.sendMessage(id, "also add X")).toThrow(/applying the review/);
      // The page must still see a turn running: no turn.ended after the writer's turn.started.
      const started = events.map((e) => e.type).lastIndexOf("turn.started");
      expect(events.slice(started).some((e) => e.type === "turn.ended")).toBe(false);
      expect(hive.card(id).turnRunning).toBe(true);

      writeFileSync(path, "# Printer font size\n\nThe spec, with the fix.\n");
      await writer.end();
      expect(hive.card(id).spec!.review).toBe("fresh");
      await expect(hive.signoff(id)).resolves.toMatchObject({ lane: "plan" });
    });

    it("writes a note the Stats page reads back as the review's numbers", async () => {
      // docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md, The blind review's note
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([fix, { ...fix, where: "Outcome" }, decision]));
      const notes = hive.card(id).chat.flatMap((c) => (c.kind === "message" && c.from === "hive" ? [c.text] : []));
      const read = notes.map(readReviewNote).filter((n) => n !== null);
      expect(read).toEqual([{ fixes: 2, decisions: 1 }]);
    });

    it("lets you answer the writer's question during the review turn", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([decision]));
      const writer = runner.last;
      const decided = writer.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "A or B?", header: "UX", multiSelect: false, options: [{ label: "A", description: "" }] }],
      }, new AbortController().signal);
      await settle();
      hive.sendMessage(id, "A, please");
      await expect(decided).resolves.toMatchObject({ updatedInput: { answers: { "A or B?": "A, please" } } });
    });

    it("offers no Chat about this on a question asked while the review is applied, and the reply box answers it", async () => {
      // docs/specs/2026-11-29-chat-about-this.md, No chat while a review is applied
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([decision]));
      const writer = runner.last;
      const decided = writer.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "A or B?", header: "UX", multiSelect: false, options: [{ label: "A", description: "" }] }],
      }, new AbortController().signal);
      await settle();
      const pending = hive.card(id).pending!;
      expect(pending).toMatchObject({ kind: "question", duringReview: true });
      expect(() => hive.answer(pending.id, { chat: "Tell me more about A" })).toThrow(expect.objectContaining({ status: 400 }));
      expect(() => hive.answer(pending.id, { talk: true })).toThrow(expect.objectContaining({ status: 400 }));
      expect(hive.card(id).pending?.id).toBe(pending.id);
      hive.sendMessage(id, "A, please");
      await expect(decided).resolves.toMatchObject({ behavior: "allow", updatedInput: { answers: { "A or B?": "A, please" } } });
      expect(hive.card(id).chat.at(-1)).toMatchObject({ from: "you", text: "A, please" });
    });

    it("lets you chat about the spec writer's question outside a review, with the talk wording", async () => {
      const { id } = await specWritten();
      hive.sendMessage(id, "Make the cap configurable.");
      const writer = runner.last;
      const asked = writer.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "Per printer or global?", header: "Cap", multiSelect: false, options: [{ label: "Per printer", description: "" }] }],
      }, new AbortController().signal);
      await settle();
      const pending = hive.card(id).pending!;
      expect(pending.kind).toBe("question");
      expect(pending).not.toHaveProperty("duringReview");
      hive.answer(pending.id, { chat: "What would global break?" });
      const result = await asked;
      expect(result).toMatchObject({ behavior: "deny" });
      expect(result).not.toHaveProperty("interrupt");
      expect((result as { message: string }).message.startsWith("The person wants to clarify these questions")).toBe(true);
      expect((result as { message: string }).message).not.toContain("For you");
    });

    it("leaves a stopped review turn unfinished, with Retry re-sending the findings", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([fix]));
      const turn = runner.last;
      await hive.stop(id);
      await settle();
      expect(turn.interrupted).toBe(true);
      expect(hive.card(id).spec!.review).toBe("unfinished");
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });
      await expect(hive.signoff(id)).rejects.toMatchObject({ status: 409 });

      hive.retry(id);
      expect(runner.last.request.message).toBe(turn.request.message);
      await runner.last.end();
      expect(hive.card(id).spec!.review).toBe("fresh");
    });

    it("sets an unfinished review aside when you send a message instead", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([fix]));
      await runner.last.end({ kind: "error", message: "boom" });
      expect(hive.card(id).spec!.review).toBe("unfinished");
      hive.sendMessage(id, "Never mind, change the title instead.");
      expect(hive.card(id).spec!.review).toBe("none");
      expect(runner.last.request.message).toBe("Never mind, change the title instead.");
    });

    it("drops findings when the spec changed during the review", async () => {
      const { id, path } = await specWritten();
      hive.review(id);
      writeFileSync(path, "# Edited by hand\n");
      await reviewer().end(report([fix]));
      const card = hive.card(id);
      expect(card.spec!.review).toBe("none");
      expect(card.chat.at(-1)).toMatchObject({ kind: "message", from: "hive" });
      expect((card.chat.at(-1) as { text: string }).text).toMatch(/changed during the review/);
    });

    it("ends the review with Review again when its findings can't reach the spec writer", async () => {
      const { id } = await specWritten();
      hive.review(id);
      brokenRoles.add("spec-writer"); // broken since the review began: role files are read on every turn
      events.length = 0;
      await reviewer().end(report([fix]));
      await waitFor(() => events.some((e) => e.type === "turn.ended"));
      expect(hive.card(id).chat.at(-1)).toMatchObject({
        kind: "error",
        message: "The review's findings can't be sent to the spec writer: roles/spec-writer.md is broken",
        actions: ["review"],
      });
      expect(hive.card(id)).toMatchObject({ state: "needs-you", turnRunning: false });
      expect(hive.card(id).spec!.review).not.toBe("applying");
      expect(events.filter((e) => e.type === "chat.activity").at(-1)).toMatchObject({ text: null });
      expect(events.some((e) => e.type === "turn.started")).toBe(false);

      brokenRoles.clear();
      hive.review(id);
      expect(runner.last.request.role.name).toBe("spec-reviewer");
    });

    it("offers Review again when the reviewer is blocked or returns no report", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end({ kind: "ok", report: { status: "blocked", blockedReason: "The file is empty.", summary: "", findings: [] } });
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["review"] });
      hive.review(id);
      await reviewer().end({ kind: "ok" });
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "error", message: "The review didn't return a report." });
    });

    it("refuses a message or a review while Sign off is committing the spec", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([]));
      const signing = hive.signoff(id);
      expect(() => hive.sendMessage(id, "one more thing")).toThrow(/moving/);
      expect(() => hive.review(id)).toThrow(/moving/);
      await expect(signing).resolves.toMatchObject({ lane: "plan" });
    });

    it("greys Sign off when the reviewed spec is edited, and refuses it", async () => {
      const { id, path } = await specWritten();
      hive.review(id);
      await reviewer().end(report([]));
      writeFileSync(path, "# A hand edit\n");
      await expect(hive.signoff(id)).rejects.toThrow(/changed since the review/);
      expect(hive.card(id).spec!.review).toBe("stale");
    });
  });

  describe("Review & sign off", () => {
    // docs/specs/2026-11-29-review-sign-off.md
    const notesIn = (chat: { kind: string; from?: string; text?: string }[] | undefined) =>
      (chat ?? []).flatMap((c) => (c.kind === "message" && c.from === "hive" ? [c.text!] : []));
    const specNotes = (id: string) => {
      const card = hive.card(id);
      return notesIn(card.lane === "spec" ? card.chat : card.pastChats.spec);
    };
    const turnsOf = (name: string) => runner.turns.filter((t) => t.request.role.name === name);
    const ask = (turn: typeof runner.last) =>
      turn.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "A or B?", header: "UX", multiSelect: false, options: [{ label: "A", description: "" }] }],
      }, new AbortController().signal);

    it("signs off by itself when the review finds nothing: the spec is committed and the planner starts", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      expect(hive.card(id).spec).toMatchObject({ review: "running", signoffAfterReview: true });
      await reviewer().end(report([]));
      await waitFor(() => hive.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      const card = hive.card(id);
      expect(repo.git("log", "--format=%s", card.branch!, "-1")).toBe("Spec: Printer font size");
      expect(specNotes(id).slice(-2)).toEqual([
        "The review found nothing to change.",
        "Signed off by itself: the review asked you nothing.",
      ]);
      expect(specNotes(id).some((n) => n.includes("You can sign off."))).toBe(false);
      expect(db.getCard(id)!.signoffAfterReview).toBe(false);
    });

    it("tells the spec writer it signs off on its own, and signs off once fixes are applied without a question", async () => {
      const { id, path } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix]));
      const writer = runner.last;
      expect(writer.request.message).toContain(SIGNOFF_LINE);
      expect(writer.request.message).toContain("signs off and goes to Plan on its own");
      expect(hive.card(id).spec).toMatchObject({ review: "applying", signoffAfterReview: true });
      writeFileSync(path, "# Printer font size\n\nThe spec, with the fix.\n");
      await writer.end();
      await waitFor(() => hive.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(specNotes(id).slice(-2)).toEqual([
        "The review is applied.",
        "Signed off by itself: the review asked you nothing.",
      ]);
    });

    // docs/specs/2026-11-29-card-popping-in-and-out-of-for-you.md: a card signing off by itself stays ▶ working.
    /** Half way through signing off by itself: still ▶ working, nowhere in For you, and never told it waits. */
    const expectHandingOff = (id: string, since: string) => {
      expect(hive.card(id).state).toBe("working");
      expect(hive.forYou().items.some((i) => i.card.id === id)).toBe(false);
      expect(waitedForYou(events, id)).toBe(false);
      expect(db.getCard(id)!.waitingSince).toBe(since);
    };

    it("keeps the card ▶ working while a review that finds nothing signs it off, until the planner runs", async () => {
      const { id } = await specWritten();
      holdSpecCommit();
      events.length = 0;
      await hive.reviewFromPage(id, { signoff: true });
      const since = db.getCard(id)!.waitingSince;
      await reviewer().end(report([]));
      await commitHold.reached();
      expectHandingOff(id, since);
      commitHold.release();
      await waitFor(() => hive.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(hive.card(id)).toMatchObject({ state: "working", turnRunning: true });
      expect(waitedForYou(events, id)).toBe(false);
    });

    it("keeps the card ▶ working while fixes applied without a question sign it off, until the planner runs", async () => {
      const { id, path } = await specWritten();
      events.length = 0;
      await hive.reviewFromPage(id, { signoff: true });
      const since = db.getCard(id)!.waitingSince;
      await reviewer().end(report([fix]));
      const writer = runner.last;
      writeFileSync(path, "# Printer font size\n\nThe spec, with the fix.\n");
      holdSpecCommit();
      await writer.end();
      await commitHold.reached();
      expectHandingOff(id, since);
      commitHold.release();
      await waitFor(() => hive.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(hive.card(id)).toMatchObject({ state: "working", turnRunning: true });
      expect(waitedForYou(events, id)).toBe(false);
    });

    it("leaves a plain Review's findings message without the sign-off line", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id);
      expect(hive.card(id).spec!.signoffAfterReview).toBe(false);
      await reviewer().end(report([fix]));
      expect(runner.last.request.message).not.toContain("signs off and goes to Plan on its own");
    });

    it("leaves Sign off to you once you answer the spec writer's question with Send, with a note", async () => {
      // Revisited by docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md: the question offers Send & sign
      // off, so the request waits for your answer, and a reply typed in the box is Send.
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([decision]));
      const writer = runner.last;
      const decided = ask(writer);
      await settle();
      expect(hive.card(id).pending).toMatchObject({ kind: "question", offersSignoff: true });
      expect(specNotes(id)).not.toContain("The spec writer asked you, so Sign off is yours.");
      expect(hive.card(id).spec).toMatchObject({ review: "applying", signoffAfterReview: true });
      events.length = 0;
      hive.sendMessage(id, "A, please");
      await expect(decided).resolves.toMatchObject({ behavior: "allow" });
      expect(specNotes(id).at(-1)).toBe("You answered without Send & sign off, so Sign off is yours.");
      expect(hive.card(id).spec).toMatchObject({ review: "applying", signoffAfterReview: false });
      // The flag flipping alone sends spec.updated: the review state stayed `applying`.
      expect(events).toContainEqual(expect.objectContaining({
        type: "spec.updated", spec: expect.objectContaining({ review: "applying", signoffAfterReview: false }),
      }));
      await writer.end();
      const card = hive.card(id);
      expect(card).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(specNotes(id).at(-1)).toBe("The review is applied. You can sign off.");
      expect(turnsOf("planner")).toHaveLength(0);
      await expect(hive.signoff(id)).resolves.toMatchObject({ lane: "plan" });
    });

    it("leaves Sign off to you when a permission request opens during the apply turn", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix]));
      const writer = runner.last;
      const allowed = writer.handlers.canUseTool("Bash", { command: "ls" }, new AbortController().signal);
      await settle();
      expect(hive.card(id).pending).toMatchObject({ kind: "permission" });
      expect(hive.card(id).pending).not.toHaveProperty("offersSignoff");
      expect(specNotes(id).at(-1)).toBe("The spec writer asked you, so Sign off is yours.");
      expect(hive.card(id).spec!.signoffAfterReview).toBe(false);
      const item = hive.card(id).pending as Extract<PendingItem, { kind: "permission" }>;
      hive.answer(item.id, { allow: true });
      await expect(allowed).resolves.toMatchObject({ behavior: "allow" });
      await writer.end();
      expect(hive.card(id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(turnsOf("planner")).toHaveLength(0);
    });

    // docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The hive's own sign-off
    it("leaves Sign off to you when the spec writer ends the apply turn waiting for your reply, with a note", async () => {
      const { id, path } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix]));
      const writer = runner.last;
      writeFileSync(path, "# Printer font size\n\nThe spec, with the fix.\n");
      await writer.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "per printer or all" });
      await writer.end();
      expect(hive.card(id)).toMatchObject({
        lane: "spec", spec: { review: "fresh", signoffAfterReview: false },
        turnStatus: { status: "waiting", waitingFor: "per printer or all" },
      });
      expect(specNotes(id).slice(-2)).toEqual([
        "The spec writer is waiting for your reply, so Sign off is yours.",
        "The review is applied. You can sign off.",
      ]);
      expect(turnsOf("planner")).toHaveLength(0);
      const entry = hive.forYou().items.find((i) => i.card.id === id)!;
      expect(entry.kind).toBe("sign-off");
      expect(entry.actions.find((a) => a.id === "signoff")?.confirm)
        .toBe("The spec writer is waiting for your reply: per printer or all");
    });

    it("still signs off by itself when the spec writer ends the apply turn ready", async () => {
      const { id, path } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix]));
      const writer = runner.last;
      writeFileSync(path, "# Printer font size\n\nThe spec, with the fix.\n");
      await writer.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "the font" });
      await writer.request.hiveTools!.setStatus!({ status: "ready" }); // the last call in the turn counts
      await writer.end();
      await waitFor(() => hive.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(specNotes(id).slice(-2)).toEqual([
        "The review is applied.",
        "Signed off by itself: the review asked you nothing.",
      ]);
      expect(hive.card(id).turnStatus).toBeNull();
    });

    it("ends the request on Stop during the review: the usual line, and nothing signs off", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await hive.stop(id);
      await settle();
      const card = hive.card(id);
      expect(card.chat.at(-1)).toMatchObject({ kind: "error", message: "The review was stopped. Press Review again.", actions: ["review"] });
      expect(card).toMatchObject({ lane: "spec", spec: { signoffAfterReview: false } });
      expect(turnsOf("planner")).toHaveLength(0);
    });

    it.each([
      ["fails", { kind: "error" as const, message: "boom" }],
      ["is blocked", { kind: "ok" as const, report: { status: "blocked", blockedReason: "The file is empty.", summary: "", findings: [] } }],
      ["has no report", { kind: "ok" as const }],
    ])("ends the request when the review %s, and the card stays in Spec", async (_, outcome) => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(outcome);
      const card = hive.card(id);
      expect(card.chat.at(-1)).toMatchObject({ kind: "error", actions: ["review"] });
      expect(card).toMatchObject({ lane: "spec", spec: { signoffAfterReview: false } });
    });

    it("ends the request when the spec changed during the review", async () => {
      const { id, path } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      writeFileSync(path, "# Edited by hand\n");
      await reviewer().end(report([]));
      expect(hive.card(id)).toMatchObject({ lane: "spec", spec: { review: "none", signoffAfterReview: false } });
      expect(specNotes(id).at(-1)).toMatch(/changed during the review/);
    });

    it("ends the request when the apply turn fails: Retry finishes the review, and Sign off is yours", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix]));
      expect(runner.last.request.message).toContain(SIGNOFF_LINE);
      await runner.last.end({ kind: "error", message: "boom" });
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });
      expect(hive.card(id).spec).toMatchObject({ review: "unfinished", signoffAfterReview: false });
      hive.retry(id);
      // The request has ended, so the findings go again as a plain Review's, without the sign-off line.
      expect(runner.last.request.message).toBe(findingsMessage([fix]));
      expect(runner.last.request.message).not.toContain(SIGNOFF_LINE);
      await runner.last.end();
      expect(hive.card(id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(specNotes(id).at(-1)).toBe("The review is applied. You can sign off.");
      expect(turnsOf("planner")).toHaveLength(0);
    });

    it("sends the findings without the sign-off line on Retry after a Stop of the apply turn", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix, decision]));
      await hive.stop(id);
      await settle();
      expect(hive.card(id).spec).toMatchObject({ review: "unfinished", signoffAfterReview: false });
      hive.retry(id);
      expect(runner.last.request.message).toBe(findingsMessage([fix, decision]));
    });

    it("ends a kept request when your message sets the unfinished review aside", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix]));
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(restarted.card(id).spec!.signoffAfterReview).toBe(true);
      restarted.sendMessage(id, "Never mind, change the title instead.");
      expect(restarted.card(id).spec).toMatchObject({ review: "none", signoffAfterReview: false });
      restarted.close();
    });

    it("keeps the request when a restart cuts off the apply turn, and Retry still signs off", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([fix]));
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(restarted.card(id).chat.at(-1)).toMatchObject({
        kind: "error",
        message: "The review wasn't finished: the hive stopped while the spec writer was applying it. Retry sends its " +
          "findings again. It still signs off by itself if it asks you nothing.",
        actions: ["retry"],
      });
      expect(restarted.card(id).spec).toMatchObject({ review: "unfinished", signoffAfterReview: true });
      restarted.retry(id);
      expect(runner.last.request.message).toContain(SIGNOFF_LINE);
      await runner.last.end();
      await waitFor(() => restarted.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(notesIn(restarted.card(id).pastChats.spec).at(-1)).toBe("Signed off by itself: the review asked you nothing.");
      restarted.close();
    });

    it("ends the request once a restart cuts off the review, offering Review & sign off again, which starts a new one", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(restarted.card(id).chat.at(-1)).toMatchObject({
        kind: "error", message: "The review was cut off when the hive stopped. Press Review & sign off again.",
        actions: ["review-signoff"],
      });
      expect(restarted.card(id).spec!.signoffAfterReview).toBe(false);
      await restarted.reviewFromPage(id, { signoff: true });
      expect(restarted.card(id).spec).toMatchObject({ review: "running", signoffAfterReview: true });
      restarted.close();
    });

    it("after a restart cut off the review, a question in a later chat writes no Sign off note", async () => {
      const { id } = await specWritten();
      await hive.reviewFromPage(id, { signoff: true });
      const restarted = newHive();
      restarted.recoverAfterRestart();
      restarted.sendMessage(id, "Tighten the Outcome, please.");
      const writer = runner.last;
      expect(writer.request.role.name).toBe("spec-writer");
      void ask(writer);
      await settle();
      expect(restarted.card(id).pending).toMatchObject({ kind: "question" });
      expect(notesIn(restarted.card(id).chat)).not.toContain("The spec writer asked you, so Sign off is yours.");
      restarted.close();
    });

    it("after a restart cut off the review, a spec brought back to the last reviewed text doesn't sign off at the next startup", async () => {
      const { id, path } = await specWritten("# Printer font size\n\nReviewed.\n");
      hive.review(id);
      await reviewer().end(report([]));
      expect(hive.card(id).spec!.review).toBe("fresh");
      writeFileSync(path, "# Printer font size\n\nEdited.\n");
      await hive.reviewFromPage(id, { signoff: true });
      const first = newHive();
      first.recoverAfterRestart();
      writeFileSync(path, "# Printer font size\n\nReviewed.\n");
      const second = newHive();
      second.recoverAfterRestart();
      expect(second.card(id).spec).toMatchObject({ review: "fresh", signoffAfterReview: false });
      await new Promise((resolve) => setTimeout(resolve, 500)); // room for a sign-off's git commit, had one started
      expect(second.card(id).lane).toBe("spec");
      expect(turnsOf("planner")).toHaveLength(0);
      first.close();
      second.close();
    });

    it("signs off at startup when a restart interrupted the sign-off: the review is fresh and nothing runs", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([]));
      db.updateCard(id, { signoffAfterReview: true }); // as if the restart cut off the sign-off's spec commit
      const restarted = newHive();
      restarted.recoverAfterRestart();
      await waitFor(() => restarted.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(repo.git("log", "--format=%s", restarted.card(id).branch!, "-1")).toBe("Spec: Printer font size");
      expect(db.getCard(id)!.signoffAfterReview).toBe(false);
      restarted.close();
    });

    it("signs off at startup when a restart cut off the sign-off while it committed the spec", async () => {
      const { id } = await specWritten();
      holdSpecCommit();
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([]));
      await commitHold.reached();
      expect(db.getCard(id)!.state).toBe("working");
      // The first hive's commit stays held: the hold is spent, so the restarted hive's own commit runs.
      const restarted = newHive();
      restarted.recoverAfterRestart();
      await waitFor(() => restarted.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(repo.git("log", "--format=%s", restarted.card(id).branch!, "-1")).toBe("Spec: Printer font size");
      expect(restarted.card(id)).toMatchObject({ state: "working", turnRunning: true });
      expect(db.getCard(id)!.signoffAfterReview).toBe(false);
      restarted.close();
    });

    it("leaves the card in Spec when signing off by itself fails, and doesn't retry by itself", async () => {
      const { id } = await specWritten();
      failSpecCommit = true;
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([]));
      await waitFor(() => hive.card(id).chat.at(-1)?.kind === "error");
      const card = hive.card(id);
      expect(card.chat.at(-1)).toMatchObject({
        kind: "error", message: "The card couldn't sign off by itself: index.lock exists. Press Sign off.", actions: [],
      });
      expect(card).toMatchObject({ lane: "spec", spec: { review: "fresh", signoffAfterReview: false } });
      failSpecCommit = false;
      const restarted = newHive();
      restarted.recoverAfterRestart();
      await settle();
      expect(restarted.card(id).lane).toBe("spec");
      expect(turnsOf("planner")).toHaveLength(0);
      await expect(restarted.signoff(id)).resolves.toMatchObject({ lane: "plan" });
      restarted.close();
    });

    it("turns ● needs you only after a failed sign-off's error line, with its line in For you", async () => {
      const { id } = await specWritten();
      failSpecCommit = true;
      events.length = 0;
      await hive.reviewFromPage(id, { signoff: true });
      await reviewer().end(report([]));
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(hive.card(id).lane).toBe("spec");
      expect(hive.forYou().items.find((i) => i.card.id === id)).toMatchObject({
        kind: "stuck", text: "The card couldn't sign off by itself: index.lock exists. Press Sign off.",
      });
      const errorLine = events.findIndex((e) => e.type === "chat.message" && e.cardId === id && e.item.kind === "error");
      const needsYou = events.findIndex((e) => e.type === "card.updated" && e.card.id === id && e.card.state === "needs-you");
      const ended = events.flatMap((e, i) => (e.type === "turn.ended" && e.cardId === id ? [i] : []));
      expect(errorLine).toBeGreaterThanOrEqual(0);
      expect(needsYou).toBeGreaterThan(errorLine);
      expect(ended).toHaveLength(1);
      expect(ended[0]).toBeGreaterThan(errorLine);
    });

    it("refuses a flag that isn't true or false, and is refused like Review while a turn runs or the review is unfinished", async () => {
      const { id } = await specWritten();
      await expect(hive.reviewFromPage(id, { signoff: "yes" } as never)).rejects.toMatchObject({
        status: 400, message: "signoff must be true or false.",
      });
      await hive.reviewFromPage(id, { signoff: true });
      await expect(hive.reviewFromPage(id, { signoff: true })).rejects.toMatchObject({ status: 409 });
      await reviewer().end(report([fix]));
      await runner.last.end({ kind: "error", message: "boom" });
      await expect(hive.reviewFromPage(id, { signoff: true })).rejects.toThrow(/wasn't finished/);
    });

    it("is cleared by entering Spec and by Back to Spec from a blocked plan", async () => {
      const id = await refined();
      db.updateCard(id, { signoffAfterReview: true });
      await hive.good(id, { skipMockup: true });
      expect(db.getCard(id)!.signoffAfterReview).toBe(false);
      const writer = runner.last;
      writeFileSync(join(hive.card(id).worktreePath!, hive.card(id).spec!.path), "# Printer font size\n");
      writer.handlers.onSessionCreated();
      await writer.end();
      hive.review(id);
      await reviewer().end(report([]));
      await hive.signoff(id);
      await runner.last.end({ kind: "ok", report: { ...plan, status: "blocked", blockedReason: "The spec contradicts the code." } });
      db.updateCard(id, { signoffAfterReview: true });
      await hive.backToSpec(id);
      expect(hive.card(id)).toMatchObject({ lane: "spec", spec: { signoffAfterReview: false } });
    });
  });

  describe("Send & sign off", () => {
    // docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md
    const notesIn = (chat: { kind: string; from?: string; text?: string }[] | undefined) =>
      (chat ?? []).flatMap((c) => (c.kind === "message" && c.from === "hive" ? [c.text!] : []));
    const specNotes = (id: string) => {
      const card = hive.card(id);
      return notesIn(card.lane === "spec" ? card.chat : card.pastChats.spec);
    };
    const turnsOf = (name: string) => runner.turns.filter((t) => t.request.role.name === name);
    const ask = (turn: typeof runner.last) =>
      turn.handlers.canUseTool("AskUserQuestion", {
        questions: [{ question: "A or B?", header: "UX", multiSelect: false, options: [{ label: "A", description: "" }] }],
      }, new AbortController().signal);
    type Asked = Extract<PendingItem, { kind: "question" }>;
    const pendingOf = (h: Hive, id: string) => h.card(id).pending as Asked;
    const answers = { "A or B?": "A" };
    const SEND_NOTE = "You answered without Send & sign off, so Sign off is yours.";
    const AFTER_ANSWERS = "Signed off by itself after your answers.";

    /** A spec whose review raised a decision, with the spec writer applying it and asking you. */
    async function asked(opts: { signoff?: boolean } = {}) {
      const s = await specWritten();
      await hive.reviewFromPage(s.id, opts);
      await reviewer().end(report([fix, decision]));
      const writer = runner.last;
      expect(writer.request.role.name).toBe("spec-writer");
      const decided = ask(writer);
      await settle();
      return { ...s, writer, decided, item: pendingOf(hive, s.id) };
    }

    it("after plain Review, answering with Send & sign off signs off once the review is applied", async () => {
      const { id, path, writer, decided, item } = await asked();
      expect(item).toMatchObject({ kind: "question", duringReview: true, offersSignoff: true });
      expect(hive.card(id).spec).toMatchObject({ review: "applying", signoffAfterReview: false });
      hive.answer(item.id, { answers, signoff: true });
      await expect(decided).resolves.toMatchObject({ behavior: "allow", updatedInput: { answers } });
      expect(db.getCard(id)).toMatchObject({ signoffAfterReview: true, signoffAfterAnswers: true });
      expect(hive.card(id).spec).toMatchObject({ review: "applying", signoffAfterReview: true, signoffAfterAnswers: true });
      writeFileSync(path, "# Printer font size\n\nThe spec, with the fix and A.\n");
      await writer.end();
      await waitFor(() => hive.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      const card = hive.card(id);
      expect(repo.git("log", "--format=%s", card.branch!, "-1")).toBe("Spec: Printer font size");
      expect(specNotes(id).slice(-2)).toEqual(["The review is applied.", AFTER_ANSWERS]);
      expect(db.getCard(id)!.signoffAfterReview).toBe(false);
    });

    it("after Review & sign off, the question keeps the request, and Send in For you leaves Sign off to you", async () => {
      const { id, writer, decided, item } = await asked({ signoff: true });
      expect(item).toMatchObject({ offersSignoff: true });
      expect(specNotes(id)).not.toContain("The spec writer asked you, so Sign off is yours.");
      expect(hive.card(id).spec).toMatchObject({ signoffAfterReview: true, signoffAfterAnswers: false });
      // For you posts { answers } for Send, as the card page does.
      expect(hive.forYou().items.find((i) => i.card.id === id)?.pending).toMatchObject({ id: item.id, offersSignoff: true });
      hive.answer(item.id, { answers });
      await expect(decided).resolves.toMatchObject({ behavior: "allow" });
      expect(hive.card(id).chat.slice(-2)).toMatchObject([
        { kind: "message", from: "you", text: "A" },
        { kind: "message", from: "hive", text: SEND_NOTE },
      ]);
      expect(hive.card(id).spec).toMatchObject({ signoffAfterReview: false, signoffAfterAnswers: false });
      await writer.end();
      expect(hive.card(id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(specNotes(id).at(-1)).toBe("The review is applied. You can sign off.");
      expect(turnsOf("planner")).toHaveLength(0);
      const actions = hive.forYou().items.find((i) => i.card.id === id)?.actions;
      expect(actions).toContainEqual(expect.objectContaining({ id: "signoff", enabled: true }));
      expect(actions).toContainEqual(expect.objectContaining({ id: "review-signoff", enabled: false, reason: "Already reviewed" }));
    });

    it("after plain Review, Send writes no note, and Sign off stays yours", async () => {
      const { id, writer, decided, item } = await asked();
      hive.answer(item.id, { answers });
      await expect(decided).resolves.toMatchObject({ behavior: "allow" });
      expect(specNotes(id)).not.toContain(SEND_NOTE);
      expect(hive.card(id).spec).toMatchObject({ signoffAfterReview: false });
      await writer.end();
      expect(hive.card(id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(specNotes(id).at(-1)).toBe("The review is applied. You can sign off.");
      expect(turnsOf("planner")).toHaveLength(0);
    });

    it("a Stop after Send & sign off ends the request with the usual line, and nothing signs off", async () => {
      const { id, writer, decided, item } = await asked();
      hive.answer(item.id, { answers, signoff: true });
      await decided;
      await hive.stop(id);
      await settle();
      expect(writer.interrupted).toBe(true);
      const card = hive.card(id);
      expect(card.chat.at(-1)).toMatchObject({
        kind: "error", message: "The review wasn't finished. Retry sends its findings again.", actions: ["retry"],
      });
      expect(card).toMatchObject({ lane: "spec", spec: { review: "unfinished", signoffAfterReview: false } });
      await new Promise((resolve) => setTimeout(resolve, 200)); // room for a sign-off, had one started
      expect(hive.card(id).lane).toBe("spec");
      expect(turnsOf("planner")).toHaveLength(0);
    });

    it("lets your last answer decide when the apply turn asks twice: Send & sign off, then Send", async () => {
      const first = await asked();
      hive.answer(first.item.id, { answers, signoff: true });
      await first.decided;
      const again = ask(first.writer);
      await settle();
      const second = pendingOf(hive, first.id);
      expect(second).toMatchObject({ offersSignoff: true });
      expect(hive.card(first.id).spec!.signoffAfterReview).toBe(true);
      hive.answer(second.id, { answers });
      await again;
      expect(specNotes(first.id).at(-1)).toBe(SEND_NOTE);
      await first.writer.end();
      expect(hive.card(first.id)).toMatchObject({ lane: "spec", spec: { review: "fresh", signoffAfterReview: false } });
      expect(turnsOf("planner")).toHaveLength(0);
    });

    it("lets your last answer decide when the apply turn asks twice: Send, then Send & sign off", async () => {
      const { id, writer, decided, item } = await asked();
      hive.answer(item.id, { answers });
      await decided;
      const more = ask(writer);
      await settle();
      hive.answer(pendingOf(hive, id).id, { answers, signoff: true });
      await more;
      await writer.end();
      await waitFor(() => hive.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(specNotes(id).at(-1)).toBe(AFTER_ANSWERS);
    });

    it("refuses a signoff that isn't a boolean, or one the question can't give, and records nothing", async () => {
      const { id, item } = await asked();
      expect(() => hive.answer(item.id, { answers, signoff: "yes" } as never)).toThrow(expect.objectContaining({
        status: 400, message: "signoff must be true or false.",
      }));
      expect(hive.card(id).pending?.id).toBe(item.id);
      // An offering question whose review is no longer being applied.
      db.updateCard(id, { reviewApplying: false });
      expect(() => hive.answer(item.id, { answers, signoff: true })).toThrow(expect.objectContaining({
        status: 409, message: "This question can't sign off: the review isn't being applied any more. Press Send.",
      }));
      expect(hive.card(id).pending?.id).toBe(item.id);
      expect(db.getCard(id)).toMatchObject({ signoffAfterReview: false, signoffAfterAnswers: false });
      expect(hive.card(id).chat.at(-1)).not.toMatchObject({ from: "you" });
    });

    it("refuses Send & sign off on a Spec chat question outside a review", async () => {
      const { id } = await specWritten();
      hive.sendMessage(id, "Make the cap configurable.");
      void ask(runner.last);
      await settle();
      const item = pendingOf(hive, id);
      expect(item).not.toHaveProperty("offersSignoff");
      expect(() => hive.answer(item.id, { answers, signoff: true })).toThrow(expect.objectContaining({
        status: 409, message: "This question can't sign off: the review isn't being applied any more. Press Send.",
      }));
      expect(hive.card(id).pending?.id).toBe(item.id);
    });

    it("offers nothing in Refine or Mockup", async () => {
      const id = await refined();
      hive.sendMessage(id, "Per printer, please.");
      expect(runner.last.request.role.name).toBe("product-owner");
      void ask(runner.last);
      await settle();
      expect(hive.card(id).pending).toMatchObject({ kind: "question" });
      expect(hive.card(id).pending).not.toHaveProperty("offersSignoff");
      hive.answer(hive.card(id).pending!.id, { answers });
      await runner.last.end();

      await hive.good(id);
      expect(runner.last.request.role.name).toBe("designer");
      void ask(runner.last);
      await settle();
      expect(hive.card(id).pending).toMatchObject({ kind: "question" });
      expect(hive.card(id).pending).not.toHaveProperty("offersSignoff");
    });

    it("after a restart, the line leaves the answer to decide, and Send & sign off sends the findings again with it", async () => {
      const { id } = await asked({ signoff: true });
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(restarted.card(id).chat.at(-1)).toMatchObject({
        kind: "error",
        message: "The review wasn't finished: the hive stopped while the spec writer was applying it. Retry sends its " +
          "findings again.",
        actions: ["retry"],
      });
      const item = pendingOf(restarted, id);
      expect(item).toMatchObject({ offersSignoff: true });
      expect(restarted.card(id).spec).toMatchObject({ review: "unfinished", signoffAfterReview: true });

      const turns = runner.turns.length;
      restarted.answer(item.id, { answers, signoff: true });
      expect(runner.turns).toHaveLength(turns + 1);
      const resumed = runner.last;
      expect(resumed.request.role.name).toBe("spec-writer");
      expect(resumed.request.message).toBe(
        `${findingsMessage([fix, decision], { signoff: true })}\n\n${answerAsMessage(item.questions, answers)}`,
      );
      await resumed.end();
      await waitFor(() => restarted.card(id).lane === "plan" && runner.last.request.role.name === "planner");
      expect(notesIn(restarted.card(id).pastChats.spec).at(-1)).toBe(AFTER_ANSWERS);
      restarted.close();
    });

    it("after a restart, Send sends your answers alone and leaves Sign off to you", async () => {
      const { id } = await asked({ signoff: true });
      const restarted = newHive();
      restarted.recoverAfterRestart();
      const item = pendingOf(restarted, id);
      restarted.answer(item.id, { answers });
      const resumed = runner.last;
      expect(resumed.request.message).toBe(answerAsMessage(item.questions, answers));
      expect(notesIn(restarted.card(id).chat).at(-1)).toBe(SEND_NOTE);
      expect(restarted.card(id).spec).toMatchObject({ signoffAfterReview: false });
      await resumed.end();
      expect(restarted.card(id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(turnsOf("planner")).toHaveLength(0);
      restarted.close();
    });

    it("sends spec.updated when only signoffAfterAnswers flips, and a new review writes it false", async () => {
      const { id, path, writer, decided, item } = await asked({ signoff: true });
      events.length = 0;
      hive.answer(item.id, { answers, signoff: true });
      await decided;
      expect(events).toContainEqual(expect.objectContaining({
        type: "spec.updated",
        spec: expect.objectContaining({ review: "applying", signoffAfterReview: true, signoffAfterAnswers: true }),
      }));
      // The sign-off fails, so the card stays in Spec with the flag left over.
      failSpecCommit = true;
      await writer.end();
      await waitFor(() => hive.card(id).chat.at(-1)?.kind === "error");
      expect(db.getCard(id)).toMatchObject({ lane: "spec", signoffAfterReview: false, signoffAfterAnswers: true });
      writeFileSync(path, "# Printer font size\n\nEdited after the review.\n");
      await hive.reviewFromPage(id);
      expect(hive.card(id).spec).toMatchObject({ review: "running", signoffAfterReview: false, signoffAfterAnswers: false });
    });
  });

  describe("findingsMessage", () => {
    it("asks for every decision in one AskUserQuestion call, with or without a sign-off request", () => {
      const bullet = "- Put every finding marked decision to the person in one AskUserQuestion call, offering the options " +
        "listed, so the review asks them once. A call holds up to four questions: only with more decisions, ask the " +
        "rest in a second call. A decision the person already settled in this chat is noted in one line, not asked again.";
      const plain = findingsMessage([fix, decision]);
      const withSignoff = findingsMessage([fix, decision], { signoff: true });
      expect(plain).toContain(bullet);
      expect(withSignoff).toContain(bullet);
      expect(withSignoff).toContain(SIGNOFF_LINE);
      expect(withoutSignoffLine(withSignoff)).toBe(plain);
      expect(withoutSignoffLine(plain)).toBe(plain);
    });
  });

  describe("the planner", () => {
    async function inPlan() {
      const s = await specWritten();
      hive.review(s.id);
      await reviewer().end(report([]));
      await hive.signoff(s.id);
      return { ...s, planner: runner.last };
    }

    it("stores a done plan and moves the card to Build", async () => {
      const { id, planner } = await inPlan();
      planner.handlers.onTextBlock("Reading the spec.");
      // Main came in first: the planner reads the latest main (docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md).
      expect(hive.card(id).chat.map((c) => c.kind === "message" && [c.from, c.text])).toEqual([
        ["hive", "Main was already in."], ["planner", "Reading the spec."],
      ]);
      await planner.end({ kind: "ok", report: plan });
      const card = hive.card(id);
      expect(card.lane).toBe("build");
      expect(card.plan?.steps[0]?.title).toBe("Add the setting");
      expect(events.some((e) => e.type === "plan.updated")).toBe(true);
      // Build starts by itself: the developer's first turn (docs/specs/2026-11-26-build-lane-developer.md).
      await waitFor(() => runner.last.request.role.name === "developer");
    });

    it("keeps a blocked plan in Plan with Retry and Back to Spec, which needs a new review and sign-off", async () => {
      const { id, planner, path } = await inPlan();
      await planner.end({ kind: "ok", report: { ...plan, status: "blocked", blockedReason: "The spec contradicts the code." } });
      expect(hive.card(id).lane).toBe("plan");
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry", "back-to-spec"] });

      await hive.backToSpec(id);
      expect(hive.card(id).lane).toBe("spec");
      expect(hive.card(id).spec!.review).not.toBe("fresh");
      const writer = runner.last;
      expect(writer.request.message).toContain("The spec contradicts the code.");
      writeFileSync(path, "# Printer font size\n\nRevised.\n");
      await writer.end();

      hive.review(id);
      await reviewer().end(report([]));
      await hive.signoff(id);
      expect(runner.last.request.message).toMatch(/revised and signed off again/);
      expect(runner.last.request.sessionId).toBe(planner.request.sessionId);
    });

    it("lets a missing plan be retried", async () => {
      const { id, planner } = await inPlan();
      await planner.end({ kind: "ok" });
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "error", message: "The planner didn't return a plan." });
      await hive.retry(id);
      expect(runner.last).not.toBe(planner);
      expect(runner.last.request.sessionId).toBe(planner.request.sessionId);
    });

    // docs/changelog/2026-12-10-prompt-blocked-by-a-hook.md: Retry sends the same message, so Back to Spec stays.
    it("says a hook blocked the planner's message, with Retry and Back to Spec", async () => {
      const { id, planner } = await inPlan();
      await planner.end({ kind: "error", message: "A UserPromptSubmit hook blocked the message: Secret", blockedByHook: "Secret" });
      expect(hive.card(id).chat.at(-1)).toMatchObject({
        kind: "error", message: "A UserPromptSubmit hook blocked the message to the planner, so the planner never started: Secret.",
        actions: ["retry", "back-to-spec"],
      });
    });

    // docs/changelog/2026-12-05-amendment-with-nothing-to-build.md: only an amendment can have nothing left to build.
    it("stops a fresh spec's plan with no steps, with Retry and Back to Spec", async () => {
      const { id, planner } = await inPlan();
      const empty = { status: "done", blockedReason: null, missing: null, waitsFor: null, steps: [], chunks: [], tests: [] };
      await planner.end({ kind: "ok", report: empty });
      expect(hive.card(id)).toMatchObject({ lane: "plan" });
      expect(hive.card(id).chat.at(-1)).toMatchObject({
        kind: "error", message: "The planner returned a plan with no steps.", actions: ["retry", "back-to-spec"],
      });
    });
  });

  describe("after a restart", () => {
    it("offers Review again for a review cut off by a restart", async () => {
      const { id } = await specWritten();
      hive.review(id);
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(restarted.card(id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["review"] });
      restarted.close();
    });

    it("resumes a cut-off planner turn", async () => {
      const s = await specWritten();
      hive.review(s.id);
      await reviewer().end(report([]));
      await hive.signoff(s.id);
      runner.last.handlers.onSessionCreated();
      const before = runner.turns.length;
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(runner.turns.length).toBe(before + 1);
      expect(runner.last.request.resume).toBe(true);
      expect(runner.last.request.message).toMatch(/cut off when the hive stopped/);
      restarted.close();
    });

    it("starts even when the planner can't restart, and offers Retry", async () => {
      const s = await specWritten();
      hive.review(s.id);
      await reviewer().end(report([]));
      await hive.signoff(s.id);
      rmSync(join(format.dir, "format.md"));
      const restarted = newHive();
      expect(() => restarted.recoverAfterRestart()).not.toThrow();
      expect(restarted.card(s.id)).toMatchObject({ state: "needs-you", turnRunning: false });
      expect(restarted.card(s.id).chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });
      restarted.close();
    });

    it("turns a Spec card left ▶ working with a fresh review and nothing to sign it off ● needs you", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([]));
      db.updateCard(id, { state: "working" }); // as if a hand-off was cut off, with no request and no amendment
      const restarted = newHive();
      restarted.recoverAfterRestart();
      await new Promise((resolve) => setTimeout(resolve, 300)); // room for a sign-off's git commit, had one started
      const card = restarted.card(id);
      expect(card).toMatchObject({ lane: "spec", state: "needs-you", spec: { review: "fresh" } });
      expect(card.chat.some((c) => c.kind === "error")).toBe(false);
      expect(runner.turns.some((t) => t.request.role.name === "planner")).toBe(false);
      restarted.close();
    });

    it("leaves a cut-off review turn unfinished, with Retry", async () => {
      const { id } = await specWritten();
      hive.review(id);
      await reviewer().end(report([fix]));
      const restarted = newHive();
      restarted.recoverAfterRestart();
      const card = restarted.card(id);
      expect(card.spec!.review).toBe("unfinished");
      expect(card.chat.at(-1)).toMatchObject({ kind: "error", actions: ["retry"] });
      restarted.close();
    });
  });
});

describe("the database", () => {
  it("adds the new card columns to a database from the first slice, and keeps old chat in Refine", () => {
    const dir = mkdtempSync(join(tmpdir(), "hive-db-"));
    const path = join(dir, "hive.db");
    const old = new Database(path);
    old.exec(`CREATE TABLE cards (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL,
      idea_text TEXT NOT NULL, lane TEXT NOT NULL, state TEXT NOT NULL, branch TEXT, worktree_path TEXT, brief TEXT,
      move_error TEXT, created_at TEXT NOT NULL);
      CREATE TABLE events (id TEXT PRIMARY KEY, card_id TEXT NOT NULL, at TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
      INSERT INTO cards VALUES ('c1', 'p1', 'T', 'idea', 'refine', 'needs-you', NULL, NULL, NULL, NULL, '2026-01-01');
      INSERT INTO events VALUES ('e1', 'c1', '2026-01-01', 'chat', '{"from":"you","text":"hi"}');
      INSERT INTO events VALUES ('e2', 'c1', '2026-01-02', 'error', '{"message":"boom","retryable":true}');`);
    old.close();
    const db = new HiveDb(path);
    expect(db.getCard("c1")).toMatchObject({
      specPath: null, reviewedSpecHash: null, reviewApplying: false, signoffAfterReview: false, signoffAfterAnswers: false,
      plan: null,
    });
    // The idea title column arrives too, and an old card takes its title from the first sentence of its text.
    expect(db.getCard("c1")!.ideaTitle).toBe("idea");
    db.db.exec("UPDATE cards SET idea_title = NULL, idea_text = 'First one. Second one.'");
    const again = new HiveDb(path);
    expect(again.db.prepare("SELECT idea_title FROM cards").get()).toEqual({ idea_title: "First one." });
    again.close();
    expect(db.chatFor("c1", "refine")).toMatchObject([
      { kind: "message", text: "hi" },
      { kind: "error", actions: ["retry"] },
    ]);
    expect(db.chatFor("c1", "spec")).toEqual([]);
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

