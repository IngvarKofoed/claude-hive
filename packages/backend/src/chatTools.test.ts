// A project chat's idea tools (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md): Hive.chatTools bound
// to a chat, driven through the fake runner on a throwaway repo, with ProjectChats given the tools through a late ref as
// server.ts gives them.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { joinImages, splitImages, type ChatItem, type HiveEvent } from "@hive/shared";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import type { ImageStore } from "./images/store";
import type { HiveTools, Role } from "./sessions/types";
import { LOOP, OTHER_PROJECT } from "./board/waits";
import {
  FakeProbe, FakeRunner, makeRepo, settle, tempImageStore, TINY_PNG, waitFor, type FakeTurn, type TempRepo,
} from "./testing";

const role = (name: string): Role => ({ name, model: "opus", kind: "conversation", instructions: `Be the ${name}.` });
const GOING = "Not done: the chat is being deleted.";
const REPEAT = "Not done: that idea was already added.";

describe("a project chat's idea tools", () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let images: ImageStore;
  let chats: ProjectChats;
  let hive: Hive;
  let events: HiveEvent[];
  let repos: TempRepo[];
  let projectId: string;
  /** Each chat's turn that's still open, so the next message starts a turn of its own. */
  let open: Map<string, FakeTurn>;

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    runner = new FakeRunner();
    images = tempImageStore(db);
    events = [];
    open = new Map();
    hub.subscribe((e) => events.push(e));
    let hiveRef: Hive | null = null;
    chats = new ProjectChats({ db, hub, runner, role, log: () => {}, images, tools: (id) => hiveRef!.chatTools(id) });
    hive = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: "/nonexistent", chats, images,
    });
    hiveRef = hive;
    repos = [makeRepo()];
    await hive.addProject(repos[0]!.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    hive.close();
    repos.forEach((r) => r.cleanup());
    db.close();
  });

  /**
   * You write and the chat replies, in a turn that stays open so its tools can be called. A chat's earlier turn ends
   * first. Without `chatId`, a new chat.
   */
  async function talk(you: string, reply: string, chatId?: string): Promise<{ chatId: string; tools: HiveTools }> {
    if (chatId === undefined) {
      chatId = chats.create(projectId, you).id;
    } else {
      await open.get(chatId)?.end();
      chats.send(chatId, you);
    }
    const turn = runner.last;
    turn.handlers.onSessionCreated();
    turn.handlers.onTextBlock(reply);
    open.set(chatId, turn);
    return { chatId, tools: turn.request.hiveTools! };
  }

  /** The hive's notes in the chat, each with the card it links to. */
  const notes = (chatId: string) =>
    chats.detail(chatId).chat.flatMap((c) => (c.kind === "message" && c.from === "hive" ? [{ text: c.text, cardId: c.cardId }] : []));
  /** The card's copy of its chat: "<from>: <text>" per message. */
  const copy = (cardId: string) =>
    db.chatFor(cardId, "ideas").flatMap((c) => (c.kind === "message" ? [`${c.from}: ${c.text}`] : []));
  /** The id a tool's result names. */
  const idIn = (result: string) => /id ([0-9a-f-]{36})/.exec(result)![1]!;
  const cardsOf = () => db.listCards().filter((c) => c.projectId === projectId);
  /** The card's `chat.message` events whose line is in its Ideas chat: the copies sent to the page. */
  const copiedEvents = (cardId: string) => {
    const ideas = new Set(db.chatFor(cardId, "ideas").map((c) => c.id));
    return events.flatMap((e) =>
      e.type === "chat.message" && e.cardId === cardId && ideas.has(e.item.id) ? [e.item as Extract<ChatItem, { kind: "message" }>] : []);
  };

  /** Starts the card as Start does, and waits for its setup, so the product owner's first turn is the last one. */
  async function start(cardId: string) {
    await hive.moveCard(cardId, "refine");
    await waitFor(() => hive.card(cardId).setup?.status === "done");
    return runner.last;
  }

  describe("make_idea", () => {
    it("adds one idea from the talk so far, notes it in the chat and names its id", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      await talk("make that an idea", "Making it.", chatId);
      const result = await tools.makeIdea!({ title: "Bigger font", text: "Make the label font adjustable." });
      const id = idIn(result);
      expect(result).toBe(`Made the idea “Bigger font”, id ${id}, in Ideas.`);
      const cards = cardsOf();
      expect(cards).toHaveLength(1);
      expect(cards[0]).toMatchObject({ id, lane: "ideas", chatId, ideaTitle: "Bigger font", ideaText: "Make the label font adjustable." });
      expect(notes(chatId)).toEqual([{ text: "Made an idea: Bigger font.", cardId: id }]);
      expect(copy(id)).toEqual([
        "you: The font is too small.", "project-chat: Labels use 9px.", "you: make that an idea", "project-chat: Making it.",
      ]);
    });

    it("with start, adds and starts it, and the start copies nothing twice", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      const result = await tools.makeIdea!({ title: "Bigger font", text: "Adjustable.", start: true });
      const id = idIn(result);
      expect(result).toBe(`Made the idea “Bigger font”, id ${id}, and started it: it's in Refine.`);
      expect(db.getCard(id)!.lane).toBe("refine");
      expect(copy(id)).toEqual(["you: The font is too small.", "project-chat: Labels use 9px."]);
      expect(notes(chatId)).toEqual([{ text: "Made an idea and started it: Bigger font.", cardId: id }]);
    });

    it("refuses Waits for with start before any card is added, and a pick of another project with the picker's words", async () => {
      const { chatId, tools } = await talk("Two things.", "Sure.");
      const first = hive.createCard(projectId, "First", "Do it.", chatId);
      expect(await tools.makeIdea!({ title: "Second", text: "Then.", waitsFor: first.id, start: true }))
        .toBe("Not done: Start waits until “First” is on main.");
      expect(cardsOf()).toHaveLength(1);

      repos.push(makeRepo());
      await hive.addProject(repos[1]!.root);
      const other = hive.board().projects.find((p) => p.id !== projectId)!.id;
      const elsewhere = hive.createCard(other, "Elsewhere", "Other project.");
      expect(await tools.makeIdea!({ title: "Second", text: "Then.", waitsFor: elsewhere.id }))
        .toBe(`Not done: ${OTHER_PROJECT}`);
      expect(cardsOf()).toHaveLength(1);

      const made = await tools.makeIdea!({ title: "Second", text: "Then.", waitsFor: first.id });
      expect(made).toContain("It waits for “First”.");
      expect(db.getCard(idIn(made))!.waitsFor).toBe(first.id);
    });

    it("answers a page refusal in its own words", async () => {
      const { tools } = await talk("Hi.", "Hello.");
      expect(await tools.makeIdea!({ title: " ", text: "Text." })).toBe("Not done: Give the idea a title first.");
    });
  });

  describe("make_phases", () => {
    it("adds the phases in the chat's order, each waiting for the one before, with a note each", async () => {
      const { chatId, tools } = await talk("Three steps.", "One, two, three.");
      const result = await tools.makePhases!({
        phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }, { title: "Three", text: "Third." }],
      });
      const ids = [...result.matchAll(/id ([0-9a-f-]{36})/g)].map((m) => m[1]!);
      expect(ids).toHaveLength(3);
      expect(result.split("\n")[0]).toBe("Made 3 phases in Ideas, in this order, each waiting for the one before:");
      expect(ids.map((id) => db.getCard(id)!.waitsFor)).toEqual([null, ids[0], ids[1]]);
      expect(ids.map((id) => db.getCard(id)!.ideaTitle)).toEqual(["One", "Two", "Three"]);
      expect(notes(chatId)).toEqual([
        { text: "Made phase 1 of 3: One.", cardId: ids[0] },
        { text: "Made phase 2 of 3: Two.", cardId: ids[1] },
        { text: "Made phase 3 of 3: Three.", cardId: ids[2] },
      ]);
    });
  });

  describe("start_idea", () => {
    it("refuses a phase that waits with Start's words, and starts phase 1 with a note", async () => {
      const { chatId, tools } = await talk("Two steps.", "Okay.");
      const result = await tools.makePhases!({ phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }] });
      const [one, two] = [...result.matchAll(/id ([0-9a-f-]{36})/g)].map((m) => m[1]!);

      expect(await tools.startIdea!({ card: two! })).toBe("Not done: Start waits until “One” is on main.");
      expect(db.getCard(two!)).toMatchObject({ lane: "ideas", worktreePath: null });

      expect(await tools.startIdea!({ card: one! })).toBe(`Started “One”, id ${one}: it's in Refine.`);
      expect(db.getCard(one!)!.lane).toBe("refine");
      expect(notes(chatId).at(-1)).toEqual({ text: "Started an idea: One.", cardId: one });
      await waitFor(() => hive.card(one!).setup?.status === "done");

      expect(await tools.startIdea!({ card: one! })).toBe("Not done: “One” has already started; it's in Refine.");
    });

    it("answers a failed start with its own reason, never an earlier start's", async () => {
      const { tools } = await talk("Two steps.", "Okay.");
      const result = await tools.makePhases!({ phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }] });
      const [, two] = [...result.matchAll(/id ([0-9a-f-]{36})/g)].map((m) => m[1]!);
      db.updateCard(two!, { moveError: "git said no" });
      expect(await tools.startIdea!({ card: two! })).toBe("Not done: Start waits until “One” is on main.");
    });

    it("refuses an idea you typed, and one from another chat, and changes nothing", async () => {
      const { tools } = await talk("Hi.", "Hello.");
      const { chatId: otherChat } = await talk("Other.", "Yes.");
      const typed = hive.createCard(projectId, "Typed", "On the Ideas page.");
      const fromOther = hive.createCard(projectId, "Other", "From the other chat.", otherChat);
      for (const card of [typed, fromOther]) {
        expect(await tools.startIdea!({ card: card.id })).toBe("Not done: that idea didn't come from this chat.");
        expect(await tools.editIdea!({ card: card.id, title: "Renamed" })).toBe("Not done: that idea didn't come from this chat.");
        expect(db.getCard(card.id)).toMatchObject({ lane: "ideas", title: card.title });
      }
      expect(await tools.startIdea!({ card: "nope" })).toBe("Not done: No such card.");
    });
  });

  describe("the card's copy of the chat", () => {
    it("catches up on the page's Start: the later talk only, sent as the card's messages, and the product owner reads it", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      const id = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." }));
      await talk("Per printer, I think.", "Per printer it is.", chatId);
      await open.get(chatId)!.end();
      events.length = 0;

      const owner = await start(id);
      expect(copy(id)).toEqual([
        "you: The font is too small.", "project-chat: Labels use 9px.",
        "you: Per printer, I think.", "project-chat: Per printer it is.",
      ]);
      expect(copiedEvents(id).map((item) => `${item.from}: ${item.text}`))
        .toEqual(["you: Per printer, I think.", "project-chat: Per printer it is."]);
      expect(owner.request.role.name).toBe("product-owner");
      expect(owner.request.message).toContain("you: Per printer, I think.\n\nclaude: Per printer it is.");
      expect(owner.request.message).not.toContain("Made an idea");
    });

    it("catches up a parked card started again", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      const id = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable.", start: true }));
      await waitFor(() => hive.card(id).setup?.status === "done");
      await hive.park(id);
      await talk("Also the margins.", "Noted.", chatId);
      await open.get(chatId)!.end();

      await start(id);
      expect(copy(id)).toEqual([
        "you: The font is too small.", "project-chat: Labels use 9px.", "you: Also the margins.", "project-chat: Noted.",
      ]);
    });

    it("gives an image pasted after the add to the card as its own copy", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      const id = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." }));
      const image = images.add(TINY_PNG).id;
      await talk(joinImages("Like this.", [image]), "I see it.", chatId);
      await open.get(chatId)!.end();

      await start(id);
      const later = db.chatFor(id, "ideas").find((c) => c.kind === "message" && c.text.startsWith("Like this."));
      const [copied] = splitImages((later as Extract<ChatItem, { kind: "message" }>).text).ids;
      expect(copied).toBeDefined();
      expect(copied).not.toBe(image);
      expect(db.getImage(copied!)?.owner).toEqual({ kind: "card", id });
    });

    it("leaves the copy alone when the chat was deleted", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      const id = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." }));
      await talk("More talk.", "More reply.", chatId);
      await open.get(chatId)!.end();
      chats.delete(chatId);

      await start(id);
      expect(copy(id)).toEqual(["you: The font is too small.", "project-chat: Labels use 9px."]);
    });
  });

  describe("edit_idea", () => {
    it("renames an idea from this chat, notes what it replaced, and catches the copy up in the same call", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      const id = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." }));
      const { tools: later } = await talk("Call it Label size.", "Renaming it.", chatId);
      events.length = 0;

      const result = await later.editIdea!({ card: id, title: "Label size" });
      expect(result).toBe(
        `Changed the idea “Label size”, id ${id}. What the change replaced, to put back if the person asks:\n- title: Bigger font`);
      expect(db.getCard(id)).toMatchObject({ title: "Label size", ideaTitle: "Label size", ideaText: "Adjustable." });
      expect(notes(chatId).at(-1)).toEqual({ text: "Changed an idea: Label size.\n\nWas:\nBigger font", cardId: id });
      expect(copy(id).slice(2)).toEqual(["you: Call it Label size.", "project-chat: Renaming it."]);
      expect(copiedEvents(id).map((item) => item.text)).toEqual(["Call it Label size.", "Renaming it."]);
    });

    it("notes the old text and Waits for when they change, and null clears Waits for", async () => {
      const { chatId, tools } = await talk("Two things.", "Sure.");
      const first = hive.createCard(projectId, "First", "Do it.");
      const id = idIn(await tools.makeIdea!({ title: "Second", text: "Then.", waitsFor: first.id }));

      await tools.editIdea!({ card: id, text: "Then, better.", waitsFor: null });
      expect(db.getCard(id)).toMatchObject({ ideaText: "Then, better.", waitsFor: null });
      expect(notes(chatId).at(-1)!.text).toBe("Changed an idea: Second.\n\nWas:\nThen.\n\nWaited for: First");

      await tools.editIdea!({ card: id, waitsFor: first.id });
      expect(db.getCard(id)!.waitsFor).toBe(first.id);
      expect(notes(chatId).at(-1)!.text).toBe("Changed an idea: Second.\n\nWaited for: nothing");
    });

    it("refuses a loop with the picker's words, after the start with Edit's own, and writes no note for no change", async () => {
      const { chatId, tools } = await talk("Two steps.", "Okay.");
      const result = await tools.makePhases!({ phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }] });
      const [one, two] = [...result.matchAll(/id ([0-9a-f-]{36})/g)].map((m) => m[1]!);
      const before = notes(chatId).length;

      expect(await tools.editIdea!({ card: one!, waitsFor: two! })).toBe(`Not done: ${LOOP}`);
      expect(await tools.editIdea!({ card: one!, title: "One" })).toBe("Not done: nothing to change.");
      expect(notes(chatId)).toHaveLength(before);

      await tools.startIdea!({ card: one! });
      await waitFor(() => hive.card(one!).setup?.status === "done");
      expect(await tools.editIdea!({ card: one!, title: "Uno" }))
        .toBe("Not done: The idea can only be edited while the card is in Ideas.");
      expect(db.getCard(one!)!.title).toBe("One");
    });
  });

  describe("the chat's form", () => {
    it("leaves a ready draft and a start-failed one as they are, while the form's own Add still closes it", async () => {
      const { chatId, tools } = await talk("The font is too small.", "Labels use 9px.");
      const ready = { status: "ready" as const, kind: "idea" as const, title: "Draft", text: "My edits.", reason: "", phases: [] };
      db.updateChat(chatId, { draft: ready });
      await tools.makeIdea!({ title: "Another", text: "Something else." });
      expect(db.getChat(chatId)!.draft).toEqual(ready);

      const typed = hive.createCard(projectId, "Waiting", "Start me.");
      const failed = { ...ready, status: "start-failed" as const, cardId: typed.id, reason: "git said no" };
      db.updateChat(chatId, { draft: failed });
      const made = await tools.makeIdea!({ title: "Third", text: "Yet another.", start: true });
      expect(made).toContain("and started it");
      expect(db.getChat(chatId)!.draft).toEqual(failed);
      await waitFor(() => hive.card(idIn(made)).setup?.status === "done");

      db.updateChat(chatId, { draft: ready });
      hive.createCard(projectId, "Draft", "My edits.", chatId);
      expect(db.getChat(chatId)!.draft).toBeNull();
    });
  });

  describe("a message that comes again", () => {
    it("refuses the same idea twice, even once it has started, and only one card exists", async () => {
      const { tools } = await talk("make that an idea", "Done.");
      const first = await tools.makeIdea!({ title: "Bigger font", text: "Adjustable.", start: true });
      expect(await tools.makeIdea!({ title: " Bigger font ", text: "Adjustable. " })).toBe(REPEAT);
      expect(cardsOf()).toHaveLength(1);
      expect(db.getCard(idIn(first))!.lane).toBe("refine");
    });

    it("refuses phases with one repeat, naming it, and adds nothing", async () => {
      const { tools } = await talk("Phases.", "Okay.");
      await tools.makeIdea!({ title: "Two", text: "Second." });
      expect(await tools.makePhases!({ phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }] }))
        .toBe("Not done: that idea was already added (phase 2, “Two”). Nothing was added.");
      expect(cardsOf()).toHaveLength(1);
    });

    it("doesn't count a card in the bin as a repeat", async () => {
      const { tools } = await talk("An idea.", "Okay.");
      const first = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." }));
      await hive.deleteCard(first);
      const again = await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." });
      expect(idIn(again)).not.toBe(first);
    });
  });

  describe("list_cards", () => {
    it("lists the project's cards outside Done and the bin, in board order, marking this chat's, with their Waits for and current text", async () => {
      const { chatId, tools } = await talk("What's on the board?", "Let me look.");
      const { chatId: otherChat } = await talk("Other.", "Yes.");
      const built = hive.createCard(projectId, "Built", "In Build.");
      const typed = hive.createCard(projectId, "Typed", "Typed idea.", null, undefined, built.id);
      const mine = hive.createCard(projectId, "Mine", "From here.", chatId);
      const theirs = hive.createCard(projectId, "Theirs", "From there.", otherChat);
      const minePlanned = hive.createCard(projectId, "Mine planned", "Planned.", chatId);
      const landed = hive.createCard(projectId, "Landed", "On main.");
      const binned = hive.createCard(projectId, "Binned", "In the bin.");
      db.updateCard(built.id, { lane: "build" });
      db.updateCard(minePlanned.id, { lane: "plan" });
      db.updateCard(landed.id, { lane: "done" });
      await hive.deleteCard(binned.id);
      // Your own change on the Ideas page shows as it is now.
      hive.updateIdea(mine.id, { title: "Mine", text: "From here, edited.\nTwo lines." });

      const list = await tools.listCards!();
      expect(list.split("\n")).toEqual([
        "The project's cards outside Done, in board order (lane, then oldest first): id · title · lane · from this chat · " +
          "what it waits for.",
        `- ${typed.id} · “Typed” · Ideas · waits for ${built.id} “Built” (Build)`,
        `- ${mine.id} · “Mine” · Ideas · from this chat`,
        "  Text: From here, edited.",
        "  Two lines.",
        `- ${theirs.id} · “Theirs” · Ideas`,
        `- ${minePlanned.id} · “Mine planned” · Plan · from this chat`,
        `- ${built.id} · “Built” · Build`,
      ]);
    });
  });

  describe("a chat being deleted", () => {
    it("answers every tool with the delete's words, and drops a late note", async () => {
      const { chatId, tools } = await talk("Hi.", "Hello.");
      const id = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." }));
      chats.delete(chatId);
      expect(chats.isDeleting(chatId)).toBe(true);
      const answers = await Promise.all([
        tools.listCards!(), tools.makeIdea!({ title: "T", text: "X" }), tools.makePhases!({ phases: [{ title: "T", text: "X" }] }),
        tools.startIdea!({ card: id }), tools.editIdea!({ card: id, title: "New" }),
      ]);
      expect(answers).toEqual([GOING, GOING, GOING, GOING, GOING]);
      expect(cardsOf()).toHaveLength(1);

      await open.get(chatId)!.end();
      expect(await tools.listCards!()).toBe(GOING);
      events.length = 0;
      chats.ideaNote(chatId, "Started an idea", "Bigger font", id);
      await settle();
      expect(db.chatItems(chatId)).toEqual([]);
      expect(events).toEqual([]);
    });
  });
});
