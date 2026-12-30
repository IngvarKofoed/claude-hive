// make_idea and make_phases in a card's talk sessions (docs/specs/2026-12-30-refine-mockup-and-spec-can-make-ideas.md):
// the product owner, designer and spec writer get a card's variant, bound per turn by ideasOffered, adding plain ideas
// to the card's project with a linked note in the card's chat. Driven through a fake runner on a throwaway repo.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatItem } from "@hive/shared";
import { HiveDb, type CardRow } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, ideasOffered, originLine, withoutOriginLine } from "./hive";
import type { HiveTools, MakeCardIdeaInput, MakeCardPhasesInput, Role } from "./sessions/types";
import { FakeProbe, FakeRunner, makeRepo, makeSpecFormat, waitFor, type FakeTurn, type TempRepo } from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const oneFix = {
  status: "done", blockedReason: null, summary: "One fix.",
  findings: [{ kind: "fix", where: "Outcome", what: "A typo.", stakes: "", category: "clarity", options: [] }],
};
const REPEAT = "Not done: that idea was already added.";
const IDEA_KEYS = ["makeIdea", "makePhases", "ideasFor"];

describe("make_idea and make_phases in a card's talk sessions", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    hive = new Hive({
      db, hub: new EventHub(), git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-30",
    });
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const tools = (turn: FakeTurn): HiveTools => turn.request.hiveTools ?? {};
  const makeIdea = (turn: FakeTurn, input: MakeCardIdeaInput) => tools(turn).makeIdea!(input);
  const makePhases = (turn: FakeTurn, input: MakeCardPhasesInput) => tools(turn).makePhases!(input);
  const ideasOf = (projectId: string, except: string) =>
    db.listCards().filter((c) => c.projectId === projectId && c.id !== except);
  const notes = (id: string, lane: CardRow["lane"]) =>
    hive.card(id).chat.filter((c): c is Extract<ChatItem, { kind: "message" }> => c.kind === "message" && c.text.startsWith("Made "))
      .filter(() => hive.card(id).lane === lane);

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

  /** A card in Spec with a spec on disk, its spec writer's first turn running. */
  async function inSpec() {
    const r = await inRefine();
    await r.po.request.hiveTools!.writeBrief!(brief);
    await r.po.end();
    await hive.good(r.id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(r.id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    return { ...r, writer };
  }

  it("adds an out-of-scope idea waiting for nothing, with the origin line and a linked note in Refine's chat", async () => {
    const { id, projectId, po } = await inRefine();
    expect(tools(po).ideasFor).toBe("card");
    const answer = await makeIdea(po, { title: "Dark labels", text: "Labels should follow the dark theme." });
    const [idea] = ideasOf(projectId, id);
    expect(idea).toMatchObject({ lane: "ideas", title: "Dark labels", waitsFor: null, chatId: null });
    expect(idea!.ideaText).toBe(`Labels should follow the dark theme.\n\nCame up while shaping “Font”: /hive:read ${id}.`);
    expect(answer).toBe(`Made the idea “Dark labels”, id ${idea!.id}, in Ideas. It waits for nothing.`);
    const made = notes(id, "refine");
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ from: "hive", text: "Made an idea: Dark labels. It waits for nothing.", cardId: idea!.id });
  });

  it("makes a follow-up wait for this card, so Start on it is refused", async () => {
    const { id, projectId, po } = await inRefine();
    await makeIdea(po, { title: "Per-user size", text: "Remember the size per user.", waitsForThisCard: true });
    const [idea] = ideasOf(projectId, id);
    expect(idea!.waitsFor).toBe(id);
    await expect(hive.moveCard(idea!.id, "refine")).rejects.toThrow("Start waits until “Font” is on main.");
    expect(notes(id, "refine")[0]!.text).toBe("Made an idea: Per-user size. It waits for this card.");
  });

  it("splits the card in Spec: phases 2 and 3, chained from this card, one linked note each", async () => {
    const { id, projectId, writer } = await inSpec();
    const answer = await makePhases(writer, {
      phases: [{ title: "Per printer", text: "A size per printer." }, { title: "Per user", text: "A size per user." }],
    });
    const [two, three] = ideasOf(projectId, id);
    expect(two).toMatchObject({ title: "Per printer", waitsFor: id, chatId: null });
    expect(three).toMatchObject({ title: "Per user", waitsFor: two!.id, chatId: null });
    expect(three!.ideaText).toContain(`/hive:read ${id}.`);
    expect(notes(id, "spec").map((n) => [n.text, n.cardId])).toEqual([
      ["Made phase 2 of 3: Per printer. It waits for this card.", two!.id],
      ["Made phase 3 of 3: Per user. It waits for phase 2.", three!.id],
    ]);
    expect(answer).toContain(`2. “Per printer”, id ${two!.id}`);
    expect(answer).toContain(`3. “Per user”, id ${three!.id}`);
  });

  it("adds the same idea once: twice in a turn, after the brief retitles the card, and from a later lane", async () => {
    const { id, projectId, po } = await inRefine();
    const idea = { title: "Dark labels", text: "Labels should follow the dark theme." };
    await makeIdea(po, idea);
    expect(await makeIdea(po, { ...idea, text: `  ${idea.text}  ` })).toBe(REPEAT);
    await po.request.hiveTools!.writeBrief!(brief);
    expect(hive.card(id).title).toBe("Printer font size");
    expect(await makeIdea(po, idea)).toBe(REPEAT);
    await po.end();
    await hive.good(id, { skipMockup: true });
    const writer = runner.last;
    writer.handlers.onSessionCreated();
    expect(await makeIdea(writer, idea)).toBe(REPEAT);
    expect(await makePhases(writer, { phases: [{ title: "Other", text: "Another." }, idea] })).toBe(
      "Not done: that idea was already added (phase 3, “Dark labels”). Nothing was added.");
    expect(ideasOf(projectId, id)).toHaveLength(1);
    expect(notes(id, "spec")).toEqual([]);
  });

  it("allows a repeat of an idea that's in the bin", async () => {
    const { id, projectId, po } = await inRefine();
    const idea = { title: "Dark labels", text: "Labels should follow the dark theme." };
    await makeIdea(po, idea);
    const first = ideasOf(projectId, id)[0]!;
    await hive.deleteCard(first.id);
    expect(await makeIdea(po, idea)).toMatch(/^Made the idea “Dark labels”/);
    expect(ideasOf(projectId, id)).toHaveLength(1);
  });

  it("drops a note's link while its idea is in the bin, and brings it back on Restore", async () => {
    const { id, projectId, po } = await inRefine();
    await makeIdea(po, { title: "Dark labels", text: "Labels should follow the dark theme." });
    const idea = ideasOf(projectId, id)[0]!;
    const note = () => hive.card(id).chat.find((c) => c.kind === "message" && c.text.startsWith("Made an idea"))!;
    expect(note()).toMatchObject({ cardId: idea.id });
    await hive.deleteCard(idea.id);
    expect(note()).not.toHaveProperty("cardId");
    hive.restore(idea.id);
    expect(note()).toMatchObject({ cardId: idea.id });
  });

  it("binds the tools with the card's variant on Refine, Mockup and Spec turns, a review being applied included", async () => {
    const { id, po } = await inRefine();
    expect(Object.keys(tools(po))).toEqual(expect.arrayContaining(IDEA_KEYS));
    await po.request.hiveTools!.writeBrief!(brief);
    await po.end();
    await hive.good(id);
    expect(lastOf("designer").request.role.name).toBe("designer");
    expect(Object.keys(tools(lastOf("designer")))).toEqual(expect.arrayContaining(IDEA_KEYS));
    lastOf("designer").handlers.onSessionCreated();
    await lastOf("designer").end();
    await hive.good(id, { keep: false });
    await waitFor(() => hive.card(id).lane === "spec");
    const writer = lastOf("spec-writer");
    expect(Object.keys(tools(writer))).toEqual(expect.arrayContaining(IDEA_KEYS));
    const detail = hive.card(id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(id);
    expect(Object.keys(tools(lastOf("spec-reviewer")))).toEqual([]);
    await lastOf("spec-reviewer").end({ kind: "ok", report: oneFix });
    await waitFor(() => turnsOf("spec-writer").length === 2);
    expect(tools(lastOf("spec-writer")).ideasFor).toBe("card");
  });

  it("doesn't bind them on a spec writer turn during an amendment", async () => {
    const { id, writer } = await inSpec();
    await writer.end();
    db.updateCard(id, { amendment: "amendment-1" });
    hive.sendMessage(id, "Make the out-of-scope part an idea.");
    await waitFor(() => turnsOf("spec-writer").length === 2);
    const turn = lastOf("spec-writer");
    expect(tools(turn).makeIdea).toBeUndefined();
    expect(tools(turn).makePhases).toBeUndefined();
    expect(tools(turn).ideasFor).toBeUndefined();
    expect(tools(turn).listCards).toBeDefined();
  });

  it("ideasOffered: only a talk lane's own session, never the keeper's turn or an amendment's", () => {
    const card = (fields: Partial<CardRow>) => ({ lane: "spec", judging: null, amendment: null, ...fields }) as CardRow;
    for (const lane of ["refine", "mockup", "spec"] as const) expect(ideasOffered(card({ lane }), { lane })).toBe(true);
    for (const lane of ["ideas", "plan", "build", "check", "tryit", "ship"] as const) {
      expect(ideasOffered(card({ lane }), { lane })).toBe(false);
    }
    expect(ideasOffered(card({ lane: "spec" }), { lane: "refine" })).toBe(false);
    expect(ideasOffered(card({ judging: { kind: "batch", issueIds: [] } }), { lane: "spec" })).toBe(false);
    expect(ideasOffered(card({ amendment: "a" }), { lane: "spec" })).toBe(false);
  });

  it("refuses a bound call once the card moved to Plan, was parked or is going to the bin, adding nothing", async () => {
    const { id, projectId, writer } = await inSpec();
    const idea = { title: "Dark labels", text: "Labels should follow the dark theme." };
    db.updateCard(id, { lane: "plan" });
    expect(await makeIdea(writer, idea)).toBe("Not done: the card has moved on.");
    db.updateCard(id, { lane: "spec" });
    db.updateCard(id, { amendment: "a" });
    expect(await makePhases(writer, { phases: [idea] })).toBe("Not done: the card has moved on.");
    db.updateCard(id, { amendment: null });
    const deleting = hive.deleteCard(id);
    expect(await makeIdea(writer, idea)).toBe("Not done: the card is going to the bin.");
    await writer.end();
    await deleting;
    expect(await makeIdea(writer, idea)).toBe("Not done: the card was parked.");
    expect(ideasOf(projectId, id)).toEqual([]);
    expect(db.eventsOf(id, ["chat"], { all: true }).filter((e) => typeof e.data.cardId === "string")).toEqual([]);
  });

  it("refuses a bound call after Park", async () => {
    const { id, projectId, po } = await inRefine();
    const parking = hive.park(id);
    await po.end();
    await parking;
    expect(await makeIdea(po, { title: "Dark labels", text: "Labels." })).toBe("Not done: the card was parked.");
    expect(ideasOf(projectId, id)).toEqual([]);
  });

  it("strips only the hive's own origin line", () => {
    const card = { id: "c1", title: "Font “big”" };
    expect(withoutOriginLine(`Some words.\n\n${originLine(card)}`)).toBe("Some words.");
    expect(withoutOriginLine("Came up while shaping things: a thought.")).toBe("Came up while shaping things: a thought.");
  });
});
