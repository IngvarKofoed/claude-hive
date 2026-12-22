// A project chat's idea tools (docs/specs/2026-12-14-project-chat-makes-ideas-through-a-tool.md): Hive.chatTools bound
// to a chat, driven through the fake runner on a throwaway repo, with ProjectChats given the tools through a late ref as
// claude-hive.ts gives them.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { joinImages, splitImages, type ChatItem, type HiveEvent } from "@hive/shared";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, READ_LIMIT } from "./hive";
import type { ImageStore } from "./images/store";
import type { HiveTools, Role } from "./sessions/types";
import { LimitHold } from "./usage/limitHold";
import { LOOP, OTHER_PROJECT } from "./board/waits";
import {
  FakeProbe, FakeRunner, FakeSpecSummary, makeRepo, settle, tempImageStore, TINY_PNG, waitFor, type FakeTurn, type TempRepo,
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
  let summary: FakeSpecSummary;
  let limit: LimitHold;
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
    summary = new FakeSpecSummary();
    limit = new LimitHold({ db, timer: () => () => {} });
    hive = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), summary, limit, role, log: () => {}, specFormatDir: "/nonexistent", chats,
      images,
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
    it("lists the project's cards, Done last with its landed day and the bin left out, in board order, marking this chat's, with their Waits for and current text", async () => {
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
      db.addEvent(landed.id, "landed", { commit: "abc" }, "ev-landed", "2026-12-10T09:00:00.000Z");
      await hive.deleteCard(binned.id);
      // Your own change on the Ideas page shows as it is now.
      hive.updateIdea(mine.id, { title: "Mine", text: "From here, edited.\nTwo lines." });

      const list = await tools.listCards!();
      expect(list.split("\n")).toEqual([
        "The project's cards, in board order (lane, then oldest first; Done last, on main, so they can't be waited for): " +
          "id · title · lane · from this chat · what it waits for · the day a Done card landed. read_card reads any card " +
          "on the list.",
        `- ${typed.id} · “Typed” · Ideas · waits for ${built.id} “Built” (Build)`,
        `- ${mine.id} · “Mine” · Ideas · from this chat`,
        "  Text: From here, edited.",
        "  Two lines.",
        `- ${theirs.id} · “Theirs” · Ideas`,
        `- ${minePlanned.id} · “Mine planned” · Plan · from this chat`,
        `- ${built.id} · “Built” · Build`,
        `- ${landed.id} · “Landed” · Done · landed 2026-12-10`,
      ]);
    });

    it("answers a project with no cards", async () => {
      const { tools } = await talk("Anything?", "Looking.");
      expect(await tools.listCards!()).toBe("The project has no cards.");
    });
  });

  describe("read_card", () => {
    let worktrees: string[] = [];
    afterEach(() => {
      worktrees.forEach((w) => rmSync(w, { recursive: true, force: true }));
      worktrees = [];
    });
    /** A worktree folder with the spec written in it, as a card's worktree holds one. */
    const worktreeWith = (specPath: string, text: string | null): string => {
      const dir = mkdtempSync(join(tmpdir(), "hive-readcard-"));
      worktrees.push(dir);
      if (text !== null) {
        mkdirSync(join(dir, "docs/specs"), { recursive: true });
        writeFileSync(join(dir, specPath), text);
      }
      return dir;
    };
    const SPEC = "docs/specs/2026-12-14-font-size.md";
    const read = async (tools: HiveTools, card: string) => tools.readCard!({ card });
    const chatSize = (chatId: string) => db.chatItems(chatId).length;

    it("gives the card's head, idea, brief, plan, Check's round, issues, decisions and its spec last", async () => {
      const { chatId, tools } = await talk("What did Check find?", "Let me read it.");
      const card = hive.createCard(projectId, "Font size", "Make the font adjustable.");
      const worktree = worktreeWith(SPEC, "# Font size\n\nPer printer, max 24.\n");
      db.updateCard(card.id, {
        ideaText: "Make the font adjustable.\n[[image:0b6d7c4e-1f2a-4b3c-8d9e-0a1b2c3d4e5f]]",
        lane: "build", state: "working", branch: `hive/${card.id}`, worktreePath: worktree, specPath: SPEC,
        brief: {
          title: "Font size", problem: "Too small.", whoItsFor: "Operators", whatDoneLooksLike: ["Adjustable per printer"],
          outOfScope: ["Themes"], openPoints: [],
        },
        plan: {
          steps: [{ title: "Add the column", detail: "A migration.", chunk: "db", check: "Run the migration" }],
          chunks: [{ name: "db", owns: ["src/db/**"], model: "sonnet" }], tests: ["font.test.ts"],
        },
        check: null,
      });
      db.addEvent(card.id, "check", {
        round: 1, summary: "Round one summary.", bugs: [{ where: "a.ts:1", problem: "Crashes with no printers" }],
        smallBugs: [{ where: "README.md:3", problem: "Typo in docs" }], issues: [],
        tester: {
          outcome: "checked", reason: "", summary: "Tester summary.", mockup: "Label overlaps.", app: [], shared: [], issues: [],
          bullets: [{ n: 1, text: "Open settings", result: "fail", evidence: "The page crashed on load" }],
        },
      }, "ev-check", "2026-12-10T09:00:00.000Z");
      const id = db.addIssue(card.id, { foundIn: "build", where: "Design", problem: "No column", guess: "Added one" });
      db.judgeIssue(id, {
        verdict: "spec-wrong", level: "changes-signoff", reason: "The spec was silent.", recommendation: "Keep it",
        repeats: null, plain: null,
      }, "judged", 0);
      db.answerIssue(id, { choice: "keep", words: "Keep it, yes" }, "kept");
      db.addDecision(card.id, { lane: "build", what: "Round to even", alternative: "Round down", source: "developer" }, null);

      const before = chatSize(chatId);
      events.length = 0;
      const text = await read(tools, card.id);
      const at = (needle: string) => {
        const i = text.indexOf(needle);
        expect(i, needle).toBeGreaterThanOrEqual(0);
        return i;
      };
      const order = ["Id: " + card.id, "Lane: Build", "State: working", `Branch: hive/${card.id}`, `Worktree: ${worktree}`,
        "## Idea", "(image)", "## Brief", "Adjustable per printer", "## Plan", "Add the column", "src/db/**", "font.test.ts",
        "## Check round 1", "Round one summary.", "Crashes with no printers", "Typo in docs", "Tester: checked",
        "Bullet 1, fail", "The page crashed on load", "Label overlaps.", "## Spec issues", "No column", "spec-wrong",
        "changes-signoff", "The spec was silent.", "Keep it, yes", "## Decisions made for you", "Round to even",
        "Round down", "## Spec\n"].map(at);
      expect(order.filter((n, i) => i > 0 && n < order[i - 1]!)).toEqual([]);
      expect(text).toContain(`Path: ${SPEC}`);
      expect(text).toContain(`Read the file: ${join(worktree, SPEC)}`);
      expect(text.indexOf("Signed off.")).toBeGreaterThan(text.indexOf("## Spec\n"));
      expect(text.trimEnd().endsWith("Per printer, max 24.")).toBe(true);
      // A read writes nothing.
      expect(chatSize(chatId)).toBe(before);
      expect(notes(chatId)).toEqual([]);
      expect(events.filter((e) => e.type === "chat.message")).toEqual([]);
    });

    it("says no card for an unknown id, another project's card and a binned card", async () => {
      const { tools } = await talk("Look.", "Yes.");
      const other = makeRepo();
      repos.push(other);
      await hive.addProject(other.root);
      const otherProject = hive.board().projects.find((p) => p.id !== projectId)!.id;
      const foreign = hive.createCard(otherProject, "Foreign", "Elsewhere.");
      const binned = hive.createCard(projectId, "Binned", "Gone.");
      await hive.deleteCard(binned.id);
      for (const id of ["nope", foreign.id, binned.id]) {
        expect(await read(tools, id)).toBe(`Not done: there's no card ${id} in this project.`);
      }
    });

    it("reads a parked card as its idea and one line on its last start, none of that start's rows", async () => {
      const { tools } = await talk("Look.", "Yes.");
      const card = hive.createCard(projectId, "Parked one", "Come back later.");
      db.addIssue(card.id, { foundIn: "build", where: "Design", problem: "Old problem", guess: "Old guess" });
      db.addDecision(card.id, { lane: "build", what: "Old decision", alternative: "Else", source: "developer" }, null);
      const parkedAt = new Date(Date.now() + 5000).toISOString();
      db.addEvent(card.id, "park", { lane: "build", branch: "hive/parked-one", specPath: SPEC }, "ev-park", parkedAt);
      db.updateCard(card.id, { lane: "ideas", state: "needs-you", parkedAt, branch: null, worktreePath: null, specPath: null });
      const text = await read(tools, card.id);
      expect(text).toContain("Come back later.");
      expect(text).toContain(`Parked from Build; that start is kept on branch hive/parked-one, its spec at ${SPEC}.`);
      for (const gone of ["Old problem", "Old decision", "## Brief", "## Spec"]) expect(text).not.toContain(gone);
    });

    it("says a card is stopped when it needs you and its lane's newest line is an error, and has no state in Ideas", async () => {
      const { tools } = await talk("Look.", "Yes.");
      const card = hive.createCard(projectId, "Stopped one", "It failed.");
      expect(await read(tools, card.id)).toContain("State: none");
      db.updateCard(card.id, { lane: "build", state: "needs-you" });
      expect(await read(tools, card.id)).toContain("State: needs you");
      db.addEvent(card.id, "error", { lane: "build", message: "The build failed.", actions: ["retry"] }, "ev-error");
      expect(await read(tools, card.id)).toContain("State: stopped");
    });

    it("heads the spec by where it stands, and says when there is none or it isn't written", async () => {
      const { tools } = await talk("Look.", "Yes.");
      const card = hive.createCard(projectId, "Standing", "Spec states.");
      const worktree = worktreeWith(SPEC, "Spec text.\n");
      const set = (patch: Parameters<HiveDb["updateCard"]>[1]) => db.updateCard(card.id, patch);
      set({ worktreePath: worktree });
      expect(await read(tools, card.id)).toContain("## Spec\nNo spec yet.");

      set({ lane: "spec", specPath: SPEC });
      expect(await read(tools, card.id)).toContain("A draft: not signed off yet.");

      db.insertAmendment({ id: "am-1", cardId: card.id, words: "Change it", points: [], base: "abc" });
      set({ amendment: "am-1" });
      expect(await read(tools, card.id)).toContain(
        "Signed off, now being amended (Amendment 1): this text may hold changes not signed off yet.");
      set({ amendment: null });

      db.addEvent(card.id, "spec", { path: SPEC, text: "Spec text.\n" }, "ev-spec");
      expect(await read(tools, card.id)).toContain(
        "Signed off before, now back in Spec: this text may hold changes not signed off yet.");

      for (const lane of ["plan", "build", "check", "tryit", "ship"] as const) {
        set({ lane });
        expect(await read(tools, card.id), lane).toContain("## Spec\nSigned off.\n");
      }

      set({ worktreePath: worktreeWith(SPEC, null) });
      expect(await read(tools, card.id)).toContain("Not written yet.");
    });

    it("reads a Done card's spec at its landed commit, with the commit, and says why when git can't", async () => {
      const { tools } = await talk("Look.", "Yes.");
      const repo = repos[0]!;
      mkdirSync(join(repo.root, "docs/specs"), { recursive: true });
      writeFileSync(join(repo.root, SPEC), "# Landed spec\n\nSettled: 12.\n");
      repo.git("add", "-A");
      repo.git("commit", "-q", "-m", "Add the font spec");
      const commit = repo.git("rev-parse", "HEAD").trim();
      const card = hive.createCard(projectId, "Landed one", "It landed.");
      db.updateCard(card.id, {
        lane: "done", specPath: SPEC, worktreePath: null,
        landed: { commit, subject: "Add the font spec", base: "main", remote: false, checkout: "updated" },
      });
      db.addEvent(card.id, "landed", { commit }, "ev-landed", "2026-12-11T10:00:00.000Z");

      const text = await read(tools, card.id);
      expect(text).toContain(`Commit: ${commit.slice(0, 7)} Add the font spec`);
      expect(text).toContain("Landed on: main");
      expect(text).toContain("Landed: 2026-12-11");
      expect(text).toContain("Landed, as it is at the landed commit.");
      expect(text).toContain(`\`git show ${commit}:${SPEC}\``);
      expect(text.trimEnd().endsWith("Settled: 12.")).toBe(true);

      const bad = hive.createCard(projectId, "Bad commit", "Lost.");
      const missing = "0".repeat(40);
      db.updateCard(bad.id, {
        lane: "done", specPath: SPEC, worktreePath: null,
        landed: { commit: missing, subject: "Gone", base: "main", remote: false, checkout: "updated" },
      });
      const failed = await read(tools, bad.id);
      expect(failed).toContain("Git couldn't read it:");
      expect(failed).toContain(`\`git show ${missing}:${SPEC}\``);
    });

    describe("over READ_LIMIT", () => {
      const long = () => "x".repeat(READ_LIMIT + 10);
      const longCard = async () => {
        const { tools } = await talk("Look.", "Yes.");
        const card = hive.createCard(projectId, "Long spec", "Very long.");
        const worktree = worktreeWith(SPEC, long());
        db.updateCard(card.id, { lane: "build", state: "working", worktreePath: worktree, specPath: SPEC });
        db.addEvent(card.id, "check", { round: 1, summary: "Exact summary.", bugs: [], smallBugs: [], issues: [], tester: null }, "ev-c");
        db.addIssue(card.id, { foundIn: "build", where: "Design", problem: "Exact problem", guess: "Exact guess" });
        return { tools, card, worktree };
      };

      it("swaps the spec for a summary, keeps the rest exact, and summarizes a spec once", async () => {
        const { tools, card, worktree } = await longCard();
        summary.reply = "THE SUMMARY";
        const text = await read(tools, card.id);
        expect(summary.calls).toEqual([long()]);
        expect(text).toContain(
          `Too long to read here in full: this is a summary made for this read. The full text is at ${join(worktree, SPEC)}`);
        expect(text).toContain("THE SUMMARY");
        expect(text).not.toContain("xxxxxxxxxx");
        expect(text).toContain("Exact summary.");
        expect(text).toContain("Exact problem");
        expect(await read(tools, card.id)).toContain("THE SUMMARY");
        expect(summary.calls).toHaveLength(1);
      });

      it("gives the path and why when the summary fails, and again on a read that tries again", async () => {
        const { tools, card, worktree } = await longCard();
        summary.reply = new Error("took too long");
        const text = await read(tools, card.id);
        expect(summary.calls).toHaveLength(1);
        expect(text).toContain(`The full text is at ${join(worktree, SPEC)}`);
        expect(text).toContain("There is no summary: the call failed (took too long).");
        expect(text).toContain("Exact problem");
        summary.reply = "LATE";
        expect(await read(tools, card.id)).toContain("LATE");
      });

      it("makes no call while the plan's usage limit holds", async () => {
        const { tools, card, worktree } = await longCard();
        limit.hit({ type: "five_hour", resetsAt: new Date(Date.now() + 3_600_000).toISOString(), cardId: null, quiet: true });
        const text = await read(tools, card.id);
        expect(summary.calls).toEqual([]);
        expect(text).toContain(`The full text is at ${join(worktree, SPEC)}`);
        expect(text).toContain("There is no summary: the plan's usage limit holds.");
        expect(text).toContain("Exact problem");
      });
    });
  });

  describe("a chat being deleted", () => {
    it("answers every tool with the delete's words, and drops a late note", async () => {
      const { chatId, tools } = await talk("Hi.", "Hello.");
      const id = idIn(await tools.makeIdea!({ title: "Bigger font", text: "Adjustable." }));
      chats.delete(chatId);
      expect(chats.isDeleting(chatId)).toBe(true);
      const answers = await Promise.all([
        tools.listCards!(), tools.readCard!({ card: id }), tools.makeIdea!({ title: "T", text: "X" }), tools.makePhases!({ phases: [{ title: "T", text: "X" }] }),
        tools.startIdea!({ card: id }), tools.editIdea!({ card: id, title: "New" }),
      ]);
      expect(answers).toEqual([GOING, GOING, GOING, GOING, GOING, GOING]);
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

  // docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Into an idea.
  describe("images from the scratch folder", () => {
    const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><text x="5" y="40" font-size="30">Cell</text></svg>`;
    const scratch = (chatId: string, files: Record<string, string | Buffer>) => {
      const dir = chats.scratchDir(chatId);
      mkdirSync(dir, { recursive: true });
      for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
    };

    it("make_idea with an SVG and a PNG makes a card whose idea carries both, claimed", async () => {
      const { chatId, tools } = await talk("Draw a cell.", "Drew it.");
      scratch(chatId, { "cell.svg": SVG, "photo.png": TINY_PNG });
      const result = await tools.makeIdea!({ title: "Hive cell", text: "Draw cells.", images: ["cell.svg", "./photo.png"] });
      expect(result).toMatch(/^Made the idea “Hive cell”/);
      const card = db.getCard(idIn(result))!;
      const { words, ids } = splitImages(card.ideaText);
      expect(words).toBe("Draw cells.");
      expect(ids).toHaveLength(2);
      for (const id of ids) {
        expect(db.getImage(id)!.owner).toEqual({ kind: "card", id: card.id });
        expect(images.read(id)!.mediaType).toBe("image/png");
      }
    });

    it("refuses the whole call for a missing path, an SVG it can't draw or a file that isn't an image, and makes nothing", async () => {
      const { chatId, tools } = await talk("Draw.", "Drew.");
      scratch(chatId, { "ok.png": TINY_PNG, "broken.svg": "<svg><nope", "notes.txt": "words" });
      const before = db.imageIds().size;
      expect(await tools.makeIdea!({ title: "A", text: "X.", images: ["ok.png", "gone.svg"] }))
        .toBe("Not done: gone.svg isn't in your scratch folder.");
      expect(await tools.makeIdea!({ title: "A", text: "X.", images: ["ok.png", "broken.svg"] }))
        .toMatch(/^Not done: broken\.svg: the SVG can't be drawn: /);
      expect(await tools.makeIdea!({ title: "A", text: "X.", images: ["notes.txt"] })).toMatch(/^Not done: notes\.txt: /);
      expect(await tools.makePhases!({ phases: [{ title: "One", text: "1.", images: ["ok.png"] }, { title: "Two", text: "2.", images: ["../x.png"] }] }))
        .toBe("Not done: ../x.png isn't in your scratch folder.");
      expect(cardsOf()).toHaveLength(0);
      expect(db.imageIds().size).toBe(before);
    });

    it("answers already added for a repeat with images", async () => {
      const { chatId, tools } = await talk("Draw.", "Drew.");
      scratch(chatId, { "cell.svg": SVG });
      await tools.makeIdea!({ title: "Cell", text: "Cells.", images: ["cell.svg"] });
      expect(await tools.makeIdea!({ title: "Cell", text: "Cells.", images: ["cell.svg"] })).toBe(REPEAT);
      expect(await tools.makeIdea!({ title: "Cell", text: "Cells." })).toBe(REPEAT);
      expect(cardsOf()).toHaveLength(1);
    });

    it("make_phases puts each phase's images on its own card", async () => {
      const { chatId, tools } = await talk("Plan it.", "Planned.");
      scratch(chatId, { "one.svg": SVG, "two.png": TINY_PNG });
      const result = await tools.makePhases!({
        phases: [{ title: "One", text: "First.", images: ["one.svg"] }, { title: "Two", text: "Second.", images: ["two.png"] }],
      });
      expect(result).toMatch(/^Made 2 phases/);
      const [one, two] = cardsOf().sort((a, b) => a.ideaTitle.localeCompare(b.ideaTitle));
      expect(splitImages(one!.ideaText).ids).toHaveLength(1);
      expect(splitImages(two!.ideaText)).toMatchObject({ words: "Second." });
      expect(db.getImage(splitImages(two!.ideaText).ids[0]!)!.owner).toEqual({ kind: "card", id: two!.id });
    });
  });
});
