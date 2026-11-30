// Turns that hit the plan's usage limit, and passing API failures
// (docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md), driven through a fake runner on a throwaway repo. The
// hive's own waits run on a captured timer, fired by hand, so no test waits for 30 s or a reset.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { resetWords, type ChatItem } from "@hive/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, resetWhen } from "./hive";
import type { Role, TurnOutcome } from "./sessions/types";
import { FakeProbe, FakeRunner, FakeUsageSource, type FakeTurn, keeperReport, makeRepo, makeSpecFormat, okUsageRead, waitFor, type TempRepo } from "./testing";
import { UsageService } from "./usage";
import { LIMIT_SETTING, LimitHold, type Schedule } from "./usage/limitHold";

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
const review = (issues: { where: string; problem: string; guess: string }[] = []) =>
  ({ status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues });
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };

const LIMIT_TEXT = "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)";

/** A captured timer: each wait the code asks for, fired by hand. */
function captured() {
  const timers: { ms: number; fn: () => void; done: boolean }[] = [];
  const timer: Schedule = (ms, fn) => {
    const t = { ms, fn, done: false };
    timers.push(t);
    return () => (t.done = true);
  };
  const pending = () => timers.filter((t) => !t.done);
  /** Fire the one pending timer (or the latest), as if its time had come. */
  const fire = () => {
    const t = pending().at(-1);
    if (!t) throw new Error("No timer is pending");
    t.done = true;
    t.fn();
    return t.ms;
  };
  return { timer, pending, fire };
}

describe("Turns that hit the plan's usage limit", { timeout: 30_000 }, () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let hub: EventHub;
  let apiTimers: ReturnType<typeof captured>;
  let holdTimers: ReturnType<typeof captured>;
  let limit: LimitHold;
  let source: FakeUsageSource;
  let usage: UsageService;
  let projectId: string;
  /** "15:50": 72 minutes from now. */
  let RESET: string;

  let brokenRoles = new Set<string>();
  const role = (name: string): Role => {
    if (brokenRoles.has(name)) throw new Error(`roles/${name}.md is broken`);
    return { name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : "work", instructions: `Be the ${name}.` };
  };
  const newHive = () => {
    apiTimers = captured();
    holdTimers = captured();
    limit = new LimitHold({ db, timer: holdTimers.timer });
    const made = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir, today: () => "2026-11-30",
      limit, timer: apiTimers.timer,
    });
    usage = new UsageService({ source, hub, hold: limit, waitingCount: () => made.limitWaiting() });
    return made;
  };

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    hub = new EventHub();
    source = new FakeUsageSource();
    brokenRoles = new Set();
    format = makeSpecFormat();
    repo = makeRepo();
    RESET = new Date(Math.ceil((Date.now() + 72 * 60_000) / 60_000) * 60_000).toISOString();
    hive = newHive();
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    vi.useRealTimers();
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const limitHit = (type = "five_hour", resetsAt: string | null = RESET): TurnOutcome => ({
    kind: "error", message: LIMIT_TEXT,
    apiError: { kind: "limit", error: "rate_limit", text: LIMIT_TEXT, limit: { type, resetsAt } },
  });
  const overloaded: TurnOutcome = {
    kind: "error", message: "API Error: Overloaded", apiError: { kind: "passing", error: "overloaded", text: "API Error: Overloaded" },
  };

  const turnsOf = (roleName: string, cardId?: string) =>
    runner.turns.filter((t) => t.request.role.name === roleName && (!cardId || sessionCard(t) === cardId));
  const lastOf = (roleName: string, cardId?: string) => turnsOf(roleName, cardId).at(-1)!;
  const sessionCard = (t: FakeTurn) => db.getSession(t.request.sessionId)?.cardId;
  const notes = (id: string) => hive.card(id).chat.flatMap((c: ChatItem) => (c.kind === "message" && c.from === "hive" ? [c.text] : []));
  const lastLine = (id: string) => hive.card(id).chat.at(-1)!;
  const stored = (id: string) => db.getCard(id)!.waiting;
  const hitLine = (who: string, name = "5-hour limit") =>
    `The ${who} hit the ${name}. The card waits, and the ${who} carries on by itself ${resetWhen(RESET)}, or as soon as the limit lifts.`;

  /** A card in Spec with its spec written; the blind review hasn't run. */
  async function inSpec(title = "Font") {
    const card = hive.createCard(projectId, title, "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = lastOf("product-owner", card.id);
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = lastOf("spec-writer", card.id);
    const detail = hive.card(card.id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    return { id: card.id, writer };
  }

  /** A card in Spec whose review is fresh: Sign off is open. */
  async function reviewed(title = "Font") {
    const s = await inSpec(title);
    hive.review(s.id);
    await lastOf("spec-reviewer", s.id).end({ kind: "ok", report: noFindings });
    return s;
  }

  /** A card whose spec is signed off and whose planner is running. */
  async function inPlan(title = "Font") {
    const s = await reviewed(title);
    await hive.signoff(s.id);
    const planner = lastOf("planner", s.id);
    planner.handlers.onSessionCreated();
    return { ...s, planner };
  }

  /** A card in Check, its first round's reviewer running. */
  async function inCheck(title = "Font") {
    const s = await inPlan(title);
    await s.planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer", s.id).length === 1);
    const developer = lastOf("developer", s.id);
    developer.handlers.onSessionCreated();
    await developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer", s.id).length === 1);
    const reviewer = lastOf("reviewer", s.id);
    reviewer.handlers.onSessionCreated();
    return { ...s, developer, reviewer };
  }

  const findings = {
    status: "done", blockedReason: null, summary: "",
    findings: [{ kind: "fix", where: "Outcome", stakes: "Say what done is.", category: "clarity", options: [] }],
  };

  /** A card in Spec whose review found something: the spec writer's apply turn is running. */
  async function applying() {
    const s = await inSpec("Apply");
    hive.review(s.id);
    await lastOf("spec-reviewer", s.id).end({ kind: "ok", report: findings });
    return { ...s, apply: lastOf("spec-writer", s.id) };
  }

  /** A card on Amendment 1, its amendment turn running. */
  async function amending() {
    const { id, reviewer } = await inCheck();
    await reviewer.end({ kind: "ok", report: review() });
    await waitFor(() => hive.card(id).lane === "tryit");
    await hive.feedback(id, { text: "The limit should be 32, not 24." });
    const point = { what: "The limit should be 32, not 24", kind: "spec", why: "The spec says 24." };
    const writers = turnsOf("spec-writer", id).length;
    await lastOf("spec-writer", id).end({
      kind: "ok", report: { status: "done", blockedReason: null, reason: "One point changes the spec.", points: [point] },
    });
    await waitFor(() => turnsOf("spec-writer", id).length === writers + 1);
    return { id, amender: lastOf("spec-writer", id) };
  }

  describe("a hands-off turn that hits the limit", () => {
    it("keeps a Check card ▶ working and off Home, with the hive's line once and no session bubble", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(limitHit());
      const card = hive.card(id);
      expect(card).toMatchObject({ lane: "check", state: "working", waiting: { kind: "limit", name: "5-hour limit", resetsAt: RESET } });
      expect(stored(id)).toMatchObject({ kind: "limit", what: "turn", sessionId: reviewer.request.sessionId, started: true });
      expect(hive.forYou().items.map((i) => i.card.id)).not.toContain(id);
      expect(usage.info().limit).toEqual({ name: "5-hour limit", resetsAt: RESET, waiting: 1 });
      expect(notes(id).filter((n) => n.includes("limit"))).toEqual([hitLine("reviewer")]);
      expect(card.chat.some((c) => c.kind === "error")).toBe(false);
      expect(card.chat.some((c) => c.kind === "message" && c.from === "reviewer")).toBe(false);
      // The notice, named after the first card the limit stopped.
      expect(hive.limitNotice()).toEqual({
        key: `limit:five_hour@${RESET}`, cardId: id, projectId, project: hive.board().projects[0]!.name, card: card.title,
        lane: "Check", what: `5-hour limit hit · resets ${resetWords(RESET)}`,
      });
    });

    it("holds back a sign-off's planner while the limit holds: the card waits too, and no second notice comes", async () => {
      const b = await reviewed("Labels");
      const { id, reviewer } = await inCheck();
      await reviewer.end(limitHit());
      const key = hive.limitNotice()!.key;
      await hive.signoff(b.id);
      expect(turnsOf("planner", b.id)).toHaveLength(0);
      expect(hive.card(b.id)).toMatchObject({ lane: "plan", state: "working", waiting: { kind: "limit" } });
      expect(stored(b.id)).toMatchObject({ kind: "limit", what: "turn", started: false });
      expect(notes(b.id).at(-1)).toBe(
        `The 5-hour limit holds, so the planner doesn't start yet. It starts by itself ${resetWhen(RESET)}, or as soon as the limit lifts.`);
      expect(usage.info().limit?.waiting).toBe(2);
      expect(hive.limitNotice()).toMatchObject({ key, cardId: id });
    });

    it("holds back the blind review, the developer's start, a keeper batch and a review's apply turn", async () => {
      // The blind review.
      const spec = await inSpec("Review");
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      hive.review(spec.id, undefined, { signoff: true });
      expect(turnsOf("spec-reviewer", spec.id)).toHaveLength(0);
      expect(stored(spec.id)).toMatchObject({ kind: "limit", what: "review", sessionId: null, started: false });
      expect(db.getCard(spec.id)!.signoffAfterReview).toBe(true);
      expect(notes(spec.id).at(-1)).toContain("so the spec reviewer doesn't start yet");
      expect(() => hive.sendMessage(spec.id, "Hello?")).toThrow("The card waits for the 5-hour limit. Stop it first.");
      hive.retryAll();
      expect(turnsOf("spec-reviewer", spec.id)).toHaveLength(1);
      expect(notes(spec.id).at(-1)).toBe("You pressed Retry all. The review starts again.");
      // The request survived the wait.
      expect(db.getCard(spec.id)!.signoffAfterReview).toBe(true);

      // A review's apply turn: the findings wait for the spec writer.
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      const findings = {
        status: "done", blockedReason: null, summary: "",
        findings: [{ kind: "fix", where: "Outcome", stakes: "Say what done is.", category: "clarity", options: [] }],
      };
      const writers = turnsOf("spec-writer", spec.id).length;
      await lastOf("spec-reviewer", spec.id).end({ kind: "ok", report: findings });
      expect(turnsOf("spec-writer", spec.id)).toHaveLength(writers);
      expect(db.getCard(spec.id)).toMatchObject({ reviewApplying: true, waiting: { kind: "limit", what: "turn", started: false } });
      hive.retryAll();
      expect(turnsOf("spec-writer", spec.id)).toHaveLength(writers + 1);
      expect(lastOf("spec-writer", spec.id).request.message).toContain("Say what done is.");

      // The developer's start.
      const p = await inPlan("Build");
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      await p.planner.end({ kind: "ok", report: plan });
      await waitFor(() => stored(p.id) !== null);
      expect(turnsOf("developer", p.id)).toHaveLength(0);
      expect(hive.card(p.id)).toMatchObject({ lane: "build", state: "working" });
      hive.retryAll();
      expect(turnsOf("developer", p.id)).toHaveLength(1);
      expect(lastOf("developer", p.id).request.message).toContain("build to the planner's plan");

      // A keeper batch, once Check passes with an open issue.
      const developer = lastOf("developer", p.id);
      developer.handlers.onSessionCreated();
      await developer.end({ kind: "ok", report: built });
      await waitFor(() => turnsOf("reviewer", p.id).length === 1);
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      const keepers = turnsOf("spec-writer", p.id).length;
      await lastOf("reviewer", p.id).end({ kind: "ok", report: review([{ where: "Design", problem: "Silent on defaults.", guess: "12" }]) });
      expect(turnsOf("spec-writer", p.id)).toHaveLength(keepers);
      expect(db.getCard(p.id)).toMatchObject({ judging: { kind: "batch" }, waiting: { kind: "limit", started: false } });
      expect(notes(p.id).at(-1)).toContain("so the spec keeper doesn't start yet");
      hive.retryAll();
      expect(turnsOf("spec-writer", p.id)).toHaveLength(keepers + 1);
      expect(lastOf("spec-writer", p.id).request.message).toContain("Silent on defaults.");
    });

    it("holds back a Try it Send back pick and the amendment it opens, keeping the amendment's step", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end({ kind: "ok", report: review() });
      await waitFor(() => hive.card(id).lane === "tryit");
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      const writers = turnsOf("spec-writer", id).length;
      await hive.feedback(id, { text: "The limit should be 32, not 24." });
      expect(turnsOf("spec-writer", id)).toHaveLength(writers);
      expect(hive.card(id)).toMatchObject({ lane: "tryit", state: "working", sendBack: { text: "The limit should be 32, not 24." } });
      expect(db.getCard(id)).toMatchObject({ judging: { kind: "send-back" }, waiting: { kind: "limit", started: false } });
      expect(notes(id).at(-1)).toContain("so the spec keeper doesn't start yet");
      hive.retryAll();
      const reader = lastOf("spec-writer", id);
      expect(turnsOf("spec-writer", id)).toHaveLength(writers + 1);

      // The pick says Spec: the amendment's turn starts, and is held back while the limit holds again.
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      const point = { what: "The limit should be 32, not 24", kind: "spec", why: "The spec says 24." };
      await reader.end({ kind: "ok", report: { status: "done", blockedReason: null, reason: "One point changes the spec.", points: [point] } });
      await waitFor(() => hive.card(id).lane === "spec");
      await waitFor(() => stored(id) !== null);
      expect(turnsOf("spec-writer", id)).toHaveLength(writers + 1);
      expect(db.amendmentsFor(id).at(-1)).toMatchObject({ step: "amending", takenOver: false });
      expect(notes(id).at(-1)).toContain("so the spec writer doesn't start yet");
      hive.retryAll();
      expect(turnsOf("spec-writer", id)).toHaveLength(writers + 2);
      expect(db.amendmentsFor(id).at(-1)!.step).toBe("amending");
    });

    it("doesn't hold back or wait in Refine: a chat reply ends with the plain line and Retry", async () => {
      const card = hive.createCard(projectId, "Chat", "Talk it through.");
      await hive.moveCard(card.id, "refine");
      await waitFor(() => hive.card(card.id).setup?.status === "done");
      const po = lastOf("product-owner", card.id);
      po.handlers.onSessionCreated();
      await po.end(limitHit());
      expect(hive.card(card.id)).toMatchObject({ state: "needs-you", waiting: null });
      expect(lastLine(card.id)).toMatchObject({
        kind: "error", actions: ["retry"],
        message: `The product owner hit the 5-hour limit. It resets ${resetWhen(RESET)}. Retry then, or after you switch account.`,
      });
      expect(limit.standing()).toBeNull();
      // While a hold stands, your message still starts the product owner.
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      const before = turnsOf("product-owner", card.id).length;
      hive.sendMessage(card.id, "Per printer.");
      expect(turnsOf("product-owner", card.id)).toHaveLength(before + 1);
    });

    it("fails setup with the plain line, and holds nothing back", async () => {
      runner.holdSetup = true;
      const card = hive.createCard(projectId, "Setup", "Set it up.");
      await hive.moveCard(card.id, "refine");
      await waitFor(() => runner.setupTurns.length === 1);
      await runner.setupTurns[0]!.end(limitHit());
      await waitFor(() => hive.card(card.id).setup?.status === "failed");
      expect(JSON.stringify(hive.card(card.id).setup)).toContain("The setup hit the 5-hour limit.");
      expect(limit.standing()).toBeNull();
    });
  });

  describe("carrying on", () => {
    async function twoWaiting() {
      const b = await reviewed("Labels");
      const a = await inCheck();
      await a.reviewer.end(limitHit());
      await hive.signoff(b.id);
      return { a, b };
    }

    it.each([
      ["Retry all", () => hive.retryAll(), "You pressed Retry all."],
      ["the reset timer", () => holdTimers.fire(), "The 5-hour limit has reset."],
      ["a usage read below 100%", () => void usage.read(), "Usage shows the 5-hour limit has lifted."],
    ])("carries both cards on after %s, oldest first, each told why", async (_how, lift, why) => {
      const { a, b } = await twoWaiting();
      source.reads.push(okUsageRead(3));
      const before = runner.turns.length;
      lift();
      await waitFor(() => runner.turns.length === before + 2);
      const [first, second] = runner.turns.slice(before);
      // The reviewer's same session, told why it stopped, with the restart path's words.
      expect(first!.request.sessionId).toBe(a.reviewer.request.sessionId);
      expect(first!.request.resume).toBe(true);
      expect(first!.request.message).toBe("Your last turn stopped at the plan's usage limit. Finish the review and report.");
      // The planner gets the message it never got.
      expect(second!.request.role.name).toBe("planner");
      expect(second!.request.message).toContain("The spec for this card is signed off");
      expect(notes(a.id).at(-1)).toBe(`${why} The reviewer carries on.`);
      expect(notes(b.id).at(-1)).toBe(`${why} The planner starts.`);
      expect(hive.card(a.id).waiting).toBeNull();
      expect(usage.info().limit).toBeNull();
      expect(limit.standing()).toBeNull();
    });

    it("waits again when the carried-on turn hits the limit again, with no second notice", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(limitHit());
      hive.retryAll();
      const again = lastOf("reviewer", id);
      expect(again.request.sessionId).toBe(reviewer.request.sessionId);
      await again.end(limitHit());
      expect(stored(id)).toMatchObject({ kind: "limit", started: true });
      expect(hive.card(id).state).toBe("working");
      expect(hive.limitNotice()).toBeNull();
    });
  });

  describe("passing API failures", () => {
    it("tries the reviewer again after 30 s, 2 min and 5 min, then stops with its usual Retry", async () => {
      const { id, reviewer } = await inCheck();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now());
      await reviewer.end(overloaded);
      expect(notes(id).at(-1)).toBe("Claude's API is overloaded. Trying the reviewer again in 30 s, retry 1 of 3.");
      expect(hive.card(id)).toMatchObject({ state: "working", waiting: { kind: "api", attempt: 1, of: 3 } });
      expect(stored(id)).toMatchObject({ kind: "api", attempt: 1, running: false, cause: "overloaded" });
      expect(hive.forYou().items.map((i) => i.card.id)).not.toContain(id);

      const waits = [30_000, 120_000, 300_000];
      const lines = [
        "Still overloaded. Trying again in 2 min, retry 2 of 3.",
        "Still overloaded. Trying again in 5 min, retry 3 of 3.",
      ];
      for (let i = 0; i < 3; i++) {
        expect(apiTimers.pending().map((t) => t.ms)).toEqual([waits[i]]);
        vi.setSystemTime(Date.now() + waits[i]!);
        apiTimers.fire();
        const retried = lastOf("reviewer", id);
        expect(retried.request.sessionId).toBe(reviewer.request.sessionId);
        expect(retried.request.message).toBe("Your last turn stopped on an API error. Finish the review and report.");
        // While the retried turn runs, the page sees an ordinary running turn; the count stays on the card.
        expect(stored(id)).toMatchObject({ kind: "api", attempt: i + 1, running: true });
        expect(hive.card(id).waiting).toBeNull();
        await retried.end(overloaded);
        if (i < 2) expect(notes(id).at(-1)).toBe(lines[i]);
      }
      expect(lastLine(id)).toMatchObject({
        kind: "error", message: "The reviewer failed 4 times in 8 min: Claude's API is overloaded.", actions: ["retry"],
      });
      expect(hive.card(id)).toMatchObject({ state: "needs-you", waiting: null });
      expect(hive.forYou().items.map((i) => i.card.id)).toContain(id);
    });

    it("clears the wait when a retried turn ends well, and a limit replaces it", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(overloaded);
      apiTimers.fire();
      await lastOf("reviewer", id).end(limitHit());
      expect(stored(id)).toMatchObject({ kind: "limit", started: true });
      hive.retryAll();
      await lastOf("reviewer", id).end({ kind: "ok", report: review() });
      await waitFor(() => hive.card(id).lane !== "check");
      expect(stored(id)).toBeNull();
    });

    it("counts a blind review's retries across its new sessions, and stops it after the third with Review again", async () => {
      const spec = await inSpec("Review");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now());
      hive.review(spec.id, undefined, { signoff: true });
      await lastOf("spec-reviewer", spec.id).end(overloaded);
      expect(notes(spec.id).at(-1)).toBe("Claude's API is overloaded. Trying the spec reviewer again in 30 s, retry 1 of 3.");
      const waits = [30_000, 120_000, 300_000];
      for (let i = 0; i < 3; i++) {
        vi.setSystemTime(Date.now() + waits[i]!);
        apiTimers.fire();
        await waitFor(() => turnsOf("spec-reviewer", spec.id).length === i + 2);
        // The new review runs as an ordinary turn; the count stays on the card.
        expect(stored(spec.id)).toMatchObject({ kind: "api", what: "review", attempt: i + 1, running: true });
        expect(hive.card(spec.id).waiting).toBeNull();
        await lastOf("spec-reviewer", spec.id).end(overloaded);
      }
      expect(turnsOf("spec-reviewer", spec.id)).toHaveLength(4);
      expect(apiTimers.pending()).toHaveLength(0);
      expect(lastLine(spec.id)).toMatchObject({
        kind: "error", message: "The spec reviewer failed 4 times in 8 min: Claude's API is overloaded.", actions: ["review"],
      });
      expect(db.getCard(spec.id)).toMatchObject({ waiting: null, signoffAfterReview: false });
      expect(hive.card(spec.id).state).toBe("needs-you");
    });

    it("treats a running retry as an ordinary running turn: your words reach it, and taking the amendment over ends its wait", async () => {
      const { id, amender } = await amending();
      await amender.end(overloaded);
      expect(() => hive.sendMessage(id, "Hello?")).toThrow("The card waits to try Claude's API again. Stop it first.");
      apiTimers.fire();
      const retried = lastOf("spec-writer", id);
      expect(stored(id)).toMatchObject({ kind: "api", running: true });
      expect(hive.card(id).waiting).toBeNull();
      // You write in the Spec chat while the retry runs: it joins the turn, and the amendment is yours.
      expect(() => hive.sendMessage(id, "I'll take this one.")).not.toThrow();
      expect(retried.pushed).toContain("I'll take this one.");
      expect(db.amendmentsFor(id).at(-1)!.takenOver).toBe(true);
      // No longer hands-off: a failure now is the turn's own, and the wait ends with it.
      await retried.end(overloaded);
      expect(stored(id)).toBeNull();
      expect(apiTimers.pending()).toHaveLength(0);
      expect(hive.card(id).state).toBe("needs-you");
    });

    it("lets the reply box answer a question a review's retried apply turn asks", async () => {
      const { id, apply } = await applying();
      await apply.end(overloaded);
      apiTimers.fire();
      const retried = lastOf("spec-writer", id);
      const asked = retried.handlers.canUseTool(
        "AskUserQuestion",
        { questions: [{ question: "Keep the Outcome short?", header: "Outcome", options: [{ label: "Yes" }, { label: "No" }], multiSelect: false }] },
        new AbortController().signal,
      );
      await waitFor(() => hive.card(id).pending !== null);
      expect(() => hive.sendMessage(id, "Yes, short.")).not.toThrow();
      await expect(asked).resolves.toMatchObject({ behavior: "allow" });
    });

    it("fails an other API failure with one line", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end({
        kind: "error", message: "Not logged in · Please run /login",
        apiError: { kind: "other", error: "authentication_failed", text: "Not logged in · Please run /login" },
      });
      expect(lastLine(id)).toMatchObject({ kind: "error", message: "The reviewer failed: Not logged in · Please run /login" });
      expect(hive.card(id)).toMatchObject({ state: "needs-you", waiting: null });
    });
  });

  describe("while a card waits", () => {
    it("keeps the role's state: a keeper batch's judging and a Review & sign off request survive", async () => {
      const spec = await inSpec("Review");
      hive.review(spec.id, undefined, { signoff: true });
      await lastOf("spec-reviewer", spec.id).end(limitHit());
      expect(db.getCard(spec.id)).toMatchObject({ signoffAfterReview: true, waiting: { kind: "limit", what: "review", started: true } });
      hive.retryAll();
      expect(turnsOf("spec-reviewer", spec.id)).toHaveLength(2);
      expect(db.getCard(spec.id)!.signoffAfterReview).toBe(true);

      const { id, reviewer } = await inCheck();
      const writers = turnsOf("spec-writer", id).length;
      await reviewer.end({ kind: "ok", report: review([{ where: "Design", problem: "Silent on defaults.", guess: "12" }]) });
      await waitFor(() => turnsOf("spec-writer", id).length === writers + 1);
      const keeper = lastOf("spec-writer", id);
      await keeper.end(limitHit());
      expect(db.getCard(id)).toMatchObject({ judging: { kind: "batch" }, waiting: { kind: "limit", started: true } });
      expect(notes(id).at(-1)).toBe(hitLine("spec keeper"));
      hive.retryAll();
      const again = lastOf("spec-writer", id);
      expect(again.request.message).toBe(
        "Your last turn stopped at the plan's usage limit. Finish judging the issues, then end with your report.");
      await again.end({ kind: "ok", report: keeperReport(keeper.request.message) });
      await waitFor(() => hive.card(id).lane === "tryit");
    });

    it("stops with the role's own line and actions, and Retry while the limit holds waits again", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(limitHit());
      await hive.stop(id);
      expect(lastLine(id)).toMatchObject({ kind: "error", message: "The reviewer was stopped.", actions: ["retry"] });
      expect(hive.card(id)).toMatchObject({ state: "needs-you", waiting: null });
      expect(usage.info().limit?.waiting).toBe(0);
      const reviewers = turnsOf("reviewer", id).length;
      await hive.retry(id);
      // A new reviewer for the same round, held back.
      expect(turnsOf("reviewer", id)).toHaveLength(reviewers);
      expect(stored(id)).toMatchObject({ kind: "limit", started: false });
      expect(hive.card(id).state).toBe("working");
      await expect(Promise.resolve().then(() => hive.retry(id))).rejects.toThrow("The card waits for the 5-hour limit. Stop it first.");
    });

    it("stops a held-back planner as a stopped planner, and an API wait's timer goes with it", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(overloaded);
      expect(apiTimers.pending()).toHaveLength(1);
      await hive.stop(id);
      expect(apiTimers.pending()).toHaveLength(0);
      expect(lastLine(id)).toMatchObject({ kind: "error", message: "The reviewer was stopped." });

      const p = await reviewed("Plan");
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      await hive.signoff(p.id);
      await hive.stop(p.id);
      expect(lastLine(p.id)).toMatchObject({ kind: "error", message: "The planner was stopped.", actions: ["retry"] });
      expect(hive.card(p.id).state).toBe("needs-you");
    });
  });

  describe("restarts", () => {
    it("keeps a stored hold and its waiting card ▶ working with no cut-off line, and carries on at the re-armed reset", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(limitHit());
      const lines = hive.card(id).chat.length;
      hive.close();
      hive = newHive();
      hive.recoverAfterRestart();
      expect(hive.card(id)).toMatchObject({ state: "working", waiting: { kind: "limit", resetsAt: RESET } });
      expect(hive.card(id).chat).toHaveLength(lines);
      expect(holdTimers.pending()).toHaveLength(1);
      holdTimers.fire();
      expect(lastOf("reviewer", id).request.message).toBe("Your last turn stopped at the plan's usage limit. Finish the review and report.");
      expect(notes(id).at(-1)).toBe("The 5-hour limit has reset. The reviewer carries on.");
    });

    it("carries on at startup when the reset passed while the hive was down", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(limitHit());
      hive.close();
      const saved = db.getSetting<{ hold: { resetsAt: string } }>(LIMIT_SETTING)!;
      db.setSetting(LIMIT_SETTING, { ...saved, hold: { ...saved.hold, resetsAt: new Date(Date.now() - 60_000).toISOString() } });
      const before = turnsOf("reviewer", id).length;
      hive = newHive();
      hive.recoverAfterRestart();
      expect(turnsOf("reviewer", id)).toHaveLength(before + 1);
      expect(hive.card(id).waiting).toBeNull();
    });

    it("ends a running retry the restart doesn't resume, so a review's apply turn offers Retry and Retry works", async () => {
      const { id, apply } = await applying();
      await apply.end(overloaded);
      apiTimers.fire();
      expect(stored(id)).toMatchObject({ kind: "api", running: true });
      hive.close();
      hive = newHive();
      hive.recoverAfterRestart();
      expect(stored(id)).toBeNull();
      expect(hive.card(id)).toMatchObject({ state: "needs-you", waiting: null });
      expect(lastLine(id)).toMatchObject({ kind: "error", actions: ["retry"] });
      const writers = turnsOf("spec-writer", id).length;
      await hive.retry(id);
      expect(turnsOf("spec-writer", id)).toHaveLength(writers + 1);
    });

    it("ends a running retry whose resume can't start after a restart", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(overloaded);
      apiTimers.fire();
      expect(stored(id)).toMatchObject({ kind: "api", running: true });
      hive.close();
      brokenRoles.add("reviewer");
      hive = newHive();
      hive.recoverAfterRestart();
      expect(stored(id)).toBeNull();
      expect(hive.card(id)).toMatchObject({ state: "needs-you", waiting: null });
      expect(lastLine(id)).toMatchObject({ kind: "error", message: expect.stringContaining("The reviewer couldn't restart"), actions: ["retry"] });
    });

    it("keeps a running retry the restart resumes, with its attempt", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(overloaded);
      apiTimers.fire();
      const before = turnsOf("reviewer", id).length;
      hive.close();
      hive = newHive();
      hive.recoverAfterRestart();
      expect(turnsOf("reviewer", id)).toHaveLength(before + 1);
      expect(stored(id)).toMatchObject({ kind: "api", attempt: 1, running: true });
      await lastOf("reviewer", id).end(overloaded);
      expect(stored(id)).toMatchObject({ kind: "api", attempt: 2, running: false });
    });

    it("sets an API wait's timer again, with its attempt kept", async () => {
      const { id, reviewer } = await inCheck();
      await reviewer.end(overloaded);
      hive.close();
      hive = newHive();
      hive.recoverAfterRestart();
      expect(hive.card(id)).toMatchObject({ state: "working", waiting: { kind: "api", attempt: 1 } });
      expect(apiTimers.pending()).toHaveLength(1);
      apiTimers.fire();
      expect(lastOf("reviewer", id).request.sessionId).toBe(reviewer.request.sessionId);
      expect(stored(id)).toMatchObject({ kind: "api", attempt: 1, running: true });
    });

    it("holds back a cut-off reviewer resumed while the limit holds, keeping its cut-off message", async () => {
      const { id, reviewer } = await inCheck();
      limit.hit({ type: "five_hour", resetsAt: RESET, cardId: null });
      hive.close();
      const before = turnsOf("reviewer", id).length;
      hive = newHive();
      hive.recoverAfterRestart();
      expect(turnsOf("reviewer", id)).toHaveLength(before);
      expect(stored(id)).toMatchObject({ kind: "limit", what: "turn", sessionId: reviewer.request.sessionId, started: false });
      expect(db.getSession(reviewer.request.sessionId)!.lastMessage).toBe(
        "Your last turn was cut off when the hive stopped. Finish the review and report.");
      expect(hive.card(id).state).toBe("working");
      holdTimers.fire();
      expect(lastOf("reviewer", id).request.message).toBe("Your last turn was cut off when the hive stopped. Finish the review and report.");
    });
  });
});
