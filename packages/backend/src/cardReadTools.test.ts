// list_cards and read_card for a card's own sessions (docs/specs/2026-12-15-hive-list-and-hive-read-in-every-chat.md,
// The tools for card roles): the six roles your words reach get them, bound to the card's project, marking the card
// itself; a spec keeper turn gets them through the spec writer's session. Driven through a fake runner on a throwaway repo.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { imageMarker, joinImages } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, readWordsIn } from "./hive";
import type { Role } from "./sessions/types";
import { deleteForGood, FakeProbe, FakeRunner, makeRepo, makeSpecFormat, waitFor, type FakeTurn, type TempRepo } from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const plan = {
  status: "done", blockedReason: null,
  steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
  chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }],
  tests: ["clamps to 8–48"],
};
const built = { status: "done", blockedReason: null, summary: "Added it.", departures: [], issues: [], decisions: [] };
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };

describe("list_cards and read_card in a card's sessions", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let other: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    other = makeRepo();
    hive = new Hive({
      db, hub: new EventHub(), git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-15",
    });
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    other.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const keys = (turn: FakeTurn) => Object.keys(turn.request.hiveTools ?? {});
  const READS = ["listCards", "readCard"];
  // A talk lane's own turns also make ideas (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md).
  const IDEAS = ["makeIdea", "makePhases", "ideasFor"];

  /** A card in Refine, its product owner's first turn running. */
  async function inRefine() {
    await hive.addProject(repo.root);
    const projectId = hive.board().projects[0]!.id;
    const card = hive.createCard(projectId, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    po.handlers.onSessionCreated();
    return { id: card.id, projectId, po };
  }

  /** A card in Spec with a spec on disk, its spec writer's first turn ended. */
  async function inSpec() {
    const r = await inRefine();
    await r.po.request.hiveTools!.writeBrief!(brief);
    await r.po.end();
    await hive.good(r.id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(r.id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    return { ...r, writer };
  }

  it("gives the product owner, spec writer, planner, developer and reviewer both, and the spec reviewer neither", async () => {
    const { id, po } = await inSpec();
    expect(keys(po)).toEqual(["writeBrief", "setStatus", ...READS, ...IDEAS]);
    expect(keys(lastOf("spec-writer"))).toEqual(["setStatus", ...READS, ...IDEAS]);

    hive.review(id);
    expect(keys(lastOf("spec-reviewer"))).toEqual([]);
    await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
    await hive.signoff(id);
    const planner = lastOf("planner");
    planner.handlers.onSessionCreated();
    expect(keys(planner)).toEqual(READS);

    await planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    expect(keys(developer)).toEqual(READS);
    expect(developer.request.taskTools).toBe(true);

    await developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === 1);
    expect(keys(lastOf("reviewer"))).toEqual(READS);
  });

  it("gives a keeper turn both through the spec writer's session", async () => {
    // Send back's pick is a keeper turn in the spec writer's session, with the feedback reader's instructions on top.
    const { id, writer } = await inSpec();
    db.updateCard(id, { lane: "tryit" });
    await hive.feedback(id, { text: "It crashes when there are no printers." });
    const keeper = lastOf("spec-writer");
    expect(keeper).not.toBe(writer);
    expect(keeper.request.sessionId).toBe(writer.request.sessionId);
    expect(keeper.request.message).toContain("Be the feedback-reader.");
    expect(keys(keeper)).toEqual(["setStatus", ...READS]);
  });

  it("gives the designer both", async () => {
    const { id, po } = await inRefine();
    await po.request.hiveTools!.writeBrief!(brief);
    await po.end();
    await hive.good(id);
    expect(lastOf("designer").request.role.name).toBe("designer");
    expect(keys(lastOf("designer"))).toEqual(["setMockup", "setStatus", ...READS, ...IDEAS]);
  });

  it("lists the project's cards with the card itself marked this card, and no idea's text", async () => {
    const { id, projectId, po } = await inRefine();
    const idea = hive.createCard(projectId, "Other", "Another idea.\nTwo lines.");
    const landed = hive.createCard(projectId, "Landed", "On main.");
    const binned = hive.createCard(projectId, "Binned", "In the bin.");
    db.updateCard(landed.id, { lane: "done" });
    db.addEvent(landed.id, "landed", { commit: "abc" }, "ev-landed", "2026-12-10T09:00:00.000Z");
    await hive.deleteCard(binned.id);

    const list = await po.request.hiveTools!.listCards!();
    expect(list.split("\n")).toEqual([
      "The project's cards, in board order (lane, then oldest first; Done last, on main, so they can't be waited for): " +
        "id · title · lane · this card · what it waits for · the day a Done card landed. read_card reads any card " +
        "on the list.",
      `- ${idea.id} · “Other” · Ideas`,
      `- ${id} · “${hive.card(id).title}” · Refine · this card`,
      `- ${landed.id} · “Landed” · Done · landed 2026-12-10`,
    ]);
  });

  it("reads another card of the project, Done included, and refuses another project's card or one in the bin", async () => {
    const { projectId, po } = await inRefine();
    const landed = hive.createCard(projectId, "Landed", "It landed.");
    db.updateCard(landed.id, { lane: "done" });
    const binned = hive.createCard(projectId, "Binned", "In the bin.");
    await hive.deleteCard(binned.id);
    await hive.addProject(other.root);
    const elsewhere = hive.createCard(hive.board().projects.find((p) => p.id !== projectId)!.id, "Elsewhere", "Other project.");
    const tools = po.request.hiveTools!;

    const read = await tools.readCard!({ card: landed.id });
    expect(read).toContain(`Id: ${landed.id}`);
    expect(read).toContain("Lane: Done");
    expect(read).toContain("It landed.");
    expect(await tools.readCard!({ card: elsewhere.id })).toBe(`Not done: there's no card ${elsewhere.id} in this project.`);
    expect(await tools.readCard!({ card: binned.id })).toBe(`Not done: there's no card ${binned.id} in this project.`);
    expect(await tools.readCard!({ card: "nope" })).toBe("Not done: there's no card nope in this project.");
  });

  it("still answers after Park, and says the card is gone once it's deleted for good", async () => {
    const { id, projectId, po } = await inRefine();
    const idea = hive.createCard(projectId, "Other", "Another idea.");
    const tools = po.request.hiveTools!;
    await hive.park(id);
    expect(hive.card(id).lane).toBe("ideas");
    expect(await tools.listCards!()).toContain(`- ${id} · “Font” · Ideas · this card`);
    expect(await tools.readCard!({ card: idea.id })).toContain(`Id: ${idea.id}`);

    await deleteForGood(hive, id);
    expect(await tools.listCards!()).toBe("Not done: this card is gone.");
    expect(await tools.readCard!({ card: idea.id })).toBe("Not done: this card is gone.");
  });

  // docs/specs/2026-12-15-list-anywhere-in-the-text.md: the product owner's first message names the idea's /hive words.
  describe("an idea with /hive:read or /hive:list anywhere in its text", () => {
    const READ = /The idea's text has \/hive:read in it: the person asks you to read each card named after a \/hive:read with read_card, by its id or, when it's named in words, after finding it with list_cards\. Do that before you write the brief\./;
    const LIST = /The idea's text has \/hive:list in it: the person asks you to list the project's cards with list_cards\. Do that before you write the brief\./;

    async function firstMessage(text: string) {
      await hive.addProject(repo.root);
      const projectId = hive.board().projects[0]!.id;
      const card = hive.createCard(projectId, "Font", text);
      await hive.moveCard(card.id, "refine");
      const message = runner.last.request.message;
      await waitFor(() => hive.card(card.id).setup?.status === "done");
      return message;
    }

    it("tells it to read the card, right after the idea's line", async () => {
      const text = "Builds on /hive:read abcd1234 ";
      const message = await firstMessage(text);
      expect(message).toMatch(READ);
      const lines = message.split("\n");
      const at = lines.indexOf(`The idea: ${text.trim()}`);
      expect(at).toBeGreaterThan(0);
      expect(lines[at + 1]).toBe("");
      expect(lines[at + 2]).toMatch(/^The idea's text has \/hive:read in it:/);
      expect(message).not.toMatch(LIST);
    });

    it("does so partway through a sentence too", async () => {
      expect(await firstMessage("please /hive:read x")).toMatch(READ);
    });

    it("tells it to list the cards for /Hive:List in any case", async () => {
      const message = await firstMessage("/Hive:List what's there");
      expect(message).toMatch(LIST);
      expect(message).not.toMatch(READ);
    });

    it("puts the list paragraph first, then the read paragraph", async () => {
      const message = await firstMessage("/hive:list and then /hive:read abcd1234");
      expect(message).toMatch(LIST);
      expect(message).toMatch(READ);
      expect(message.search(LIST)).toBeLessThan(message.search(READ));
    });

    it("still does when an image follows the word", async () => {
      const message = await firstMessage(joinImages("/hive:read", ["img1"]));
      expect(message).toContain(imageMarker("img1"));
      expect(message).toMatch(READ);
    });

    for (const text of ["/hive:readme", "Quote `/hive:read` here", "Make the font adjustable."]) {
      it(`says nothing for ${JSON.stringify(text)}`, async () => {
        const message = await firstMessage(text);
        expect(message).not.toMatch(READ);
        expect(message).not.toMatch(LIST);
      });
    }
  });

  describe("readWordsIn", () => {
    const none = { list: false, read: false };
    it("finds a word at the start, partway, after a newline and in any case", () => {
      expect(readWordsIn("/hive:read x")).toEqual({ list: false, read: true });
      expect(readWordsIn("see /hive:list")).toEqual({ list: true, read: false });
      expect(readWordsIn("see\n/hive:READ x")).toEqual({ list: false, read: true });
      expect(readWordsIn("/Hive:List")).toEqual({ list: true, read: false });
    });
    it("counts back-to-back words", () => {
      expect(readWordsIn("/hive:list /hive:read")).toEqual({ list: true, read: true });
    });
    it("ignores a word glued to something, quoted or opened", () => {
      expect(readWordsIn("x/hive:read")).toEqual(none);
      expect(readWordsIn("(/hive:read)")).toEqual(none);
      expect(readWordsIn("`/hive:read`")).toEqual(none);
      expect(readWordsIn("/hive:readme")).toEqual(none);
    });
  });
});
