// Pasted images through the hive and the project chats (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md):
// claims, chat copies, the answer's follow-up and the places that say an image in words. Driven through the fake
// runner on a throwaway repo; the image store lives in a temporary folder.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fileMarker, joinImages, splitImages } from "@hive/shared";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { GONE, type ImageStore } from "./images/store";
import type { Role } from "./sessions/types";
import {
  FakeProbe, FakeRunner, makeRepo, makeSpecFormat, settle, tempImageStore, TINY_PNG, waitFor, type TempRepo,
} from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };
const questions = [
  { question: "Per printer or all?", header: "Scope", multiSelect: false,
    options: [{ label: "Per printer", description: "" }, { label: "All", description: "" }] },
];
const UNKNOWN = "0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f";
const signal = () => new AbortController().signal;
const markers = (text: string) => splitImages(text).ids;

describe("pasted images", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let images: ImageStore;
  let chats: ProjectChats;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let projectId: string;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    const hub = new EventHub();
    runner = new FakeRunner();
    images = tempImageStore(db);
    format = makeSpecFormat();
    chats = new ProjectChats({ db, hub, runner, role, log: () => {}, images });
    hive = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir, chats, images,
      today: () => "2026-12-14",
    });
    repo = makeRepo();
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const upload = () => images.add(TINY_PNG).id;
  const ownerOf = (id: string) => db.getImage(id)?.owner ?? null;
  const yourTexts = (cardId: string) =>
    hive.card(cardId).chat.flatMap((c) => (c.kind === "message" && c.from === "you" ? [c.text] : []));

  /** A card in Refine, its product owner's first turn running. */
  async function inRefine(text = "Make the printer font adjustable.") {
    const card = hive.createCard(projectId, "Font", text);
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const turn = runner.last;
    turn.handlers.onSessionCreated();
    return { id: card.id, turn };
  }

  /** Refine's brief and Good: the spec writer's first turn, running. */
  async function toSpec(id: string) {
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    await po.end();
    await hive.good(id, { skipMockup: true });
    return runner.last;
  }

  describe("claims", () => {
    it("starts Refine's next turn on a message of images alone, its marker in the message, the image the card's", async () => {
      const { id, turn } = await inRefine();
      await turn.end();
      const a = upload();
      hive.sendMessage(id, joinImages("", [a]));
      expect(runner.last).not.toBe(turn);
      expect(runner.last.request.message).toBe(`[[image:${a}]]`);
      expect(yourTexts(id).at(-1)).toBe(`[[image:${a}]]`);
      expect(ownerOf(a)).toEqual({ kind: "card", id });
    });

    it("carries an idea's sketch into the product owner's first message, and the spec writer's", async () => {
      const a = upload();
      const { id, turn } = await inRefine(joinImages("Like this sketch.", [a]));
      expect(ownerOf(a)).toEqual({ kind: "card", id });
      expect(turn.request.message).toContain(`[[image:${a}]]`);
      const writer = await toSpec(id);
      expect(writer.request.role.name).toBe("spec-writer");
      expect(writer.request.message).toContain(`[[image:${a}]]`);
    });

    it("refuses words that name another owner's image or an unknown one, and stores nothing", async () => {
      const a = upload();
      const { id: chatId } = chats.create(projectId, joinImages("Look", [a]));
      expect(ownerOf(a)).toEqual({ kind: "chat", id: chatId });
      const cards = hive.board().cards.length;
      for (const text of [joinImages("Mine now", [a]), joinImages("", [UNKNOWN])]) {
        expect(() => hive.createCard(projectId, "Steal", text)).toThrow(expect.objectContaining({ status: 400, message: GONE }));
      }
      expect(hive.board().cards).toHaveLength(cards);
      // A pending image in the same refused text stays pending.
      const b = upload();
      expect(() => hive.createCard(projectId, "Both", joinImages("", [b, UNKNOWN]))).toThrow(GONE);
      expect(ownerOf(b)).toBeNull();

      const chatTurns = runner.turns.length;
      const before = chats.detail(chatId).chat.length;
      expect(() => chats.send(chatId, joinImages("", [UNKNOWN]))).toThrow(GONE);
      expect(() => chats.create(projectId, joinImages("", [UNKNOWN]))).toThrow(GONE);
      expect(chats.detail(chatId).chat).toHaveLength(before);
      expect(chats.list(projectId).chats).toHaveLength(1);
      expect(runner.turns).toHaveLength(chatTurns);
    });

    it("lets an Edit keep the idea's own images, add a pending one, and refuse another card's", async () => {
      const a = upload();
      const card = hive.createCard(projectId, "Sketch", joinImages("One", [a]));
      const b = upload();
      hive.updateIdea(card.id, { title: "Sketch", text: joinImages("Two", [a, b]) });
      expect(ownerOf(b)).toEqual({ kind: "card", id: card.id });
      const other = hive.createCard(projectId, "Other", joinImages("", [upload()]));
      const theirs = markers(db.getCard(other.id)!.ideaText)[0]!;
      expect(() => hive.updateIdea(card.id, { title: "Sketch", text: joinImages("Three", [theirs]) })).toThrow(GONE);
      expect(db.getCard(card.id)!.ideaText).toBe(joinImages("Two", [a, b]));
      // An image the edit drops stays with the card.
      hive.updateIdea(card.id, { title: "Sketch", text: "No images now" });
      expect(images.read(a)).not.toBeNull();
    });
  });

  describe("Send back", () => {
    it("keeps the screenshot in Card.feedback, and the hive's note says it in words", async () => {
      // Straight to Build: Back to Build after a failed pick sends the stored words, as Send back to Build does.
      const { id, turn } = await inRefine();
      await turn.end();
      db.updateCard(id, { lane: "tryit" });
      const a = upload();
      await hive.feedback(id, { text: joinImages("It crashes here.", [a]), lane: "build" });
      expect(ownerOf(a)).toEqual({ kind: "card", id });
      expect(db.getCard(id)!.feedback).toBe(joinImages("It crashes here.", [a]));
      // The hive's own note quotes the words with the image as "(image)", never the marker.
      await waitFor(() => hive.card(id).chat.some((c) => c.kind === "message" && c.text.startsWith("Sent back from Try it")));
      const note = hive.card(id).chat.find((c) => c.kind === "message" && c.text.startsWith("Sent back from Try it"));
      expect(note).toMatchObject({ text: "Sent back from Try it: It crashes here.\n\n(image)" });
    });

    it("refuses feedback with an image that isn't there, and leaves the card in Try it", async () => {
      const { id, turn } = await inRefine();
      await turn.end();
      db.updateCard(id, { lane: "tryit" });
      await expect(hive.feedback(id, { text: joinImages("", [UNKNOWN]), lane: "build" })).rejects.toMatchObject({ status: 400 });
      expect(db.getCard(id)).toMatchObject({ lane: "tryit", feedback: null });
    });
  });

  describe("chat copies", () => {
    async function chatWithImage() {
      const a = upload();
      const { id: chatId } = chats.create(projectId, joinImages("See this", [a]));
      const turn = runner.last;
      turn.handlers.onSessionCreated();
      turn.handlers.onTextBlock("I see it.");
      await turn.end();
      return { chatId, a };
    }
    const copiedIds = (cardId: string) => hive.card(cardId).chat.flatMap((c) => (c.kind === "message" ? markers(c.text) : []));

    it("gives Make it an idea's card its own copy of each image, which outlives the chat", async () => {
      const { chatId, a } = await chatWithImage();
      const b = upload();
      const card = hive.createCard(projectId, "From the chat", joinImages("The idea", [b]), chatId);
      const [copy] = copiedIds(card.id);
      expect(copy).toBeDefined();
      expect(copy).not.toBe(a);
      expect(ownerOf(copy!)).toEqual({ kind: "card", id: card.id });
      expect(ownerOf(b)).toEqual({ kind: "card", id: card.id });

      chats.delete(chatId);
      expect(images.read(a)).toBeNull();
      expect(db.getImage(a)).toBeNull();
      expect(images.read(copy!)).not.toBeNull();
    });

    it("gives every card of Make it phases copies of its own", async () => {
      const { chatId, a } = await chatWithImage();
      const { cards } = await hive.createPhases(chatId, {
        phases: [{ title: "One", text: "First" }, { title: "Two", text: "Second" }],
      });
      const [one, two] = cards.map((c) => copiedIds(c.id));
      expect(one).toHaveLength(1);
      expect(two).toHaveLength(1);
      expect(new Set([a, one![0], two![0]]).size).toBe(3);
      chats.delete(chatId);
      expect(images.read(one![0]!)).not.toBeNull();
      expect(images.read(two![0]!)).not.toBeNull();
    });
  });

  describe("an answer's images", () => {
    it("on a card: the answer says they follow, and they join the running turn right after", async () => {
      const { id, turn } = await inRefine();
      const decision = turn.handlers.canUseTool("AskUserQuestion", { questions }, signal());
      await settle();
      const a = upload();
      const b = upload();
      hive.answer(hive.card(id).pending!.id, { answers: { "Per printer or all?": joinImages("Per printer, like these", [a, b]) } });
      await expect(decision).resolves.toMatchObject({
        behavior: "allow",
        updatedInput: { answers: { "Per printer or all?": "Per printer, like these (with 2 images, in my next message)" } },
      });
      expect(turn.pushed).toEqual([`The images with my answer to “Per printer or all?”:\n[[image:${a}]]\n[[image:${b}]]`]);
      expect(runner.turns).toHaveLength(1);
      expect(yourTexts(id).at(-1)).toBe(joinImages("Per printer, like these", [a, b]));
      expect(ownerOf(a)).toEqual({ kind: "card", id });
    });

    it("on a card: Chat about this sends its images the same way, and an option alone sends none", async () => {
      const { id, turn } = await inRefine();
      const first = turn.handlers.canUseTool("AskUserQuestion", { questions }, signal());
      await settle();
      const a = upload();
      hive.answer(hive.card(id).pending!.id, { chat: joinImages("What about this?", [a]) });
      const result = (await first) as { behavior: string; message: string };
      expect(result.behavior).toBe("deny");
      expect(result.message).toContain("What about this? (with an image, in my next message)");
      expect(result.message).not.toContain("[[image:");
      expect(turn.pushed).toEqual([`The images with my message about “Per printer or all?”:\n[[image:${a}]]`]);

      const second = turn.handlers.canUseTool("AskUserQuestion", { questions }, signal());
      await settle();
      hive.answer(hive.card(id).pending!.id, { answers: { "Per printer or all?": "All" } });
      await expect(second).resolves.toMatchObject({ updatedInput: { answers: { "Per printer or all?": "All" } } });
      expect(turn.pushed).toHaveLength(1);
    });

    it("on a card: an answer with an image and a file says both follow, and the follow-up carries each once", async () => {
      const { id, turn } = await inRefine();
      const decision = turn.handlers.canUseTool("AskUserQuestion", { questions: [...questions, { ...questions[0]!, question: "Which?" }] }, signal());
      await settle();
      const a = upload();
      const file = images.addFile("app.log", Buffer.from("ERROR boom"));
      hive.answer(hive.card(id).pending!.id, { answers: {
        "Per printer or all?": joinImages("See", [a], [file]),
        "Which?": joinImages("Same file", [], [file]),
      } });
      await expect(decision).resolves.toMatchObject({
        behavior: "allow",
        updatedInput: { answers: {
          "Per printer or all?": "See (with an image and a file, in my next message)",
          "Which?": "Same file (with a file, in my next message)",
        } },
      });
      expect(turn.pushed).toEqual([`The images and files with my answer to “Per printer or all?”:\n[[image:${a}]]\n${fileMarker(file)}`]);
      expect(images.readFile(file.id)).not.toBeNull();
    });

    it("in a project chat: the same placeholder and follow-up, for answers and Chat about this", async () => {
      const { id } = chats.create(projectId, "Explain something.");
      const turn = runner.last;
      const decision = turn.handlers.canUseTool("AskUserQuestion", { questions }, signal());
      await settle();
      const a = upload();
      chats.answer(id, { itemId: chats.detail(id).pending!.id, answers: { "Per printer or all?": joinImages("", [a]) } });
      await expect(decision).resolves.toMatchObject({
        updatedInput: { answers: { "Per printer or all?": "(with an image, in my next message)" } },
      });
      expect(turn.pushed).toEqual([`The images with my answer to “Per printer or all?”:\n[[image:${a}]]`]);
      expect(ownerOf(a)).toEqual({ kind: "chat", id });

      const again = turn.handlers.canUseTool("AskUserQuestion", { questions }, signal());
      await settle();
      const b = upload();
      chats.send(id, joinImages("Hmm", [b]));
      expect(((await again) as { message: string }).message).toContain("Hmm (with an image, in my next message)");
      expect(turn.pushed.at(-1)).toBe(`The images with my message about “Per printer or all?”:\n[[image:${b}]]`);
    });
  });

  describe("words-only places", () => {
    it("titles a chat from its first message with (image) for a marker", () => {
      expect(chats.create(projectId, joinImages("", [upload()])).title).toBe("(image)");
      expect(chats.create(projectId, joinImages("Why is this red?", [upload()])).title).toBe("Why is this red?");
    });

    it("gives the planner another card's idea with (image), never its marker", async () => {
      const other = hive.createCard(projectId, "Other", joinImages("Its sketch", [upload()]));
      const { id } = await inRefine();
      const writer = await toSpec(id);
      const detail = hive.card(id);
      writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Font\n\nThe limit is 24.\n");
      writer.handlers.onSessionCreated();
      await writer.end();
      hive.review(id);
      await runner.last.end({ kind: "ok", report: noFindings });
      await hive.signoff(id);
      await waitFor(() => runner.last.request.role.name === "planner");
      const message = runner.last.request.message;
      expect(message).toContain(`- ${other.id}: “Other” (Ideas). The idea: Its sketch\n\n(image)`);
      expect(message).not.toContain("[[image:");
    });
  });

  it("keeps a card's images while it's in the bin, and deletes their rows and files when it goes for good", async () => {
    const a = upload();
    const card = hive.createCard(projectId, "Sketch", joinImages("", [a]));
    expect(images.read(a)).not.toBeNull();
    await hive.deleteCard(card.id);
    expect(images.read(a)).not.toBeNull();
    await hive.deleteForGood(card.id);
    expect(images.read(a)).toBeNull();
    expect(db.getImage(a)).toBeNull();
  });
});
