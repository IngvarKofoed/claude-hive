// Make it phases: the second kind of a chat's draft, and Hive.createPhases
// (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Make it phases).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { PHASES_DRAFT_SCHEMA } from "./spec/reports";
import { FakeProbe, FakeRunner, makeRepo, waitFor, type TempRepo } from "./testing";

const INSTRUCTIONS: Record<string, string> = {
  "project-chat": "Be the project's chat.",
  "idea-draft": "Draft one idea from this chat.",
  "phases-draft": "List the phases this chat settled.",
  "product-owner": "Be a product owner.",
};
const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: INSTRUCTIONS[name] ?? "" });

const PHASES = [
  { title: "Printer settings", text: "Add a settings page." },
  { title: "Font size", text: "Make the font adjustable." },
  { title: "Presets", text: "Save a size as a preset." },
];

describe("Make it phases", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let chats: ProjectChats;
  let hive: Hive;
  let repo: TempRepo;
  let projectId: string;

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    const hub = new EventHub();
    runner = new FakeRunner();
    chats = new ProjectChats({ db, hub, runner, role, log: () => {} });
    hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: "/nonexistent", chats });
    repo = makeRepo();
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    repo.cleanup();
    db.close();
  });

  async function chatWithReply() {
    const { id } = chats.create(projectId, "Plan the printer font work in phases, please.");
    const turn = runner.last;
    turn.handlers.onSessionCreated();
    turn.handlers.onTextBlock("Three phases: settings, font, presets.");
    await turn.end();
    return id;
  }

  /** A chat whose phases draft came back ready. */
  async function readyChat(phases = PHASES) {
    const chatId = await chatWithReply();
    chats.draft(chatId, "phases");
    await runner.last.end({ kind: "ok", report: { status: "done", reason: null, phases } });
    return chatId;
  }

  const draftOf = (chatId: string) => chats.detail(chatId).draft;
  const notes = (chatId: string) =>
    chats.detail(chatId).chat.flatMap((item) => (item.kind === "message" && item.from === "hive" ? [item.text] : []));
  const ideas = () => db.listCards().sort((a, b) => PHASES.findIndex((p) => p.title === a.title) - PHASES.findIndex((p) => p.title === b.title));

  describe("the draft turn", () => {
    it("sends phases-draft's instructions and schema, and says what's already made", async () => {
      const chatId = await chatWithReply();
      chats.draft(chatId, "phases");
      const turn = runner.last;
      expect(turn.request.outputFormat).toBe(PHASES_DRAFT_SCHEMA);
      expect(turn.request.message).toContain("List the phases this chat settled.");
      expect(turn.request.message).toContain("Ideas already made from this chat:\n- (none)");
      expect(draftOf(chatId)).toEqual({ status: "drafting", kind: "phases", title: "", text: "", reason: "", phases: [] });
      await turn.end({ kind: "ok", report: { status: "done", reason: null, phases: PHASES } });
    });

    it("turns a done report into a ready draft with the phases in order", async () => {
      const chatId = await readyChat();
      expect(draftOf(chatId)).toEqual({ status: "ready", kind: "phases", title: "", text: "", reason: "", phases: PHASES });
    });

    it("turns a blocked report into a failed draft with its reason", async () => {
      const chatId = await chatWithReply();
      chats.draft(chatId, "phases");
      await runner.last.end({ kind: "ok", report: { status: "blocked", reason: "No phases were settled.", phases: [] } });
      expect(draftOf(chatId)).toMatchObject({ status: "failed", kind: "phases", reason: "No phases were settled.", phases: [] });
    });

    it("refuses a message while it drafts, with the phases' words, and Make it an idea while one is open", async () => {
      const chatId = await chatWithReply();
      chats.draft(chatId, "phases");
      expect(() => chats.send(chatId, "Wait!")).toThrow(expect.objectContaining({ status: 409, message: "Claude is drafting the phases" }));
      await runner.last.end({ kind: "ok", report: { status: "done", reason: null, phases: PHASES } });
      expect(() => chats.draft(chatId)).toThrow(expect.objectContaining({ status: 409, message: "Add or cancel the phases first" }));
      expect(() => chats.draft(chatId, "phases")).toThrow(expect.objectContaining({ status: 409 }));
    });

    it("keeps the kind when a restart cuts the draft off", async () => {
      const chatId = await chatWithReply();
      chats.draft(chatId, "phases");
      chats.recoverAfterRestart();
      expect(draftOf(chatId)).toMatchObject({
        status: "failed", kind: "phases", reason: "The hive stopped while drafting. Press Make it phases again.",
      });
    });
  });

  describe("createPhases", () => {
    it("adds every phase in order in one go, each waiting for the one before, and closes the draft", async () => {
      const chatId = await readyChat();
      const answer = await hive.createPhases(chatId, { phases: PHASES });
      expect(answer.cards.map((c) => c.title)).toEqual(PHASES.map((p) => p.title));
      const [a, b, c] = ideas();
      expect([a!.waitsFor, b!.waitsFor, c!.waitsFor]).toEqual([null, a!.id, b!.id]);
      expect(a).toMatchObject({ lane: "ideas", ideaText: "Add a settings page.", chatId });
      expect(draftOf(chatId)).toBeNull();
      // Each phase carries its own copy of the chat.
      for (const card of [a!, b!, c!]) expect(hive.card(card.id).chat.filter((i) => i.kind === "message")).not.toHaveLength(0);
      expect(notes(chatId)).toEqual([
        "Made phase 1 of 3: Printer settings.", "Made phase 2 of 3: Font size.", "Made phase 3 of 3: Presets.",
      ]);
    });

    it("makes phase 1 wait for waitsFor", async () => {
      const chatId = await readyChat();
      const earlier = hive.createCard(projectId, "Earlier", "Build first.");
      await hive.createPhases(chatId, { phases: PHASES, waitsFor: earlier.id });
      expect(ideas().find((c) => c.title === "Printer settings")!.waitsFor).toBe(earlier.id);
    });

    it("inserts nothing for an invalid phase or an empty list, or a bad pick", async () => {
      const chatId = await readyChat();
      const reject = async (body: Parameters<Hive["createPhases"]>[1], status: number, message?: string) => {
        await expect(hive.createPhases(chatId, body)).rejects.toMatchObject({ status, ...(message ? { message } : {}) });
        expect(db.listCards()).toHaveLength(0);
        expect(draftOf(chatId)?.status).toBe("ready");
      };
      await reject({ phases: [] }, 400);
      await reject({ phases: [PHASES[0]!, { title: "  ", text: "x" }] }, 400, "Give the idea a title first.");
      await reject({ phases: [PHASES[0]!, { title: "Two", text: "" }] }, 400, "Type an idea first.");
      await reject({ phases: PHASES, waitsFor: "nope" }, 409, "That card is gone.");
    });

    it("refuses start together with waitsFor before anything is added", async () => {
      const chatId = await readyChat();
      const earlier = hive.createCard(projectId, "Earlier", "Build first.");
      await expect(hive.createPhases(chatId, { phases: PHASES, waitsFor: earlier.id, start: true })).rejects.toMatchObject({
        status: 409, message: "Start waits until “Earlier” is on main.",
      });
      expect(db.listCards().map((c) => c.title)).toEqual(["Earlier"]);
    });

    it("refuses while the chat's form waits on a card", async () => {
      const chatId = await readyChat();
      db.updateChat(chatId, { draft: { status: "start-failed", kind: "idea", title: "x", text: "y", reason: "", cardId: "c", phases: [] } });
      await expect(hive.createPhases(chatId, { phases: PHASES })).rejects.toMatchObject({ status: 409 });
      expect(db.listCards()).toHaveLength(0);
    });

    it("Add & start starts phase 1 only", async () => {
      const chatId = await readyChat();
      const answer = await hive.createPhases(chatId, { phases: PHASES, start: true });
      expect(answer.cards.map((c) => c.lane)).toEqual(["refine", "ideas", "ideas"]);
      expect(draftOf(chatId)).toBeNull();
      expect(notes(chatId)).toEqual([
        "Made phase 1 of 3 and started it: Printer settings.", "Made phase 2 of 3: Font size.", "Made phase 3 of 3: Presets.",
      ]);
      await waitFor(() => hive.card(answer.cards[0]!.id).setup?.status === "done");
    });

    it("leaves the start-failed draft with the reason when the start fails", async () => {
      const chatId = await readyChat();
      repo.git("branch", "-m", "main", "trunk");
      const answer = await hive.createPhases(chatId, { phases: PHASES, start: true });
      const first = answer.cards[0]!;
      expect(first.lane).toBe("ideas");
      expect(first.moveError).toBeTruthy();
      expect(draftOf(chatId)).toEqual({
        status: "start-failed", kind: "idea", title: "Printer settings", text: "Add a settings page.", reason: first.moveError,
        cardId: first.id, phases: [],
      });
      expect(notes(chatId)[0]).toBe("Made phase 1 of 3: Printer settings.");
      expect(db.listCards()).toHaveLength(3);
    });
  });
});
