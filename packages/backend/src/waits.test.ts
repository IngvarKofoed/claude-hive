// Ideas that wait for another card (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md): the pick check
// on add and edit, the picker's options, Start refused while an idea waits, ready ideas on Home, and the product owner's
// first message about the card the idea waited for. Driven through a fake runner on a throwaway repo; cards the tests
// need in a later lane are placed there straight in the database.
import { realpathSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HiveEvent, Lane } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { parkWaitTarget } from "./board/waits";
import { Hive, HttpError } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";

describe("ideas that wait for another card", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let other: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let events: HiveEvent[];
  let projectId: string;
  let otherProjectId: string;

  const role = (name: string): Role => ({ name, model: "opus", kind: "conversation", instructions: `Be the ${name}.` });

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    other = makeRepo();
    events = [];
    const hub = new EventHub();
    hub.subscribe((e) => events.push(e));
    hive = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-12-01", ports: fakePorts(), apps: fakeApps(),
    });
    await hive.addProject(repo.root);
    await hive.addProject(other.root);
    const projects = hive.board().projects;
    projectId = projects.find((p) => p.path === realpathSync(repo.root))!.id;
    otherProjectId = projects.find((p) => p.path === realpathSync(other.root))!.id;
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    other.cleanup();
    format.cleanup();
    db.close();
  });

  /** A card placed in `lane`, as if it had got there. */
  function cardIn(lane: Lane, title: string, project = projectId) {
    const card = hive.createCard(project, title, `${title}, as an idea.`);
    if (lane !== "ideas") db.updateCard(card.id, { lane, state: lane === "done" ? "needs-you" : "working" });
    return card.id;
  }

  const idea = (title: string, waitsFor?: string) => hive.createCard(projectId, title, `${title}, as an idea.`, null, undefined, waitsFor).id;

  /** The status and words a call is refused with. */
  async function refusal(call: () => unknown): Promise<[number, string]> {
    try {
      await call();
    } catch (error) {
      if (error instanceof HttpError) return [error.status, error.message];
      throw error;
    }
    throw new Error("It wasn't refused.");
  }

  describe("the pick check", () => {
    it("adds an idea that waits for a card of its project, and the summary carries the link", () => {
      const a = cardIn("build", "Phase 1");
      const b = idea("Phase 2", a);
      expect(db.getCard(b)!.waitsFor).toBe(a);
      expect(hive.board().cards.find((c) => c.id === b)!.waitsFor).toEqual({ id: a, title: "Phase 1", lane: "build" });
      // The card it waits for is told too, so its page can list the idea.
      expect(events).toContainEqual({ type: "card.updated", card: expect.objectContaining({ id: a }) });
    });

    it("refuses a gone card, a card being deleted, another project's card, and one on main, in the spec's words", async () => {
      const add = (waitsFor: string) => () => hive.createCard(projectId, "B", "An idea.", null, undefined, waitsFor);
      expect(await refusal(add("no-such-card"))).toEqual([409, "That card is gone."]);
      const elsewhere = cardIn("build", "Elsewhere", otherProjectId);
      expect(await refusal(add(elsewhere))).toEqual([409, "An idea can only wait for a card of its own project."]);
      const landed = cardIn("done", "Landed");
      expect(await refusal(add(landed))).toEqual([409, "That card is on main already."]);
      const going = cardIn("build", "Going");
      (hive as unknown as { deleting: Set<string> }).deleting.add(going);
      expect(await refusal(add(going))).toEqual([409, "That card is gone."]);
      // Nothing was added by any of them.
      expect(hive.board().cards.filter((c) => c.title === "B")).toEqual([]);
    });

    it("checks in the spec's order: a gone card wins over everything, then the project, then Done", async () => {
      const landedElsewhere = cardIn("done", "Landed elsewhere", otherProjectId);
      const add = () => hive.createCard(projectId, "B", "An idea.", null, undefined, landedElsewhere);
      expect(await refusal(add)).toEqual([409, "An idea can only wait for a card of its own project."]);
    });

    it("refuses an edit that makes A wait for B while B waits for A, and A waiting for itself", async () => {
      const a = idea("A");
      const b = idea("B", a);
      const c = idea("C", b);
      expect(await refusal(() => hive.updateIdea(a, { title: "A", text: "A, as an idea.", waitsFor: b })))
        .toEqual([409, "That would make the ideas wait for each other."]);
      // Through another idea, too.
      expect(await refusal(() => hive.updateIdea(a, { title: "A", text: "A, as an idea.", waitsFor: c })))
        .toEqual([409, "That would make the ideas wait for each other."]);
      expect(await refusal(() => hive.updateIdea(a, { title: "A", text: "A, as an idea.", waitsFor: a })))
        .toEqual([409, "That would make the ideas wait for each other."]);
      expect(db.getCard(a)!.waitsFor).toBeNull();
    });

    it("keeps the link when an edit leaves it out, clears it with null, and sets a new one", () => {
      const x = cardIn("build", "X");
      const y = cardIn("check", "Y");
      const a = idea("A", x);
      hive.updateIdea(a, { title: "A again", text: "Still A." });
      expect(db.getCard(a)!.waitsFor).toBe(x);
      events.length = 0;
      hive.updateIdea(a, { title: "A again", text: "Still A.", waitsFor: y });
      expect(db.getCard(a)!.waitsFor).toBe(y);
      // Both ends of the changed link are told.
      const updated = events.flatMap((e) => (e.type === "card.updated" ? [e.card.id] : []));
      expect(updated).toEqual(expect.arrayContaining([a, x, y]));
      hive.updateIdea(a, { title: "A again", text: "Still A.", waitsFor: null });
      expect(db.getCard(a)!.waitsFor).toBeNull();
    });

    it("saves a ready idea as it is: its current card, now on main, is never refused", () => {
      const a = cardIn("build", "Phase 1");
      const b = idea("Phase 2", a);
      db.updateCard(a, { lane: "done" });
      expect(hive.updateIdea(b, { title: "Phase 2, reworded", text: "Better words.", waitsFor: a }).title).toBe("Phase 2, reworded");
      expect(db.getCard(b)!.waitsFor).toBe(a);
    });

    it("refuses a waitsFor that isn't an id or null", async () => {
      const a = idea("A");
      expect((await refusal(() => hive.updateIdea(a, { title: "A", text: "A.", waitsFor: 3 as unknown as string })))[0]).toBe(400);
    });
  });

  describe("the picker's options", () => {
    it("lists the project's cards in lane order and oldest first, without the idea, and without Done or other projects", () => {
      const build1 = cardIn("build", "Build one");
      const refine = cardIn("refine", "Refining");
      const build2 = cardIn("build", "Build two");
      cardIn("done", "Landed");
      cardIn("build", "Elsewhere", otherProjectId);
      const a = idea("A");
      const b = idea("B", a);
      expect(hive.waitOptions(projectId, a).options).toEqual([
        { id: b, title: "B", lane: "ideas", loop: true },
        { id: refine, title: "Refining", lane: "refine", loop: false },
        { id: build1, title: "Build one", lane: "build", loop: false },
        { id: build2, title: "Build two", lane: "build", loop: false },
      ]);
      // A new idea, with nothing waiting for it: every card is a fair pick.
      expect(hive.waitOptions(projectId).options.map((o) => [o.title, o.loop])).toEqual([
        ["A", false], ["B", false], ["Refining", false], ["Build one", false], ["Build two", false],
      ]);
    });

    it("keeps the idea's current card once it's in Done, and leaves out cards being deleted", () => {
      const a = cardIn("build", "Phase 1");
      const going = cardIn("build", "Going");
      const b = idea("Phase 2", a);
      db.updateCard(a, { lane: "done" });
      (hive as unknown as { deleting: Set<string> }).deleting.add(going);
      expect(hive.waitOptions(projectId, b).options).toEqual([{ id: a, title: "Phase 1", lane: "done", loop: false }]);
    });

    it("answers 404 for a project or idea that isn't there", async () => {
      expect((await refusal(() => hive.waitOptions("nope")))[0]).toBe(404);
      expect((await refusal(() => hive.waitOptions(projectId, "nope")))[0]).toBe(404);
    });
  });

  describe("Start while the idea waits", () => {
    it("is refused with Start's words, leaving the idea in Ideas with no branch and no moveError", async () => {
      const a = cardIn("build", "Phase 1");
      const b = idea("Phase 2", a);
      expect(await refusal(() => hive.moveCard(b, "refine"))).toEqual([409, "Start waits until “Phase 1” is on main."]);
      const card = db.getCard(b)!;
      expect(card).toMatchObject({ lane: "ideas", branch: null, worktreePath: null, moveError: null });
      expect(repo.git("branch", "--list")).not.toContain("hive/");
    });

    it("refuses Add & start with a Waits for before anything is added", async () => {
      const a = cardIn("build", "Phase 1");
      const before = db.listCards().length;
      expect(await refusal(() => hive.createAndStart(projectId, "Phase 2", "Next.", null, undefined, a)))
        .toEqual([409, "Start waits until “Phase 1” is on main."]);
      expect(db.listCards()).toHaveLength(before);
    });

    it("moves to Refine once the card it waits for is on main, and once it's gone", async () => {
      const a = cardIn("build", "Phase 1");
      const b = idea("Phase 2", a);
      db.updateCard(a, { lane: "done" });
      await hive.moveCard(b, "refine");
      expect(db.getCard(b)!.lane).toBe("refine");

      const c = cardIn("build", "Phase 3");
      const d = idea("Phase 4", c);
      db.updateCard(c, { lane: "done" });
      db.deleteCard(c);
      await hive.moveCard(d, "refine");
      expect(db.getCard(d)!.lane).toBe("refine");
    });

    it("sends a waiting idea's card.updated with the card it waits for, so its chip follows", () => {
      const a = cardIn("build", "Phase 1");
      const b = idea("Phase 2", a);
      events.length = 0;
      (hive as unknown as { emitCard(id: string): void }).emitCard(a);
      expect(events.map((e) => (e.type === "card.updated" ? e.card.id : e.type))).toEqual([a, b]);
    });
  });

  describe("ready, on Home", () => {
    it("lists an idea whose card is on main as ready, with Start and its text", () => {
      const a = cardIn("build", "Phase 1");
      const b = idea("Phase 2", a);
      expect(hive.forYou().items.map((i) => i.card.id)).not.toContain(b);
      db.updateCard(a, { lane: "done" });
      const entry = hive.forYou().items.find((i) => i.card.id === b)!;
      expect(entry).toMatchObject({
        kind: "ready", text: "“Phase 1” is on main. Start it when you're ready.", idea: "Phase 2, as an idea.",
      });
      expect(entry.actions.map((action) => [action.id, action.enabled])).toEqual([["start", true]]);
    });

    it("says the card is on main when it's gone", () => {
      const a = cardIn("done", "Phase 1");
      const b = idea("Phase 3");
      db.updateCard(b, { waitsFor: a });
      db.deleteCard(a);
      expect(hive.forYou().items.find((i) => i.card.id === b)?.text)
        .toBe("The card it waited for is on main. Start it when you're ready.");
    });

    it("leaves out an idea that still waits, one whose link was cleared, and one with no link", () => {
      const a = cardIn("build", "Phase 1");
      const waiting = idea("Waiting", a);
      const cleared = cardIn("build", "Landed");
      const c = idea("Cleared", cleared);
      db.updateCard(cleared, { lane: "done" });
      hive.updateIdea(c, { title: "Cleared", text: "No link now.", waitsFor: null });
      idea("Plain");
      expect(hive.forYou().items.filter((i) => i.card.lane === "ideas").map((i) => i.card.id)).toEqual([]);
      expect(waiting).toBeTruthy();
    });

    it("gives every other entry no idea text", () => {
      const a = cardIn("tryit", "Trying");
      db.updateCard(a, { state: "needs-you" });
      expect(hive.forYou().items.find((i) => i.card.id === a)!.idea).toBeNull();
    });
  });

  describe("the product owner reads the earlier card", () => {
    async function startAfter(a: string) {
      const b = idea("Phase 2", a);
      db.updateCard(a, { lane: "done", specPath: "docs/specs/2026-12-01-phase-1.md" });
      await hive.moveCard(b, "refine");
      return runner.last.request.message;
    }

    it("names the spec's path and your Try it feedback, oldest first", async () => {
      const a = cardIn("build", "Phase 1");
      db.addEvent(a, "feedback", { text: "The list is too long." }, "f1", "2026-12-01T10:00:00.000Z");
      db.addEvent(a, "feedback", { text: "Sort it by name." }, "f2", "2026-12-01T11:00:00.000Z");
      const message = await startAfter(a);
      expect(message).toContain("This idea waited for “Phase 1”, which is now on main.");
      expect(message).toContain("Its spec is at docs/specs/2026-12-01-phase-1.md in your worktree, which was branched from that main.");
      expect(message).toContain("- The list is too long.\n- Sort it by name.");
      expect(message).toContain("Read them before you write the brief: what the person learned trying it may change this idea.");
    });

    it("puts the /hive:read sentence before the earlier card's paragraph", async () => {
      const a = cardIn("build", "Phase 1");
      const b = hive.createCard(projectId, "Phase 2", "/hive:read abcd1234 Use its layout.", null, undefined, a).id;
      db.updateCard(a, { lane: "done", specPath: "docs/specs/2026-12-01-phase-1.md" });
      await hive.moveCard(b, "refine");
      const message = runner.last.request.message;
      const read = message.indexOf("The idea's text has /hive:read in it:");
      expect(read).toBeGreaterThan(-1);
      expect(read).toBeLessThan(message.indexOf("This idea waited for"));
    });

    it("says you accepted it without feedback when there was none", async () => {
      const message = await startAfter(cardIn("build", "Phase 1"));
      expect(message).toContain("(You accepted it without feedback.)");
    });

    it("has no paragraph when the card it waited for is gone", async () => {
      const a = cardIn("done", "Phase 1");
      const b = idea("Phase 2");
      db.updateCard(b, { waitsFor: a });
      db.deleteCard(a);
      await hive.moveCard(b, "refine");
      expect(runner.last.request.message).not.toContain("This idea waited for");
      await waitFor(() => hive.card(b).setup?.status === "done");
    });
  });

  // docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, Park
  describe("parkWaitTarget", () => {
    const target = (pick: string, ideaId: string, deleting: ReadonlySet<string> = new Set()) =>
      parkWaitTarget(pick, { ideaId, projectId, cards: db.listCards(), deleting })?.id ?? null;

    it("gives a card still under way, and one that landed meanwhile", () => {
      const parked = cardIn("plan", "Beer");
      const building = cardIn("build", "Editor");
      const landed = cardIn("done", "Landed");
      expect(target(building, parked)).toBe(building);
      expect(target(landed, parked)).toBe(landed);
    });

    it("gives nothing for a gone card, one being deleted, another project's card, or a loop", () => {
      const parked = cardIn("plan", "Beer");
      const building = cardIn("build", "Editor");
      const elsewhere = cardIn("build", "Elsewhere", otherProjectId);
      const after = idea("After beer", parked);
      expect(target("no-such-card", parked)).toBeNull();
      expect(target(building, parked, new Set([building]))).toBeNull();
      expect(target(elsewhere, parked)).toBeNull();
      expect(target(parked, parked)).toBeNull();
      expect(target(after, parked)).toBeNull();
    });
  });
});
