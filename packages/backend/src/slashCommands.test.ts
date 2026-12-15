// A command typed in a card's chat (docs/specs/2026-12-14-commands-in-all-chats.md, A command as a message): refused
// before anything is written, never pushed into a running turn, run as a turn of its own, leaving an open question open
// and the lane's ready or waiting as it was. Driven through a fake runner on a throwaway repo.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COMMAND_WITHOUT_IMAGES } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import type { Role } from "./sessions/types";
import { LimitHold } from "./usage/limitHold";
import { FakeProbe, FakeRunner, makeRepo, makeSpecFormat, settle, tempImageStore, TINY_PNG, waitFor, type TempRepo } from "./testing";
import type { ImageStore } from "./images/store";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };
const questions = [
  { question: "Per printer or all?", header: "Scope", multiSelect: false,
    options: [{ label: "Per printer", description: "" }, { label: "All", description: "" }] },
];

describe("a command in a card's chat", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hub: EventHub;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let limit: LimitHold;
  let images: ImageStore;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = () =>
    new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-14", limit, images,
    });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    hub = new EventHub();
    format = makeSpecFormat();
    repo = makeRepo();
    limit = new LimitHold({ db });
    images = tempImageStore(db);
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
  const messages = (id: string) =>
    hive.card(id).chat.flatMap((c) => (c.kind === "message" ? [[c.from, c.text] as const] : []));
  const refusal = (f: () => unknown) => {
    try {
      f();
    } catch (error) {
      return { status: (error as { status?: number }).status, message: (error as Error).message };
    }
    throw new Error("Not refused");
  };

  /** A card in Refine, its product owner's first turn running. */
  async function inRefine() {
    await hive.addProject(repo.root);
    const card = hive.createCard(hive.board().projects[0]!.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    po.handlers.onSessionCreated();
    return { id: card.id, po };
  }

  /** A card in Spec with a spec on disk, its spec writer's first turn ended. */
  async function inSpec() {
    const { id, po } = await inRefine();
    await po.request.hiveTools!.writeBrief!(brief);
    await po.end();
    await hive.good(id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    return { id, writerId: writer.request.sessionId };
  }

  /** A spec writer turn started by the hive, as an amendment's or a review's own turn is. */
  const hiveTurn = (id: string, sessionId: string) =>
    (hive as unknown as { startTurn(c: string, s: string, m: string): void }).startTurn(id, sessionId, "The hive's message.");

  const image = () => images.add(TINY_PNG).id;

  describe("a turn of its own", () => {
    it("isn't pushed into the running turn, starts one of its own when it ends, and words after it run next", async () => {
      const { id, po } = await inRefine();
      hive.sendMessage(id, "/context");
      hive.sendMessage(id, "And the margins?");
      hive.sendMessage(id, "Both sides.");
      expect(po.pushed).toEqual([]);
      expect(messages(id).slice(-3)).toEqual([["you", "/context"], ["you", "And the margins?"], ["you", "Both sides."]]);
      await po.end();
      expect(runner.turns).toHaveLength(2);
      expect(runner.last.request.message).toBe("/context");
      expect(runner.last.request.sessionId).toBe(po.request.sessionId);
      await runner.last.end();
      expect(runner.turns).toHaveLength(3);
      expect(runner.last.request.message).toBe("And the margins?\n\nBoth sides.");
    });

    it("still pushes words into a running turn when no command waits", async () => {
      const { id, po } = await inRefine();
      hive.sendMessage(id, "And the margins?");
      expect(po.pushed).toEqual(["And the margins?"]);
    });

    it("runs words queued before a command first, then the command alone", async () => {
      const { id, po } = await inRefine();
      po.inputEnded = true; // the turn is ending: words wait for it too
      hive.sendMessage(id, "One more thing.");
      hive.sendMessage(id, "/compact");
      await po.end();
      expect(runner.last.request.message).toBe("One more thing.");
      await runner.last.end();
      expect(runner.last.request.message).toBe("/compact");
    });

    it("starts a turn at once when nothing runs", async () => {
      const { id, po } = await inRefine();
      await po.end();
      hive.sendMessage(id, "  /context");
      expect(runner.turns).toHaveLength(2);
      expect(runner.last.request.message).toBe("/context");
    });
  });

  describe("a command partway through is words", () => {
    it("is stored and sent as typed, joins the running turn as a push, and clears ready", async () => {
      const { id, po } = await inRefine();
      hive.sendMessage(id, "please run /context");
      expect(messages(id).at(-1)).toEqual(["you", "please run /context"]);
      expect(po.pushed).toEqual(["please run /context"]);
      expect(runner.turns).toHaveLength(1);
      await po.request.hiveTools!.setStatus!({ status: "ready" });
      await po.end();
      hive.sendMessage(id, "again, with /context");
      expect(hive.card(id).turnStatus).toBeNull();
    });

    it("doesn't refuse a /hive: action typed out partway through", async () => {
      const { id, po } = await inRefine();
      hive.sendMessage(id, "Looks good /hive:good");
      expect(messages(id).at(-1)).toEqual(["you", "Looks good /hive:good"]);
      expect(po.pushed).toEqual(["Looks good /hive:good"]);
    });
  });

  describe("refusals, before anything is written", () => {
    it("refuses /hive:, a refused command and its alias, and a command with images", async () => {
      const { id, po } = await inRefine();
      await po.end();
      const before = messages(id).length;
      expect(refusal(() => hive.sendMessage(id, "/hive:good"))).toEqual({
        status: 400, message: "/hive:good is one of the hive's actions: pick it from the list / opens.",
      });
      expect(refusal(() => hive.sendMessage(id, "/clear"))).toEqual({
        status: 400, message: "/clear would end the product owner's session, which the card keeps for the whole lane.",
      });
      expect(refusal(() => hive.sendMessage(id, "/reset now"))).toEqual({
        status: 400, message: "/reset would end the product owner's session, which the card keeps for the whole lane.",
      });
      const imageId = image();
      expect(refusal(() => hive.sendMessage(id, `/context\n\n[[image:${imageId}]]`))).toEqual({
        status: 400, message: COMMAND_WITHOUT_IMAGES,
      });
      expect(messages(id)).toHaveLength(before);
      expect(runner.turns).toHaveLength(1);
      // The image is still unclaimed: the refused message took nothing.
      expect(db.getImage(imageId)?.owner).toBeNull();
    });

    it("refuses a command while the amendment's own turn runs, and leaves the amendment yours to take over", async () => {
      const { id, writerId } = await inSpec();
      const amendment = db.insertAmendment({ id: "a1", cardId: id, words: "Make it 32.", points: [], base: "HEAD" });
      db.updateCard(id, { amendment: amendment.id });
      hiveTurn(id, writerId);
      const before = messages(id).length;
      expect(refusal(() => hive.sendMessage(id, "/compact"))).toEqual({
        status: 409, message: "Wait for the spec writer to finish the amendment, then run /compact.",
      });
      expect(db.getAmendment(amendment.id)!.takenOver).toBe(false);
      expect(messages(id)).toHaveLength(before);
    });

    it("refuses a command while a review is applied", async () => {
      const { id, writerId } = await inSpec();
      db.updateCard(id, { reviewApplying: true });
      hiveTurn(id, writerId);
      const before = messages(id).length;
      expect(refusal(() => hive.sendMessage(id, "/compact"))).toEqual({
        status: 409, message: "Wait for the spec writer to finish applying the review, then run /compact.",
      });
      expect(messages(id)).toHaveLength(before);
    });

    it("refuses a command while a retry waits for the plan's limit", async () => {
      const { id, po } = await inRefine();
      await po.end();
      limit.hit({ type: "five_hour", resetsAt: new Date(Date.now() + 3_600_000).toISOString(), cardId: id, quiet: true });
      db.updateSession(po.request.sessionId, { retryOnLift: new Date().toISOString() });
      const before = messages(id).length;
      expect(refusal(() => hive.sendMessage(id, "/usage"))).toEqual({
        status: 409, message: "The 5-hour limit holds, and the product owner carries on when it lifts. Run /usage after that.",
      });
      expect(messages(id)).toHaveLength(before);
      // Words still join the held message, as before.
      hive.sendMessage(id, "Also this.");
      expect(db.getSession(po.request.sessionId)!.lastMessage).toContain("Also this.");
    });

    it("lets words that merely start with a path through", async () => {
      const { id, po } = await inRefine();
      await po.end();
      hive.sendMessage(id, "/Users/me/notes.md has the list");
      expect(runner.last.request.message).toBe("/Users/me/notes.md has the list");
    });
  });

  describe("with a question open", () => {
    async function asked() {
      const r = await inRefine();
      const decision = r.po.handlers.canUseTool("AskUserQuestion", { questions }, new AbortController().signal);
      await settle();
      return { ...r, decision, pendingId: hive.card(r.id).pending!.id };
    }

    for (const via of ["the reply box", "Chat about this"] as const) {
      it(`keeps the question open for a command from ${via}, and runs it once the answered turn ends`, async () => {
        const { id, po, decision, pendingId } = await asked();
        if (via === "the reply box") hive.sendMessage(id, "/context");
        else hive.answer(pendingId, { chat: "/context" });
        const card = hive.card(id);
        expect(card.pending?.id).toBe(pendingId);
        expect(card.state).toBe("needs-you");
        expect(messages(id).at(-1)).toEqual(["you", "/context"]);
        expect(messages(id).some(([, text]) => text.startsWith("Not answered"))).toBe(false);
        expect(po.pushed).toEqual([]);
        expect(db.getPending(pendingId)!.answered).toBe(false);

        hive.answer(pendingId, { answers: { "Per printer or all?": "Per printer" } });
        await expect(decision).resolves.toMatchObject({ behavior: "allow" });
        expect(runner.turns).toHaveLength(1);
        await po.end();
        expect(runner.turns).toHaveLength(2);
        expect(runner.last.request.message).toBe("/context");
      });
    }

    it("refuses a command through Chat about this on a planner's question", async () => {
      const { id, writerId } = await inSpec();
      void writerId;
      hive.review(id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await hive.signoff(id);
      const planner = lastOf("planner");
      void planner.handlers.canUseTool("AskUserQuestion", { questions }, new AbortController().signal);
      await settle();
      const pendingId = hive.card(id).pending!.id;
      expect(refusal(() => hive.answer(pendingId, { chat: "/context" }))).toEqual({
        status: 409, message: "The planner has to finish its turn with a report: chat in words, or answer.",
      });
      expect(hive.card(id).pending?.id).toBe(pendingId);
      expect(planner.pushed).toEqual([]);
    });

    it("starts a turn at once when the turn that asked is gone, and the question still waits", async () => {
      const { id, po, pendingId } = await asked();
      const restarted = newHive();
      restarted.recoverAfterRestart();
      restarted.answer(pendingId, { chat: "/context" });
      expect(runner.turns).toHaveLength(2);
      expect(runner.last.request).toMatchObject({ sessionId: po.request.sessionId, message: "/context" });
      await runner.last.end();
      expect(restarted.card(id).pending?.id).toBe(pendingId);
      expect(restarted.card(id).state).toBe("needs-you");
      restarted.close();
    });
  });

  describe("ready or waiting", () => {
    it("keeps the lane's ready through a command turn that ends cleanly", async () => {
      const { id, po } = await inRefine();
      await po.request.hiveTools!.setStatus!({ status: "ready" });
      await po.end();
      expect(hive.card(id).turnStatus).toMatchObject({ status: "ready" });
      hive.sendMessage(id, "/context");
      expect(runner.turns).toHaveLength(2);
      expect(hive.card(id).turnStatus).toMatchObject({ status: "ready" });
      runner.last.handlers.onTextBlock("Context usage: 12%");
      await runner.last.end();
      expect(hive.card(id).turnStatus).toMatchObject({ status: "ready" });
      expect(messages(id).at(-1)).toEqual(["product-owner", "Context usage: 12%"]);
    });

    it("lets a set_status during the command turn replace it", async () => {
      const { id, po } = await inRefine();
      await po.request.hiveTools!.setStatus!({ status: "ready" });
      await po.end();
      hive.sendMessage(id, "/review-brief");
      await runner.last.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "Per printer or all" });
      await runner.last.end();
      expect(hive.card(id).turnStatus).toMatchObject({ status: "waiting", waitingFor: "Per printer or all" });
    });

    it("clears it when the command turn fails or is stopped", async () => {
      const { id, po } = await inRefine();
      await po.request.hiveTools!.setStatus!({ status: "ready" });
      await po.end();
      hive.sendMessage(id, "/context");
      await runner.last.end({ kind: "error", message: "boom" });
      expect(hive.card(id).turnStatus).toBeNull();

      hive.sendMessage(id, "Say it again.");
      await runner.last.request.hiveTools!.setStatus!({ status: "ready" });
      await runner.last.end();
      hive.sendMessage(id, "/context");
      await hive.stop(id);
      await settle();
      expect(hive.card(id).turnStatus).toBeNull();
    });

    it("clears it for words, as before", async () => {
      const { id, po } = await inRefine();
      await po.request.hiveTools!.setStatus!({ status: "ready" });
      await po.end();
      hive.sendMessage(id, "One more thing.");
      expect(hive.card(id).turnStatus).toBeNull();
    });
  });

  describe("/hive:list and /hive:read are words", () => {
    // docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md, The two words.
    const plan = {
      status: "done", blockedReason: null,
      steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
      chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }],
      tests: ["clamps to 8–48"],
    };
    const built = { status: "done", blockedReason: null, summary: "Added it.", departures: [], issues: [], decisions: [] };

    it("in Refine, is stored and sent as typed, joins a running turn, and clears ready or waiting", async () => {
      const { id, po } = await inRefine();
      await po.request.hiveTools!.setStatus!({ status: "ready" });
      await po.end();
      expect(hive.card(id).turnStatus).toMatchObject({ status: "ready" });
      const text = "/hive:read abc123 what did it settle?";
      hive.sendMessage(id, text);
      expect(hive.card(id).turnStatus).toBeNull();
      expect(messages(id).at(-1)).toEqual(["you", text]);
      expect(runner.last.request.message).toBe(text);
      expect(db.getSession(po.request.sessionId)!.lastMessage).toBe(text);
      // A second one joins the running turn, as words do.
      hive.sendMessage(id, "/Hive:List and the rest?");
      expect(runner.last.pushed).toEqual(["/Hive:List and the rest?"]);
      expect(runner.turns).toHaveLength(2);
    });

    it("may carry an image", async () => {
      const { id, po } = await inRefine();
      await po.end();
      const imageId = image();
      const text = `/hive:read abc123 like this?\n\n[[image:${imageId}]]`;
      hive.sendMessage(id, text);
      expect(runner.last.request.message).toBe(text);
      expect(db.getImage(imageId)?.owner).not.toBeNull();
    });

    it("talks an open question over from the reply box, as words do", async () => {
      const { id, po } = await inRefine();
      const decision = po.handlers.canUseTool("AskUserQuestion", { questions }, new AbortController().signal);
      await settle();
      hive.sendMessage(id, "/hive:list first, please");
      await expect(decision).resolves.toMatchObject({ behavior: "deny" });
      expect(hive.card(id).pending).toBeNull();
    });

    /** A card whose `lane` turn (planner, developer or reviewer) has a question open. */
    async function askedIn(lane: "plan" | "build" | "check") {
      const { id } = await inSpec();
      hive.review(id);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await hive.signoff(id);
      let turn = lastOf("planner");
      turn.handlers.onSessionCreated();
      if (lane !== "plan") {
        await turn.end({ kind: "ok", report: plan });
        await waitFor(() => turnsOf("developer").length === 1);
        turn = lastOf("developer");
        turn.handlers.onSessionCreated();
      }
      if (lane === "check") {
        await turn.end({ kind: "ok", report: built });
        await waitFor(() => turnsOf("reviewer").length === 1);
        turn = lastOf("reviewer");
        turn.handlers.onSessionCreated();
      }
      expect(hive.card(id).lane).toBe(lane);
      const decision = turn.handlers.canUseTool("AskUserQuestion", { questions }, new AbortController().signal);
      await settle();
      return { id, turn, decision, pendingId: hive.card(id).pending!.id };
    }

    for (const lane of ["plan", "build", "check"] as const) {
      for (const text of ["/hive:list", "/hive:read abc123 what did it settle?"]) {
        it(`talks a question in ${lane} over through Chat about this: ${text}`, async () => {
          const { id, decision, pendingId } = await askedIn(lane);
          hive.answer(pendingId, { chat: text });
          const result = (await decision) as { behavior: string; message: string };
          expect(result.behavior).toBe("deny");
          expect(result.message).toContain(text);
          expect(db.getPending(pendingId)!.answered).toBe(true);
          expect(messages(id).at(-1)).toEqual(["you", text]);
        });
      }
    }

    it("leaves /clear and /hive:good refused, and /compact, through Chat about this in Build", async () => {
      const { id, turn, pendingId } = await askedIn("build");
      expect(refusal(() => hive.answer(pendingId, { chat: "/clear" }))).toMatchObject({ status: 400 });
      expect(refusal(() => hive.answer(pendingId, { chat: "/hive:good" }))).toEqual({
        status: 400, message: "/hive:good is one of the hive's actions: pick it from the list / opens.",
      });
      expect(refusal(() => hive.answer(pendingId, { chat: "/compact" }))).toEqual({
        status: 409, message: "The developer has to finish its turn with a report: chat in words, or answer.",
      });
      expect(hive.card(id).pending?.id).toBe(pendingId);
      expect(turn.pushed).toEqual([]);
    });

    it("takes Send back that starts with /hive:list as feedback, and still refuses /hive:accept", async () => {
      const { id } = await inSpec();
      db.updateCard(id, { lane: "tryit" });
      await expect(hive.feedback(id, { text: "/hive:accept" })).rejects.toMatchObject({ status: 400 });
      const writers = turnsOf("spec-writer").length;
      await hive.feedback(id, { text: "/hive:list It crashes when there are no printers." });
      expect(turnsOf("spec-writer")).toHaveLength(writers + 1);
      expect(lastOf("spec-writer").request.message).toContain("/hive:list It crashes when there are no printers.");
      expect(hive.card(id).sendBack?.text).toBe("/hive:list It crashes when there are no printers.");
    });
  });

  describe("otherwise a message", () => {
    it("takes an idle amendment over in Spec", async () => {
      const { id } = await inSpec();
      const amendment = db.insertAmendment({ id: "a1", cardId: id, words: "Make it 32.", points: [], base: "HEAD" });
      db.updateCard(id, { amendment: amendment.id });
      hive.sendMessage(id, "/context");
      expect(db.getAmendment(amendment.id)).toMatchObject({ takenOver: true, step: "spec" });
      expect(messages(id).slice(-2)).toEqual([
        ["hive", "You're in the chat, so Sign off is yours for Amendment 1."], ["you", "/context"],
      ]);
      expect(runner.last.request.message).toBe("/context");
    });

    it("is sent again by Retry after its turn failed", async () => {
      const { id, po } = await inRefine();
      await po.end();
      hive.sendMessage(id, "/context");
      await runner.last.end({ kind: "error", message: "boom" });
      hive.retry(id);
      expect(runner.last.request.message).toBe("/context");
    });

    it("refuses Send back whose text starts with /hive:", async () => {
      const { id, po } = await inRefine();
      await po.end();
      db.updateCard(id, { lane: "tryit" });
      await expect(hive.feedback(id, { text: "/hive:accept" })).rejects.toMatchObject({
        status: 400, message: "/hive:accept is one of the hive's actions: pick it from the list / opens.",
      });
    });
  });
});
