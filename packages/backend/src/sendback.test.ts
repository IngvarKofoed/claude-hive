// Send back from Try it, and amendments (docs/specs/2026-11-28-try-it-send-back.md), driven through a fake runner on a
// throwaway repo.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { joinImages, type HiveEvent, type PendingItem, type SendBackPoint } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { feedbackReading } from "./history/feedbackReading";
import { fakePorts } from "./preview/ports";
import type { Effort, Role } from "./sessions/types";
import { AMENDMENT_SCHEMA, REVIEW_SCHEMA, SEND_BACK_SCHEMA } from "./spec/reports";
import {
  FakeProbe, FakeRunner, type FakeTurn, holdOnce, makeRepo, makeSpecFormat, TINY_PNG, waitedForYou, waitFor, type TempRepo,
} from "./testing";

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
const built = { status: "done", blockedReason: null, summary: "Added a font size per printer.", departures: [], issues: [], decisions: [] };
const passing = { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] };
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };

const limit: SendBackPoint = { what: "The limit should be 32, not 24", kind: "spec", why: "The spec says 24." };
const crash: SendBackPoint = { what: "It crashes with no printers", kind: "bug", why: "The spec covers no printers." };
const reading = (points: SendBackPoint[]) => ({ status: "done", blockedReason: null, reason: "One point changes the spec.", points });
const amended = (review: boolean) => ({
  status: "done", blockedReason: null, summary: "The limit is now 32.", review,
  reason: review ? "It changes the Outcome." : "A one-line change.",
});
const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

describe("Send back and amendments", () => {
  let db: HiveDb;
  let hub: EventHub;
  let events: HiveEvent[];
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let ports: ReturnType<typeof fakePorts>;
  /** Makes the amendment's sign-off commit fail, as a held index.lock would. */
  let failAmendmentCommit: boolean;
  /** Hold a spec commit, or the amendment's diff, to stand in the middle of it. */
  let commitHold: ReturnType<typeof holdOnce<[string, string, string]>>;
  let diffHold: ReturnType<typeof holdOnce<[string, string, string]>>;

  // Each riding role's own effort, so a test can tell whose a turn carries (docs/specs/2026-12-30-set-effort-per-role.md).
  const EFFORTS_BY_ROLE: Record<string, Effort> = { "spec-writer": "xhigh", "feedback-reader": "medium", "spec-amender": "high" };
  const role = (name: string): Role => ({
    name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.`,
    ...(EFFORTS_BY_ROLE[name] ? { effort: EFFORTS_BY_ROLE[name] } : {}),
  });
  const newHive = () =>
    new Hive({
      db, hub, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-28", ports,
      git: {
        ...git,
        commitFile: async (worktree: string, path: string, message: string) => {
          await commitHold.pass(worktree, path, message);
          if (failAmendmentCommit && message.includes("amendment")) throw new Error("Unable to create index.lock");
          return git.commitFile(worktree, path, message);
        },
        diffFile: async (worktree: string, commit: string, path: string) => {
          await diffHold.pass(worktree, commit, path);
          return git.diffFile(worktree, commit, path);
        },
      },
    });
  const holdSpecCommit = () => commitHold.arm((_worktree, _path, message) => message.startsWith("Spec: "));

  beforeEach(() => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    events = [];
    hub.subscribe((e) => events.push(e));
    commitHold = holdOnce();
    diffHold = holdOnce();
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    ports = fakePorts();
    failAmendmentCommit = false;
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
  const notes = (id: string) => hive.card(id).chat.flatMap((c) => (c.kind === "message" && c.from === "hive" ? [c.text] : []));
  const amendmentOf = (id: string) => db.amendmentsFor(id).at(-1)!;
  const feedbackRows = (id: string) => db.eventsOf(id, ["feedback"]).map((r) => r.data);

  /** A card in Try it: signed off, built, and a clean Check round. */
  async function inTryIt() {
    await hive.addProject(repo.root);
    const card = hive.createCard(hive.board().projects[0]!.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(card.id);
    const specFile = join(detail.worktreePath!, detail.spec!.path);
    writeFileSync(specFile, "# Printer font size\n\nThe limit is 24.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(card.id);
    await runner.last.end({ kind: "ok", report: noFindings });
    await hive.signoff(card.id);
    const planner = runner.last;
    planner.handlers.onSessionCreated();
    await planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    await developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === 1);
    await lastOf("reviewer").end({ kind: "ok", report: passing });
    await waitFor(() => hive.card(card.id).lane === "tryit");
    return { id: card.id, worktree: detail.worktreePath!, specFile, writer, developer };
  }

  /** Send back with the keeper's reading; resolves once the card has left Try it, or the pick failed. */
  async function sendBack(id: string, text: string, points: SendBackPoint[]) {
    await hive.feedback(id, { text });
    const reader = lastOf("spec-writer");
    const before = turnsOf("spec-writer").length + turnsOf("developer").length;
    await reader.end({ kind: "ok", report: reading(points) });
    await waitFor(() => turnsOf("spec-writer").length + turnsOf("developer").length > before);
    return reader;
  }

  /** A card in Spec on Amendment 1, its amendment turn running; the spec file already says 32. */
  async function amending(points: SendBackPoint[] = [limit]) {
    const s = await inTryIt();
    await sendBack(s.id, "The limit should be 32, not 24.", points);
    writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 32.\n\n## Amendments\n\n- 2026-11-28: The limit is 32.\n");
    return { ...s, amender: lastOf("spec-writer") };
  }

  async function signedOffOnItsOwn(id: string, amender: FakeTurn, review = false) {
    const planners = turnsOf("planner").length;
    await amender.end({ kind: "ok", report: amended(review) });
    if (review) {
      await waitFor(() => turnsOf("spec-reviewer").length === 2);
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
    }
    await waitFor(() => turnsOf("planner").length === planners + 1);
    return lastOf("planner");
  }

  describe("the pick", () => {
    it("reads your words as a keeper turn that edits nothing, while the card stays in Try it", async () => {
      const { id, writer } = await inTryIt();
      // Send back always carries words: the spec keeper's questions are answered in Check.
      await expect(hive.feedback(id, { text: "  " })).rejects.toThrow("Write what's wrong first.");
      await hive.feedback(id, { text: "The limit should be 32, not 24." });
      const reader = lastOf("spec-writer");
      expect(hive.card(id)).toMatchObject({ lane: "tryit", state: "working", sendBack: { text: "The limit should be 32, not 24." } });
      expect(reader.request.sessionId).toBe(writer.request.sessionId);
      expect(reader.request.outputFormat).toBe(SEND_BACK_SCHEMA);
      expect(reader.request.effort).toBe("medium"); // the feedback reader's, not the spec writer's
      expect(reader.request.message.startsWith("Be the feedback-reader.")).toBe(true);
      expect(reader.request.message).toContain("The limit should be 32, not 24.");
      expect(reader.request.message).toContain(hive.card(id).specPath!);
      expect(notes(id)).toContain("The spec keeper is reading your feedback.");
      const decision = await reader.handlers.canUseTool("AskUserQuestion", { questions: [] }, new AbortController().signal);
      expect(decision).toMatchObject({ behavior: "deny" });
    });

    it("sends a bug to Build at once, with the keeper's reading in Build's chat", async () => {
      const { id } = await inTryIt();
      await sendBack(id, "It crashes with no printers.", [crash]);
      const card = hive.card(id);
      expect(card).toMatchObject({ lane: "build", sendBack: null, amendment: null, feedback: "It crashes with no printers." });
      expect(notes(id)).toContain(
        "The spec keeper read your feedback: One point changes the spec. Bug: It crashes with no printers (The spec covers no printers).",
      );
      expect(db.amendmentsFor(id)).toHaveLength(0);
      // The keeper's reading is kept on the feedback row, with no status.
      const row = feedbackRows(id).at(-1);
      expect(row).toEqual({ text: "It crashes with no printers.", reading: { reason: "One point changes the spec.", points: [crash] } });
      expect(feedbackReading(row)).toEqual({ kind: "read", reason: "One point changes the spec.", points: [crash] });
    });

    it("keeps the keeper's reading on the amendment's feedback row, its points in the amendment's order", async () => {
      const { id } = await inTryIt();
      await sendBack(id, "The limit should be 32, and it crashes.", [limit, crash]);
      const row = feedbackRows(id).at(-1);
      expect(row).toEqual({
        text: "The limit should be 32, and it crashes.", amendment: amendmentOf(id).id,
        reading: { reason: "One point changes the spec.", points: [limit, crash] },
      });
      expect(amendmentOf(id).points).toEqual([limit, crash]);
      expect(feedbackReading(row)).toMatchObject({ kind: "read", points: amendmentOf(id).points });
    });

    it("stores the keeper's reason as given, without a final period", async () => {
      const { id } = await inTryIt();
      await hive.feedback(id, { text: "It crashes with no printers." });
      await lastOf("spec-writer").end({ kind: "ok", report: { ...reading([crash]), reason: "it changes the spec" } });
      await waitFor(() => turnsOf("developer").length === 2);
      expect(feedbackRows(id).at(-1)).toEqual({ text: "It crashes with no printers.", reading: { reason: "it changes the spec", points: [crash] } });
    });

    it("on a failed pick offers Retry, Back to Build and Back to Spec, and holds Accept until Edit clears it", async () => {
      const { id } = await inTryIt();
      await hive.feedback(id, { text: "The limit should be 32, not 24." });
      const reader = lastOf("spec-writer");
      await reader.end({ kind: "ok" });
      await waitFor(() => hive.card(id).state === "needs-you");
      expect(hive.card(id).chat.at(-1)).toMatchObject({
        kind: "error", message: "The spec keeper didn't say where your feedback goes.", actions: ["retry", "back-to-build", "back-to-spec"],
      });
      await expect(hive.accept(id)).rejects.toMatchObject({ status: 409, message: "Send your feedback, or edit it away first." });

      hive.retry(id);
      const again = lastOf("spec-writer");
      expect(again.request.message).toBe(reader.request.message);
      expect(again.request.outputFormat).toBe(SEND_BACK_SCHEMA);
      await again.end({ kind: "error", message: "Not logged in" });
      await waitFor(() => hive.card(id).state === "needs-you");

      hive.editSendBack(id);
      expect(hive.card(id)).toMatchObject({ lane: "tryit", sendBack: null });
      // The failed pick's buttons go: its error line is no longer the last.
      expect(hive.card(id).chat.at(-1)).toMatchObject({ kind: "message", text: "Your feedback is back in the box." });
      await hive.accept(id);
      expect(hive.card(id).lane).toBe("ship");
    });

    it("Back to Build after a failed pick records no reading", async () => {
      const { id } = await inTryIt();
      await hive.feedback(id, { text: "It crashes with no printers." });
      await lastOf("spec-writer").end({ kind: "ok" });
      await waitFor(() => hive.card(id).state === "needs-you");
      await hive.backToBuild(id);
      const row = feedbackRows(id).at(-1);
      expect(row).toEqual({ text: "It crashes with no printers.", reading: null });
      expect(feedbackReading(row)).toEqual({ kind: "no-reading" });
    });

    it("Back to Spec after a failed pick opens an amendment with your stored words", async () => {
      const { id } = await inTryIt();
      await hive.feedback(id, { text: "The limit should be 32, not 24." });
      await lastOf("spec-writer").end({ kind: "ok", report: { status: "blocked", blockedReason: "No spec found.", reason: "", points: [] } });
      await waitFor(() => hive.card(id).state === "needs-you");
      const turns = turnsOf("spec-writer").length;
      await hive.backToSpec(id);
      await waitFor(() => turnsOf("spec-writer").length === turns + 1);
      expect(hive.card(id)).toMatchObject({ lane: "spec", sendBack: null, amendment: { n: 1, words: "The limit should be 32, not 24.", points: [] } });
      expect(lastOf("spec-writer").request.outputFormat).toBe(AMENDMENT_SCHEMA);
      expect(feedbackRows(id).at(-1)).toEqual({ text: "The limit should be 32, not 24.", amendment: amendmentOf(id).id, reading: null });
    });

    it("resumes a pick cut off by a restart", async () => {
      const { id } = await inTryIt();
      await hive.feedback(id, { text: "The limit should be 32, not 24." });
      const reader = lastOf("spec-writer");
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(runner.last.request.sessionId).toBe(reader.request.sessionId);
      expect(runner.last.request.message).toMatch(/Finish reading the person's feedback/);
      expect(runner.last.request.outputFormat).toBe(SEND_BACK_SCHEMA);
      expect(hive.card(id).lane).toBe("tryit");
      restarted.close();
    });
  });

  // docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md: a screenshot travels with your words.
  describe("with a screenshot", () => {
    it("reaches the spec keeper's pick and the developer as its marker, the image the card's", async () => {
      const { id } = await inTryIt();
      const a = hive.images.add(TINY_PNG).id;
      const words = joinImages("It crashes here.", [a]);
      const reader = await sendBack(id, words, [crash]);
      expect(reader.request.message).toContain(words);
      expect(db.getImage(a)!.owner).toEqual({ kind: "card", id });
      await waitFor(() => turnsOf("developer").length === 2);
      expect(lastOf("developer").request.message).toContain(`[[image:${a}]]`);
    });

    it("reaches the spec amender in Amendment.words, and the Spec note says it in words", async () => {
      const { id } = await inTryIt();
      const a = hive.images.add(TINY_PNG).id;
      await sendBack(id, joinImages("The limit should be 32.", [a]), [limit]);
      expect(amendmentOf(id).words).toBe(joinImages("The limit should be 32.", [a]));
      expect(lastOf("spec-writer").request.message).toContain(`[[image:${a}]]`);
      expect(notes(id)).toContain("Amendment 1, from your Try it feedback: The limit should be 32.\n\n(image)");
    });

    it("sends images alone", async () => {
      const { id } = await inTryIt();
      const a = hive.images.add(TINY_PNG).id;
      await hive.feedback(id, { text: joinImages("", [a]) });
      expect(hive.card(id).sendBack).toEqual({ text: `[[image:${a}]]` });
    });
  });

  describe("an amendment", () => {
    it("opens in Spec as Amendment 1, keeps your words for the developer, and starts the amendment turn", async () => {
      const s = await inTryIt();
      const stops = ports.stopped.length;
      await sendBack(s.id, "The limit should be 32, not 24, and it crashes with no printers.", [limit, crash]);
      const card = hive.card(s.id);
      expect(card).toMatchObject({
        lane: "spec", sendBack: null, feedback: "The limit should be 32, not 24, and it crashes with no printers.",
        amendment: { n: 1, points: [limit, crash], summary: null, signedOff: null },
      });
      expect(db.getCard(s.id)!.keeperFixes).toBeNull();
      expect(ports.stopped.length).toBeGreaterThan(stops);

      const amender = lastOf("spec-writer");
      expect(amender.request.sessionId).toBe(s.writer.request.sessionId);
      expect(amender.request.outputFormat).toBe(AMENDMENT_SCHEMA);
      expect(amender.request.effort).toBe("high"); // the spec amender's, not the spec writer's
      expect(amender.request.message.startsWith("Be the spec-amender.")).toBe(true);
      expect(amender.request.message).toContain("This is Amendment 1 to the signed-off spec");
      expect(amender.request.message).toContain(`- spec: ${limit.what} (${limit.why})`);
      expect(amender.request.message).toContain(`- bug: ${crash.what} (${crash.why})`);
      expect(amender.request.message).toContain("Today is 2026-11-28");
      expect(notes(s.id)).toContain("Amendment 1, from your Try it feedback: The limit should be 32, not 24, and it crashes with no printers.");
      amender.handlers.onTextBlock("Changing the limit.");
      expect(hive.card(s.id).chat.at(-1)).toMatchObject({ from: "spec-writer", text: "Changing the limit." });
    });

    it("signs off on its own when the spec writer skips review; the planner plans what's left, the developer builds it", async () => {
      const s = await amending([limit, crash]);
      const planner = await signedOffOnItsOwn(s.id, s.amender);
      expect(hive.card(s.id).lane).toBe("plan");
      expect(sh(s.worktree, "log", "-1", "--format=%s")).toBe("Spec: Printer font size, amendment 1");
      expect(amendmentOf(s.id)).toMatchObject({ step: "plan", signedOff: "auto", reviewed: false, summary: "The limit is now 32." });
      const spec = hive.card(s.id).pastChats.spec!.flatMap((c) => (c.kind === "message" ? [c.text] : []));
      expect(spec).toContain("Amendment 1 signed off on its own, review skipped: A one-line change.");
      expect(planner.request.message).toMatch(/^This is Amendment 1 to the spec at .*: The limit is now 32\./);
      expect(planner.request.message).toContain("Plan only what's left");
      expect(planner.request.message).toContain("+The limit is 32.");
      expect(planner.request.message).toContain("-The limit is 24.");

      await planner.end({ kind: "ok", report: plan });
      await waitFor(() => turnsOf("developer").length === 2);
      const developer = lastOf("developer");
      expect(developer.request.sessionId).toBe(s.developer.request.sessionId);
      expect(developer.request.message).toMatch(/^This is Amendment 1: The limit is now 32\./);
      expect(developer.request.message).toContain("The person's Try it feedback, which also had these points:");
      expect(developer.request.message).toContain("The plan:");
      expect(notes(s.id)).not.toContain("Sent back from Try it: The limit should be 32, not 24.");
      expect(amendmentOf(s.id).step).toBe("after");

      await developer.end({ kind: "ok", report: built });
      await waitFor(() => turnsOf("reviewer").length === 2);
      const reviewer = lastOf("reviewer").request.message;
      expect(reviewer).toContain("What the person asked for in Try it, oldest first");
      expect(reviewer).toContain("- The limit should be 32, not 24.");
      expect(reviewer).toContain("This round carries Amendment 1: The limit is now 32.");
      await lastOf("reviewer").end({ kind: "ok", report: passing });
      await waitFor(() => hive.card(s.id).lane === "tryit");
      const card = hive.card(s.id);
      expect(card.amendment).toBeNull();
      expect(card.history.tryit[0]).toMatchObject({ kind: "amendment", amendment: { n: 1, signedOff: "auto", reviewed: false } });
    });

    // docs/changelog/2026-12-05-amendment-with-nothing-to-build.md
    describe("with nothing left to build", () => {
      const nothing = { status: "done", blockedReason: null, missing: null, waitsFor: null, steps: [], chunks: [], tests: [] };
      const question: SendBackPoint = { what: "Do these run inside the app?", kind: "spec", why: "A question about the design." };

      it("goes straight back to Try it, with no Build and no Check, the plan and Check's round as they were", async () => {
        const s = await amending([question]);
        const before = hive.card(s.id);
        const planner = await signedOffOnItsOwn(s.id, s.amender);
        await planner.end({ kind: "ok", report: nothing });
        await waitFor(() => hive.card(s.id).lane === "tryit");
        const card = hive.card(s.id);
        expect(card).toMatchObject({ amendment: null, feedback: null, plan: before.plan, check: before.check });
        expect(turnsOf("developer")).toHaveLength(1);
        expect(turnsOf("reviewer")).toHaveLength(1);
        expect(amendmentOf(s.id).step).toBe("after");
        const plan = card.pastChats.plan!.flatMap((c) => (c.kind === "message" ? [c.text] : []));
        expect(plan).toContain(
          "Nothing is left to build for Amendment 1, and the code is as Check passed it, so the card goes back to Try it without Build or Check.",
        );
        expect(notes(s.id)).toContain("Back from Amendment 1 with nothing to build: the code is as you tried it.");
        expect(card.history.tryit[0]).toMatchObject({ kind: "amendment", amendment: { n: 1, signedOff: "auto" } });
        await waitFor(() => hive.card(s.id).state === "needs-you");
      });

      it("goes to Build when a bug travels with the amendment, the developer told there are no steps", async () => {
        const s = await amending([question, crash]);
        const planner = await signedOffOnItsOwn(s.id, s.amender);
        await planner.end({ kind: "ok", report: nothing });
        await waitFor(() => turnsOf("developer").length === 2);
        expect(hive.card(s.id).lane).toBe("build");
        const message = lastOf("developer").request.message;
        expect(message).toContain("(None: nothing in the amended spec is left to build.)");
        expect(message).toContain("The person's Try it feedback, which also had these points:");
      });

      it("goes to Build when the code changed since you sent it back, committed or not", async () => {
        const s = await amending([question]);
        writeFileSync(join(s.worktree, "app.txt"), "changed during the amendment\n");
        const planner = await signedOffOnItsOwn(s.id, s.amender);
        await planner.end({ kind: "ok", report: nothing });
        await waitFor(() => turnsOf("developer").length === 2);
        expect(hive.card(s.id).lane).toBe("build");
      });
    });

    it("runs the blind review by itself when the spec writer asks for one, told what the amendment changed", async () => {
      const s = await amending();
      const reviews = turnsOf("spec-reviewer").length;
      await s.amender.end({ kind: "ok", report: amended(true) });
      await waitFor(() => turnsOf("spec-reviewer").length === reviews + 1);
      const reviewer = lastOf("spec-reviewer");
      expect(reviewer.request.outputFormat).toBe(REVIEW_SCHEMA);
      expect(reviewer.request.message).toContain("This is Amendment 1 to a signed-off spec");
      expect(reviewer.request.message).toContain("+The limit is 32.");
      expect(hive.card(s.id).lane).toBe("spec");
      await reviewer.end({ kind: "ok", report: noFindings });
      await waitFor(() => hive.card(s.id).lane === "plan");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: true });
    });

    it("still signs off on its own after you answer the spec writer's question", async () => {
      const s = await amending();
      const asking = s.amender.handlers.canUseTool(
        "AskUserQuestion", { questions: [{ question: "Cap at 32 for every printer?", header: "Cap", options: [{ label: "Yes" }, { label: "No" }], multiSelect: false }] },
        new AbortController().signal,
      );
      await waitFor(() => hive.card(s.id).pending !== null);
      const q = hive.card(s.id).pending as Extract<PendingItem, { kind: "question" }>;
      hive.answer(q.id, { answers: { [q.questions[0]!.question]: "Yes" } });
      await expect(asking).resolves.toMatchObject({ behavior: "allow" });
      expect(amendmentOf(s.id).takenOver).toBe(false);
      await signedOffOnItsOwn(s.id, s.amender);
      expect(amendmentOf(s.id).signedOff).toBe("auto");
    });

    it("still signs off on its own after Chat about this on the spec writer's question, told to ask again", async () => {
      // docs/specs/2026-11-29-chat-about-this.md: an amendment turn ends with a report, so it gets the ask-again wording.
      const s = await amending();
      const asking = s.amender.handlers.canUseTool(
        "AskUserQuestion", { questions: [{ question: "Cap at 32 for every printer?", header: "Cap", options: [{ label: "Yes" }, { label: "No" }], multiSelect: false }] },
        new AbortController().signal,
      );
      await waitFor(() => hive.card(s.id).pending !== null);
      hive.answer(hive.card(s.id).pending!.id, { chat: "Does the label printer even go to 32?" });
      const result = await asking;
      expect(result).toMatchObject({ behavior: "deny" });
      expect(result).not.toHaveProperty("interrupt");
      expect((result as { message: string }).message).toContain("Don't end your turn to wait for them.");
      expect(amendmentOf(s.id).takenOver).toBe(false);
      expect(notes(s.id).some((n) => n.includes("Sign off is yours") || n.includes("You're in the chat"))).toBe(false);
      await signedOffOnItsOwn(s.id, s.amender);
      expect(amendmentOf(s.id).signedOff).toBe("auto");
    });

    it("keeps an amendment's question waiting after Chat about this's press, and your reply box words reach it without taking over", async () => {
      // docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md: an amendment's turn has the ask-again wording.
      const s = await amending();
      const asking = s.amender.handlers.canUseTool(
        "AskUserQuestion", { questions: [{ question: "Cap at 32 for every printer?", header: "Cap", options: [{ label: "Yes" }, { label: "No" }], multiSelect: false }] },
        new AbortController().signal,
      );
      await waitFor(() => hive.card(s.id).pending !== null);
      hive.answer(hive.card(s.id).pending!.id, { talk: true });
      expect(hive.card(s.id).pending).toMatchObject({ talking: true });
      hive.sendMessage(s.id, "Does the label printer even go to 32?");
      const result = await asking;
      expect(result).toMatchObject({ behavior: "deny" });
      expect((result as { message: string }).message).toContain("Don't end your turn to wait for them.");
      expect(s.amender.pushed).toEqual([]);
      expect(hive.card(s.id).chat.slice(-2)).toMatchObject([
        { from: "hive", text: "Not answered, to talk it over:\nCap at 32 for every printer?" },
        { from: "you", text: "Does the label printer even go to 32?" },
      ]);
      expect(amendmentOf(s.id).takenOver).toBe(false);
      await signedOffOnItsOwn(s.id, s.amender);
      expect(amendmentOf(s.id).signedOff).toBe("auto");
    });

    it("typing in the reply box while the spec writer's question waits talks it over, without taking the amendment over", async () => {
      const s = await amending();
      const asking = s.amender.handlers.canUseTool(
        "AskUserQuestion", { questions: [{ question: "Cap at 32 for every printer?", header: "Cap", options: [{ label: "Yes" }, { label: "No" }], multiSelect: false }] },
        new AbortController().signal,
      );
      await waitFor(() => hive.card(s.id).pending !== null);
      hive.sendMessage(s.id, "Does the label printer even go to 32?");
      await expect(asking).resolves.toMatchObject({ behavior: "deny" });
      expect(s.amender.pushed).toEqual([]);
      expect(hive.card(s.id).chat.slice(-2)).toMatchObject([
        { from: "hive", text: "Not answered, to talk it over:\nCap at 32 for every printer?" },
        { from: "you", text: "Does the label printer even go to 32?" },
      ]);
      expect(amendmentOf(s.id).takenOver).toBe(false);
      await signedOffOnItsOwn(s.id, s.amender);
      expect(amendmentOf(s.id).signedOff).toBe("auto");
    });

    it("writing in the chat takes it over: a skipped review opens Sign off, and you sign off yourself", async () => {
      const s = await amending();
      hive.sendMessage(s.id, "Also say 48 is the most any printer allows.");
      expect(s.amender.pushed).toEqual(["Also say 48 is the most any printer allows."]);
      expect(amendmentOf(s.id).takenOver).toBe(true);
      // The note goes in before your line, so the page's Esc walks from the reply straight to your message
      // (docs/specs/2026-12-01-esc-stops-a-chat-s-reply.md, What comes back).
      const lines = hive.card(s.id).chat.flatMap((c) => (c.kind === "message" ? [`${c.from}: ${c.text}`] : []));
      expect(lines.slice(-2)).toEqual([
        `hive: You're in the chat, so Sign off is yours for Amendment ${amendmentOf(s.id).n}.`,
        "you: Also say 48 is the most any printer allows.",
      ]);
      await s.amender.end({ kind: "ok", report: amended(false) });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "skipped" } });
      expect(turnsOf("planner")).toHaveLength(1);
      expect(notes(s.id)).toContain("You wrote in the chat, so Sign off is yours for this amendment.");
      await hive.signoff(s.id);
      expect(hive.card(s.id).lane).toBe("plan");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "you", reviewed: false });
    });

    // docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The hive's own sign-off
    it("a spec writer that ends the amendment turn waiting for your reply takes it over: Sign off is yours", async () => {
      const s = await amending();
      await s.amender.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "whether 32 is for every printer" });
      await s.amender.end({ kind: "ok", report: amended(false) });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "skipped" } });
      expect(amendmentOf(s.id)).toMatchObject({ takenOver: true, signedOff: null });
      const yours = notes(s.id).filter((n) => n.includes("Sign off is yours"));
      expect(yours).toEqual(["The spec writer is waiting for your reply, so Sign off is yours for this amendment."]);
      expect(turnsOf("planner")).toHaveLength(1);
    });

    it("an amendment turn that ends waiting without a report still fails with Retry, and isn't taken over", async () => {
      const s = await amending();
      await s.amender.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "whether 32 is for every printer" });
      await s.amender.end({ kind: "ok" });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(hive.card(s.id).chat.at(-1)).toMatchObject({
        kind: "error", message: "The spec writer didn't report on the amendment. Retry asks it again.", actions: ["retry"],
      });
      expect(amendmentOf(s.id)).toMatchObject({ takenOver: false, step: "amending" });
    });

    it("a spec writer that ends the amendment's review fixes waiting for your reply takes it over: nothing signs off", async () => {
      const s = await amending();
      await s.amender.end({ kind: "ok", report: amended(true) });
      await waitFor(() => turnsOf("spec-reviewer").length === 2);
      const fix = { kind: "fix", category: "Completeness", where: "Design", stakes: "A gap.", options: ["Add it"] };
      await lastOf("spec-reviewer").end({ kind: "ok", report: { ...noFindings, findings: [fix] } });
      const applying = lastOf("spec-writer");
      writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 32, for every printer.\n");
      await applying.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "the label printer's cap" });
      await applying.end();
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "fresh" } });
      expect(amendmentOf(s.id)).toMatchObject({ takenOver: true, signedOff: null });
      expect(notes(s.id)).toContain("The spec writer is waiting for your reply, so Sign off is yours.");
      expect(turnsOf("planner")).toHaveLength(1);
    });

    it("Review & sign off during an amendment you took over signs off as auto, with the amendment's own note", async () => {
      // docs/specs/2026-11-29-review-sign-off.md, Open questions: it keeps `auto` and the amendment's note.
      const s = await amending();
      hive.sendMessage(s.id, "Also say 48 is the most any printer allows.");
      await s.amender.end({ kind: "ok", report: amended(false) });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(amendmentOf(s.id).takenOver).toBe(true);
      expect(turnsOf("planner")).toHaveLength(1);

      await hive.reviewFromPage(s.id, { signoff: true });
      const reviewer = lastOf("spec-reviewer");
      expect(reviewer.request.message).toContain("This is Amendment 1 to a signed-off spec");
      expect(hive.card(s.id).spec).toMatchObject({ review: "running", signoffAfterReview: true });
      await reviewer.end({ kind: "ok", report: noFindings });
      await waitFor(() => hive.card(s.id).lane === "plan");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: true });
      const spec = hive.card(s.id).pastChats.spec ?? [];
      const specNotes = spec.flatMap((c) => (c.kind === "message" && c.from === "hive" ? [c.text] : []));
      expect(specNotes.at(-1)).toBe("Amendment 1 signed off on its own, reviewed.");
      expect(specNotes).not.toContain("Signed off by itself: the review asked you nothing.");
      expect(db.getCard(s.id)!.signoffAfterReview).toBe(false);
    });

    it("Review & sign off on an amendment you haven't taken over: a question writes no Sign off note, and it still signs off", async () => {
      // The amendment's own rule signs off once the review is fresh, whatever the spec writer asks, so Sign off never
      // becomes yours and the note would be false.
      const s = await amending();
      await s.amender.end({ kind: "ok", report: amended(true) });
      await waitFor(() => turnsOf("spec-reviewer").length === 2);
      await lastOf("spec-reviewer").end({ kind: "error", message: "boom" });
      await waitFor(() => hive.card(s.id).chat.at(-1)?.kind === "error");
      expect(amendmentOf(s.id)).toMatchObject({ takenOver: false, signedOff: null });

      await hive.reviewFromPage(s.id, { signoff: true });
      const decision = { kind: "decision", category: "UX", where: "Outcome", stakes: "Unclear.", options: ["A", "B"] };
      await lastOf("spec-reviewer").end({ kind: "ok", report: { ...noFindings, findings: [decision] } });
      const applying = lastOf("spec-writer");
      const asking = applying.handlers.canUseTool(
        "AskUserQuestion", { questions: [{ question: "A or B?", header: "UX", options: [{ label: "A" }], multiSelect: false }] },
        new AbortController().signal,
      );
      await waitFor(() => hive.card(s.id).pending !== null);
      expect(notes(s.id)).not.toContain("The spec writer asked you, so Sign off is yours.");
      expect(hive.card(s.id).spec!.signoffAfterReview).toBe(false);
      const q = hive.card(s.id).pending as Extract<PendingItem, { kind: "question" }>;
      // It signs off on its own anyway, so it offers no Send & sign off
      // (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md).
      expect(q).not.toHaveProperty("offersSignoff");
      hive.answer(q.id, { answers: { [q.questions[0]!.question]: "A" } });
      await expect(asking).resolves.toMatchObject({ behavior: "allow" });
      await applying.end();
      await waitFor(() => hive.card(s.id).lane === "plan");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: true });
    });

    it("Review & sign off on an amendment you took over: its question offers Send & sign off, and Send leaves Sign off to you", async () => {
      const s = await amending();
      hive.sendMessage(s.id, "Also say 48 is the most any printer allows.");
      await s.amender.end({ kind: "ok", report: amended(false) });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(amendmentOf(s.id).takenOver).toBe(true);

      await hive.reviewFromPage(s.id, { signoff: true });
      const decision = { kind: "decision", category: "UX", where: "Outcome", stakes: "Unclear.", options: ["A", "B"] };
      await lastOf("spec-reviewer").end({ kind: "ok", report: { ...noFindings, findings: [decision] } });
      const applying = lastOf("spec-writer");
      const asking = applying.handlers.canUseTool(
        "AskUserQuestion", { questions: [{ question: "A or B?", header: "UX", options: [{ label: "A" }], multiSelect: false }] },
        new AbortController().signal,
      );
      await waitFor(() => hive.card(s.id).pending !== null);
      // Sign off is yours, so the question offers Send & sign off and leaves the request to its answer
      // (docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md).
      expect(hive.card(s.id).pending).toMatchObject({ kind: "question", offersSignoff: true });
      expect(notes(s.id)).not.toContain("The spec writer asked you, so Sign off is yours.");
      expect(hive.card(s.id).spec!.signoffAfterReview).toBe(true);
      const q = hive.card(s.id).pending as Extract<PendingItem, { kind: "question" }>;
      hive.answer(q.id, { answers: { [q.questions[0]!.question]: "A" } });
      await expect(asking).resolves.toMatchObject({ behavior: "allow" });
      expect(notes(s.id)).toContain("You answered without Send & sign off, so Sign off is yours.");
      await applying.end();
      await waitFor(() => hive.card(s.id).spec?.review === "fresh");
      expect(hive.card(s.id).lane).toBe("spec");
      expect(turnsOf("planner")).toHaveLength(1);
      await hive.signoff(s.id);
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "you", reviewed: true });
    });

    it("its own automatic review writes no sign-off request", async () => {
      const s = await amending();
      db.updateCard(s.id, { signoffAfterReview: true });
      const reviews = turnsOf("spec-reviewer").length;
      await s.amender.end({ kind: "ok", report: amended(true) });
      await waitFor(() => turnsOf("spec-reviewer").length === reviews + 1);
      expect(hive.card(s.id).spec).toMatchObject({ review: "running", signoffAfterReview: false });
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await waitFor(() => hive.card(s.id).lane === "plan");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: true });
    });

    it("offers Retry on an amendment turn without a report, and Retry sends the same message with the amendment report", async () => {
      const s = await amending();
      await s.amender.end({ kind: "ok" });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(hive.card(s.id).chat.at(-1)).toMatchObject({
        kind: "error", message: "The spec writer didn't report on the amendment. Retry asks it again.", actions: ["retry"],
      });
      hive.retry(s.id);
      const again = lastOf("spec-writer");
      expect(again.request.message).toBe(s.amender.request.message);
      expect(again.request.outputFormat).toBe(AMENDMENT_SCHEMA);
      await signedOffOnItsOwn(s.id, again);
    });

    it("after a failed amendment turn, chatting makes it an ordinary Spec visit: a review you start finishes, and you sign off", async () => {
      const s = await amending();
      await s.amender.end({ kind: "ok", report: { status: "blocked", blockedReason: "Which printers?", summary: "", review: false, reason: "" } });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      hive.sendMessage(s.id, "All of them. Make the limit 32.");
      expect(amendmentOf(s.id)).toMatchObject({ step: "spec", takenOver: true });
      const chat = lastOf("spec-writer");
      expect(chat.request.outputFormat).toBeUndefined();
      await chat.end();
      await waitFor(() => hive.card(s.id).state === "needs-you");
      expect(hive.card(s.id).chat.at(-1)?.kind).not.toBe("error");

      hive.review(s.id);
      const finding = { kind: "fix", category: "Ambiguity", where: "Design", stakes: "Unclear limit.", options: ["Say 32"] };
      await lastOf("spec-reviewer").end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [finding] } });
      const applying = lastOf("spec-writer");
      await applying.end();
      await waitFor(() => hive.card(s.id).spec?.review === "fresh");
      expect(turnsOf("planner")).toHaveLength(1);
      await hive.signoff(s.id);
      expect(hive.card(s.id).lane).toBe("plan");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "you", reviewed: true });
    });

    it("leaves the card in Spec for you when signing off on its own fails", async () => {
      const s = await amending();
      failAmendmentCommit = true;
      await s.amender.end({ kind: "ok", report: amended(false) });
      await waitFor(() => hive.card(s.id).chat.at(-1)?.kind === "error");
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", spec: { review: "skipped" } });
      expect(hive.card(s.id).chat.at(-1)).toMatchObject({
        kind: "error", message: "Amendment 1 couldn't sign off on its own: Unable to create index.lock. Press Sign off.", actions: [],
      });
      expect(amendmentOf(s.id).signedOff).toBeNull();
      failAmendmentCommit = false;
      await hive.signoff(s.id);
      expect(hive.card(s.id).lane).toBe("plan");
      expect(amendmentOf(s.id).signedOff).toBe("you");
      expect(readFileSync(s.specFile, "utf8")).toContain("The limit is 32.");
    });

    it("Back to Spec from a blocked plan stays in the amendment, and it signs off on its own again", async () => {
      const s = await amending([limit, crash]);
      const planner = await signedOffOnItsOwn(s.id, s.amender);
      await planner.end({ kind: "ok", report: { status: "blocked", blockedReason: "32 doesn't fit the field.", steps: [], chunks: [], tests: [] } });
      await waitFor(() => hive.card(s.id).state === "needs-you");
      const writers = turnsOf("spec-writer").length;
      await hive.backToSpec(s.id);
      await waitFor(() => turnsOf("spec-writer").length === writers + 1);
      const again = lastOf("spec-writer");
      expect(hive.card(s.id)).toMatchObject({ lane: "spec", amendment: { n: 1 }, feedback: "The limit should be 32, not 24." });
      expect(again.request.outputFormat).toBe(AMENDMENT_SCHEMA);
      expect(again.request.message).toContain("Amendment 1 to the spec at");
      expect(again.request.message).toContain("32 doesn't fit the field.");
      expect(amendmentOf(s.id)).toMatchObject({ step: "amending", signedOff: null });
      const replanner = await signedOffOnItsOwn(s.id, again);
      expect(replanner.request.message).toMatch(/^This is Amendment 1 to the spec/);
    });

    it("resumes an amendment turn cut off by a restart", async () => {
      const s = await amending();
      const restarted = newHive();
      restarted.recoverAfterRestart();
      expect(runner.last.request.sessionId).toBe(s.amender.request.sessionId);
      expect(runner.last.request.message).toMatch(/Finish the amendment/);
      expect(runner.last.request.outputFormat).toBe(AMENDMENT_SCHEMA);
      restarted.close();
    });
  });

  describe("signing off on its own", () => {
    // docs/specs/2026-11-29-card-popping-in-and-out-of-for-you.md: the card stays ▶ working until Plan.
    /** Half way through signing off on its own: still ▶ working, nowhere in For you, and never told it waits. */
    const expectHandingOff = (id: string, since: string) => {
      expect(hive.card(id).state).toBe("working");
      expect(hive.forYou().items.some((i) => i.card.id === id)).toBe(false);
      expect(waitedForYou(events, id)).toBe(false);
      expect(db.getCard(id)!.waitingSince).toBe(since);
    };
    /** In Plan with the planner running, never having waited for you since `events` was cleared. */
    const expectPlanning = async (h: Hive, id: string) => {
      await waitFor(() => h.card(id).lane === "plan");
      expect(runner.last.request.role.name).toBe("planner");
      expect(h.card(id)).toMatchObject({ state: "working", turnRunning: true });
    };

    it("after a review it asked for finds nothing, stays ▶ working while the spec commits", async () => {
      const s = await amending();
      events.length = 0;
      await s.amender.end({ kind: "ok", report: amended(true) });
      await waitFor(() => turnsOf("spec-reviewer").length === 2);
      const since = db.getCard(s.id)!.waitingSince;
      holdSpecCommit();
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await commitHold.reached();
      expectHandingOff(s.id, since);
      commitHold.release();
      await expectPlanning(hive, s.id);
      expect(waitedForYou(events, s.id)).toBe(false);
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: true });
    });

    it("after the spec writer applies its review's fix without a question, stays ▶ working while the spec commits", async () => {
      const s = await amending();
      events.length = 0;
      await s.amender.end({ kind: "ok", report: amended(true) });
      await waitFor(() => turnsOf("spec-reviewer").length === 2);
      const since = db.getCard(s.id)!.waitingSince;
      const fix = { kind: "fix", category: "Completeness", where: "Design", stakes: "A gap.", options: ["Add it"] };
      await lastOf("spec-reviewer").end({ kind: "ok", report: { ...noFindings, findings: [fix] } });
      const applying = lastOf("spec-writer");
      writeFileSync(s.specFile, "# Printer font size\n\nThe limit is 32, for every printer.\n");
      holdSpecCommit();
      await applying.end();
      await commitHold.reached();
      expectHandingOff(s.id, since);
      commitHold.release();
      await expectPlanning(hive, s.id);
      expect(waitedForYou(events, s.id)).toBe(false);
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: true });
    });

    it("with the review skipped, stays ▶ working while the spec commits", async () => {
      const s = await amending();
      events.length = 0;
      const since = db.getCard(s.id)!.waitingSince;
      holdSpecCommit();
      await s.amender.end({ kind: "ok", report: amended(false) });
      await commitHold.reached();
      expectHandingOff(s.id, since);
      commitHold.release();
      await expectPlanning(hive, s.id);
      expect(waitedForYou(events, s.id)).toBe(false);
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: false });
    });

    it("signs off at startup when a restart cut off its sign-off after the review", async () => {
      const s = await amending();
      await s.amender.end({ kind: "ok", report: amended(true) });
      await waitFor(() => turnsOf("spec-reviewer").length === 2);
      holdSpecCommit();
      await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
      await commitHold.reached();
      expect(db.getCard(s.id)!.state).toBe("working");
      // The first hive's commit stays held: the hold is spent, so the restarted hive's own commit runs.
      const restarted = newHive();
      restarted.recoverAfterRestart();
      await expectPlanning(restarted, s.id);
      expect(sh(s.worktree, "log", "-1", "--format=%s")).toBe("Spec: Printer font size, amendment 1");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: true });
      restarted.close();
    });

    it("signs off at startup on the skipped review when a restart cut off its sign-off", async () => {
      const s = await amending();
      holdSpecCommit();
      await s.amender.end({ kind: "ok", report: amended(false) });
      await commitHold.reached();
      expect(db.getCard(s.id)!.state).toBe("working");
      const restarted = newHive();
      restarted.recoverAfterRestart();
      await expectPlanning(restarted, s.id);
      expect(sh(s.worktree, "log", "-1", "--format=%s")).toBe("Spec: Printer font size, amendment 1");
      expect(amendmentOf(s.id)).toMatchObject({ signedOff: "auto", reviewed: false });
      restarted.close();
    });

    it("waits for you with Review after a restart cut it off before its blind review started", async () => {
      const s = await amending();
      diffHold.arm();
      await s.amender.end({ kind: "ok", report: amended(true) });
      await diffHold.reached();
      expect(db.getCard(s.id)!.state).toBe("working");
      const reviews = turnsOf("spec-reviewer").length;
      const restarted = newHive();
      restarted.recoverAfterRestart();
      const card = restarted.card(s.id);
      expect(card).toMatchObject({ lane: "spec", state: "needs-you" });
      expect(card.chat.at(-1)).toMatchObject({
        kind: "error", message: "The review didn't start: the hive stopped first. Press Review.", actions: ["review"],
      });
      await new Promise((resolve) => setTimeout(resolve, 300)); // room for a review to start, had one been started
      expect(turnsOf("spec-reviewer")).toHaveLength(reviews);
      expect(turnsOf("planner")).toHaveLength(1);
      restarted.close();
    });
  });
});
