// For you (docs/specs/2026-11-27-for-you.md): which cards are listed, what each says, when it started waiting, and the
// order, driven through a fake runner on a throwaway repo, or with cards placed straight in a lane.
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AppProcess, Brief, CardState, ChatItem, ErrorAction, Lane, LaneActionInput, PendingItem, Question, SetupReport, StartCommand,
} from "@hive/shared";
import { DROP_SPEC_QUESTION } from "@hive/shared";
import { entryApp, entryWhatYouGet, forYouActions, openStart, questionLine, waitsForYou, whatItWants } from "./board/forYou";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role } from "./sessions/types";
import { FakeProbe, FakeRunner, keeperReport, makeRepo, makeSpecFormat, settle, waitFor, type TempRepo } from "./testing";

const question: PendingItem = {
  id: "q1", kind: "question",
  questions: [{ question: "Per printer or all?", header: "Scope", multiSelect: false, options: [] }],
};
const error = (message: string): ChatItem => ({ kind: "error", id: "e1", at: "t", message, actions: ["retry"] });
const note: ChatItem = { kind: "message", id: "m1", at: "t", from: "hive", text: "Back to Try it." };

describe("which cards wait for you", () => {
  const card = (lane: Lane, state: CardState = "needs-you") => ({ lane, state });

  it("lists cards under way that need you, in every lane from Refine to Ship", () => {
    for (const lane of ["refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship"] as Lane[]) {
      expect(waitsForYou(card(lane))).toBe(true);
    }
  });

  it("leaves out ideas, landed cards and anything working", () => {
    expect(waitsForYou(card("ideas"))).toBe(false);
    expect(waitsForYou(card("done"))).toBe(false);
    expect(waitsForYou(card("mockup", "working"))).toBe(false);
    expect(waitsForYou(card("tryit", "working"))).toBe(false);
  });
});

// docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Ready, on Home.
describe("an idea whose card is on main", () => {
  const idea = { lane: "ideas" as Lane, state: "needs-you" as CardState };

  it("waits for you once its link no longer waits, and not before, nor without a link", () => {
    expect(waitsForYou(idea, { id: "a", title: "Phase 1", lane: "done" })).toBe(true);
    expect(waitsForYou(idea, { id: "a", title: null, lane: null })).toBe(true);
    expect(waitsForYou(idea, { id: "a", title: "Phase 1", lane: "build" })).toBe(false);
    expect(waitsForYou(idea, null)).toBe(false);
    expect(waitsForYou(idea)).toBe(false);
  });

  it("is ready, naming the card that landed, or saying it's gone", () => {
    const wants = (title: string | null) =>
      whatItWants({ lane: "ideas", pending: null, lastChat: undefined, review: null, waitsFor: { id: "a", title, lane: title ? "done" : null } });
    expect(wants("Phase 1")).toEqual({ kind: "ready", text: "“Phase 1” is on main. Start it when you're ready." });
    expect(wants(null)).toEqual({ kind: "ready", text: "The card it waited for is on main. Start it when you're ready." });
  });

  it("offers Start on its entry", () => {
    const input: LaneActionInput = {
      lane: "ideas", turnRunning: false, pending: false, lastChat: null, spec: null, landing: false, shipPlan: null,
      hasFeedback: false, waitsFor: { id: "a", title: "Phase 1", lane: "done" },
    };
    expect(forYouActions("ready", input).map((a) => [a.id, a.enabled])).toEqual([["start", true]]);
  });
});

describe("what a waiting card wants", () => {
  const wants = (lane: Lane, extra: { pending?: PendingItem; lastChat?: ChatItem; review?: "fresh" | "stale" | "none" } = {}) =>
    whatItWants({ lane, pending: extra.pending ?? null, lastChat: extra.lastChat, review: extra.review ?? null });

  it("puts a question first, then an error line, then the lane", () => {
    expect(wants("build", { pending: question, lastChat: error("Build couldn't start.") }))
      .toEqual({ kind: "question", text: "Per printer or all?" });
    expect(wants("build", { lastChat: error("Build couldn't start.") }))
      .toEqual({ kind: "stuck", text: "Build couldn't start." });
    expect(wants("refine", { lastChat: error("The last reply was cut off.") }).kind).toBe("stuck");
  });

  // docs/specs/2026-12-22-chat-about-this-closes-the-question-at-o.md, The page
  it("says a question you chose to talk over isn't answered, and leaves an unstamped one as it was", () => {
    const talking = { ...question, talking: true } as PendingItem;
    expect(wants("build", { pending: talking }))
      .toEqual({ kind: "question", text: "Not answered, to talk it over: Per printer or all?" });
    expect(wants("build", { pending: question }).text).toBe("Per printer or all?");
  });

  // docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, On Home
  it("says a plan that has to wait in its own words, after a question and ahead of stuck", () => {
    const wait: ChatItem = {
      kind: "error", id: "w1", at: "t", message: "The plan has to wait for code that isn't in this card's worktree.",
      actions: ["park", "retry", "back-to-spec"], wait: { missing: "The editor.", card: null },
    };
    expect(wants("plan", { lastChat: wait }))
      .toEqual({ kind: "plan-waits", text: "The plan has to wait for code that isn't in this card's worktree." });
    expect(wants("plan", { pending: question, lastChat: wait }).kind).toBe("question");
    expect(wants("plan", { lastChat: error("The planner couldn't plan from this spec: no.") }).kind).toBe("stuck");
  });

  // docs/specs/2026-12-03-pause-before-build.md, While it's paused
  it("says a paused card is paused, after a question and ahead of any error line", () => {
    const paused = (extra: { pending?: PendingItem; lastChat?: ChatItem } = {}) =>
      whatItWants({ lane: "plan", pending: extra.pending ?? null, lastChat: extra.lastChat, review: null, paused: true });
    expect(paused()).toEqual({ kind: "paused", text: "Paused before the planner. Resume when you want it planned and built." });
    expect(paused({ lastChat: error("The planner was stopped.") }).kind).toBe("paused");
    expect(paused({ pending: question }).kind).toBe("question");
    expect(wants("plan").kind).toBe("waiting");
  });

  it("counts the other questions and names a permission's tool", () => {
    const two: PendingItem = { ...question, questions: [...(question as any).questions, (question as any).questions[0]] };
    expect(wants("plan", { pending: two }).text).toBe("Per printer or all? (and 1 more)");
    expect(wants("refine", { pending: { id: "p", kind: "permission", toolName: "Bash", detail: "{}" } }))
      .toEqual({ kind: "permission", text: "Allow Bash?" });
  });

  it("makes one question line that a project chat's notification shares", () => {
    const ask = (question: string): Question => ({ question, header: "Q", options: [], multiSelect: false });
    expect(questionLine([ask("Per printer or all?")])).toBe("Per printer or all?");
    expect(questionLine([ask("Per printer or all?"), ask("Which font?"), ask("Max size?")]))
      .toBe("Per printer or all? (and 2 more)");
    expect(questionLine([])).toBe("A question is waiting.");
  });

  it("says each lane's default, and Spec's by its review", () => {
    expect(wants("refine")).toEqual({ kind: "your-turn", text: "Reply to the product owner, or say Good." });
    expect(wants("mockup")).toEqual({ kind: "your-turn", text: "Reply to the designer, or say Good." });
    expect(wants("spec", { review: "none" }).kind).toBe("your-turn");
    expect(wants("spec", { review: "fresh" }).kind).toBe("sign-off");
    expect(wants("spec", { review: "stale" }).kind).toBe("review-again");
    expect(wants("tryit")).toEqual({ kind: "try-it", text: "Ready to test." });
    expect(wants("ship", { lastChat: note })).toEqual({ kind: "land", text: "Ready to land on main." });
    expect(wants("check").kind).toBe("waiting");
  });

  // docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md, What Ship, Home and the card show
  it("says on a Ship card that skipped Try it why, and that Check didn't pass when you moved it on", () => {
    const ship = (skippedTryIt: { reason: string; movedOn: string | null } | null) =>
      whatItWants({ lane: "ship", pending: null, lastChat: note, review: null, skippedTryIt });
    expect(ship(null)).toEqual({ kind: "land", text: "Ready to land on main." });
    expect(ship({ reason: "Only docs change.", movedOn: null })).toEqual({
      kind: "land", text: "Ready to land on main. Try it was skipped: Only docs change.",
    });
    expect(ship({ reason: "Only docs change.", movedOn: "Round 2 still has 1 bug." })).toEqual({
      kind: "land", text: "Check didn't pass, and you moved it on. Try it was skipped: Only docs change.",
    });
  });

  // docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, Home
  describe("a talk lane's ready or waiting", () => {
    const ready = { status: "ready" as const, waitingFor: null };
    const waiting = { status: "waiting" as const, waitingFor: "per printer or all printers" };
    const said = (lane: Lane, turnStatus: typeof ready | typeof waiting, review: "fresh" | "stale" | "none" | null = null) =>
      whatItWants({ lane, pending: null, lastChat: undefined, review, turnStatus });

    it("makes a ready brief, mockup or spec its own kind, with the next step", () => {
      expect(said("refine", ready)).toEqual({ kind: "ready", text: "Brief ready. Say Good, or reply to the product owner." });
      expect(said("mockup", ready)).toEqual({ kind: "ready", text: "Mockup ready. Say Good, or reply to the designer." });
      expect(said("spec", ready, "none"))
        .toEqual({ kind: "ready", text: "Spec ready. Press Review, or reply to the spec writer." });
    });

    it("keeps a waiting card your turn, in the session's words", () => {
      for (const lane of ["refine", "mockup", "spec"] as Lane[]) {
        expect(said(lane, waiting)).toEqual({ kind: "your-turn", text: "Waiting for your reply: per printer or all printers" });
      }
    });

    it("leaves a question, an error line and Spec's review lines first", () => {
      expect(whatItWants({ lane: "refine", pending: question, lastChat: undefined, review: null, turnStatus: ready }).kind)
        .toBe("question");
      expect(whatItWants({ lane: "refine", pending: null, lastChat: error("It failed."), review: null, turnStatus: ready }).kind)
        .toBe("stuck");
      expect(said("spec", waiting, "fresh").kind).toBe("sign-off");
      expect(said("spec", ready, "stale").kind).toBe("review-again");
      expect(said("plan", ready).kind).toBe("waiting");
    });
  });
});

describe("what an entry offers", () => {
  const input = (lane: Lane, extra: Partial<LaneActionInput> = {}): LaneActionInput => ({
    lane, turnRunning: false, pending: false, lastChat: null, spec: null, landing: false, shipPlan: null,
    hasFeedback: false, ...extra,
  });
  const failed = (actions: ErrorAction[]): ChatItem => ({ kind: "error", id: "e", at: "t", message: "It failed.", actions });
  const ids = (kind: Parameters<typeof forYouActions>[0], lane: Lane, extra: Partial<LaneActionInput> = {}) =>
    forYouActions(kind, input(lane, extra)).map((a) => a.id);
  it("offers nothing for a question or a permission, whatever the lane", () => {
    expect(ids("question", "refine", { pending: true })).toEqual([]);
    expect(ids("permission", "spec", { pending: true, spec: { review: "fresh", hasText: true } })).toEqual([]);
    expect(ids("question", "build", { pending: true, lastChat: failed(["retry", "back-to-spec"]) })).toEqual([]);
  });

  it("offers Accept & land on main, primary, and Accept on a Try it card and never Send back", () => {
    expect(forYouActions("try-it", input("tryit"))).toEqual([
      { id: "accept-land", label: "Accept & land on main", primary: true, enabled: true, reason: null },
      { id: "accept", label: "Accept", primary: false, enabled: true, reason: null },
    ]);
    expect(ids("try-it", "tryit", { hasFeedback: true })).toEqual(["accept-land", "accept"]);
  });

  it("on a failed pick, greys Accept and offers the error line's Retry, Back to Build and Back to Spec", () => {
    const actions = forYouActions("stuck", input("tryit", {
      sendBack: true, lastChat: failed(["retry", "back-to-build", "back-to-spec"]),
    }));
    expect(actions).toEqual([
      { id: "accept-land", label: "Accept & land on main", primary: true, enabled: false, reason: "Send your feedback, or edit it away first." },
      { id: "accept", label: "Accept", primary: false, enabled: false, reason: "Send your feedback, or edit it away first." },
      { id: "retry", label: "Retry", primary: false, enabled: true, reason: null },
      { id: "back-to-build", label: "Back to Build", primary: false, enabled: true, reason: null },
      { id: "back-to-spec", label: "Back to Spec", primary: false, enabled: true, reason: null },
    ]);
  });

  it("gives Ship Land on main, always enabled, and Back to Try it; Back to Build only from the error line", () => {
    expect(forYouActions("land", input("ship"))).toEqual([
      { id: "land", label: "Land on main", primary: true, enabled: true, reason: null },
      { id: "back-to-tryit", label: "Back to Try it", primary: false, enabled: true, reason: null },
    ]);
    expect(ids("stuck", "ship", { lastChat: failed(["retry", "back-to-build"]) })).toEqual(["land", "back-to-tryit", "back-to-build"]);
    expect(ids("stuck", "ship", { lastChat: failed(["retry"]) })).toEqual(["land", "back-to-tryit"]);
  });

  it("never gives Ship Retry, Discard them and land or Stop", () => {
    const dirty = { base: "origin/main" as const, uncommitted: ["?? a"], unpushed: 0, tests: null, noTestsReason: "none",
      checkoutBlocks: false, wouldQueue: null };
    expect(ids("stuck", "ship", { lastChat: failed(["retry"]), shipPlan: dirty, turnRunning: true })).toEqual([
      "land", "back-to-tryit",
    ]);
  });

  it("gives other lanes only their Goods, Review, Review & sign off, Sign off and the error line's actions, never Stop", () => {
    expect(ids("your-turn", "refine")).toEqual(["good", "skip-mockup"]);
    expect(ids("your-turn", "refine", { turnRunning: true })).toEqual(["good", "skip-mockup"]);
    expect(ids("your-turn", "mockup")).toEqual(["keep", "dont-keep", "back-to-refine"]);
    expect(ids("stuck", "mockup", { lastChat: failed(["retry"]) })).toEqual(["keep", "dont-keep", "back-to-refine", "retry"]);
    expect(ids("your-turn", "spec", { spec: { review: "none", hasText: true } })).toEqual([
      "review", "review-signoff", "signoff", "back-to-refine",
    ]);
    expect(ids("stuck", "spec", { lastChat: failed(["retry"]) })).toEqual(["review", "review-signoff", "signoff", "back-to-refine", "retry"]);
    expect(ids("stuck", "spec", { lastChat: failed(["review-signoff"]) })).toEqual(["review", "review-signoff", "signoff", "back-to-refine"]);
    expect(ids("stuck", "plan", { lastChat: failed(["retry", "back-to-spec"]) })).toEqual(["retry", "back-to-spec"]);
    expect(ids("stuck", "check", { lastChat: failed(["back-to-build", "move-on"]) })).toEqual(["back-to-build", "move-on"]);
    expect(ids("waiting", "check")).toEqual([]);
  });

  // docs/specs/2026-12-03-pause-before-build.md; Pause before the planner is a switch on the card, not a lane action
  // (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md)
  it("offers no Sign off & pause on a Spec entry, and a paused Plan card's Resume first, then Back to Spec", () => {
    const fresh = { spec: { review: "fresh" as const, hasText: true } };
    expect(forYouActions("sign-off", input("spec", { ...fresh, signedOff: true })).map((a) => [a.id, a.primary, a.enabled])).toEqual([
      ["review", false, false], ["review-signoff", false, false], ["signoff", true, true],
    ]);
    expect(forYouActions("paused", input("plan", { paused: true }))).toEqual([
      { id: "resume", label: "Resume", primary: true, enabled: true, reason: null },
      { id: "back-to-spec", label: "Back to Spec", primary: false, enabled: true, reason: null },
    ]);
  });

  // docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md: Park is a card control, not a lane action
  it("offers no Park in any lane, and nothing at all to a card waiting for Claude's API", () => {
    const lanes: Lane[] = ["ideas", "refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship", "done"];
    const kinds = ["your-turn", "stuck", "try-it", "land", "ready", "waiting"] as const;
    for (const lane of lanes) {
      for (const kind of kinds) {
        expect(ids(kind, lane, { lastChat: failed(["retry", "back-to-spec", "back-to-build", "move-on"]) })).not.toContain("park");
      }
    }
    expect(ids("waiting", "build", { waiting: true })).toEqual([]);
  });
});

describe("which process is the one you open", () => {
  const entry = (what: string, url: string | null, open?: boolean): StartCommand => ({
    what, command: "x", url, ...(open !== undefined ? { open } : {}),
  });

  it("takes the first marked entry with an address, over a later marked one", () => {
    const start = [entry("api", "http://localhost:5200", false), entry("web", "http://localhost:5201", true),
      entry("docs", "http://localhost:5202", true)];
    expect(openStart(start)?.what).toBe("web");
  });

  it("skips a marked entry with no address", () => {
    const start = [entry("worker", null, true), entry("web", "http://localhost:5201", false), entry("api", "http://localhost:5202", false)];
    expect(openStart(start)?.what).toBe("api");
  });

  it("falls back to the last entry with an address for a setup stored before the mark", () => {
    const start = [entry("api", "http://localhost:5200"), entry("web", "http://localhost:5201"), entry("worker", null)];
    expect(openStart(start)?.what).toBe("web");
  });

  it("finds nothing when no entry has an address", () => {
    expect(openStart([entry("cli", null), entry("worker", null, true)])).toBeNull();
    expect(openStart([])).toBeNull();
  });
});

describe("the app line", () => {
  const web: StartCommand = { what: "web", command: "x", dir: ".", port: 5201, url: "http://localhost:5201", open: true };
  const api: StartCommand = { what: "api", command: "y", dir: "api", port: 5200, url: "http://localhost:5200", open: false };
  const setup = (status: SetupReport["status"], start: StartCommand[] = [api, web]): SetupReport => ({
    status, reason: null, copied: [], leftOut: [], installed: "", start, test: "", shared: [], notes: "", data: null,
  });
  const proc = (what: string, port: number | null, state: AppProcess["state"], url: string | null = null): AppProcess => ({
    what, port, url, state, reason: null, output: [], devicePort: null, deviceReason: null,
  });
  const card = (s: SetupReport | null, appStopped = false) => ({ appStopped, setup: s });
  const running = [proc("api", 5200, "running", "http://localhost:5200"), proc("web", 5201, "running", "http://localhost:5201")];

  it("reads the rows in order, the first match winning", () => {
    expect(entryApp(card(setup("running"), true), [])).toEqual({ line: "App stopped" });
    expect(entryApp(card(setup("done"), true), running)).toEqual({ line: "App stopped" });
    expect(entryApp(card(setup("running", [])), [])).toEqual({ line: "App starting…" });
    expect(entryApp(card(null), [])).toEqual({ line: "App didn't start" });
    expect(entryApp(card(setup("failed", [])), [])).toEqual({ line: "App didn't start" });
    expect(entryApp(card(setup("done", [{ what: "cli", command: "z", port: 5200, url: null }])), [proc("cli", 5200, "running")]))
      .toBeNull();
    expect(entryApp(card(setup("done")), [])).toEqual({ line: "App starting…" });
    expect(entryApp(card(setup("done")), [proc("api", 5200, "running"), proc("web", 5201, "starting")]))
      .toEqual({ line: "App starting…" });
    expect(entryApp(card(setup("done")), running)).toEqual({ url: "http://localhost:5201", devicePort: null, deviceReason: null });
    expect(entryApp(card(setup("done")), [proc("api", 5200, "running"), proc("web", 5201, "stopped", "http://localhost:5201")]))
      .toEqual({ line: "App didn't start" });
  });

  it("links the address as the process stores it, rewritten to localhost", () => {
    const loopback = { ...web, url: "http://127.0.0.1:5201/" };
    expect(entryApp(card(setup("done", [loopback])), [proc("web", 5201, "running", "http://localhost:5201/")]))
      .toEqual({ url: "http://localhost:5201/", devicePort: null, deviceReason: null });
  });

  it("matches the process by name and port, reading the port from an older entry's address", () => {
    const old: StartCommand = { what: "the app", command: "x", url: "http://localhost:5203" };
    expect(entryApp(card(setup("done", [old])), [proc("the app", 5203, "running", "http://localhost:5203")]))
      .toEqual({ url: "http://localhost:5203", devicePort: null, deviceReason: null });
    expect(entryApp(card(setup("done", [old])), [proc("the app", 5204, "running", "http://localhost:5204")]))
      .toEqual({ line: "App starting…" });
    expect(entryApp(card(setup("done")), [proc("api", 5201, "running", "http://localhost:5201")]))
      .toEqual({ line: "App starting…" });
  });
});

/** A card row, straight in a lane, for the database and Hive tests that don't walk the lanes. */
// docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md, The server: the table's rows, in order.
describe("what you get", () => {
  const brief = (whatDoneLooksLike: string[]): Brief => ({
    title: "Printer font size", problem: "Too small.", whoItsFor: "Everyone", whatDoneLooksLike, outOfScope: [], openPoints: [],
  });
  const spec = (text: string | null) => ({ text });
  const outcome = "# Font\n\n## Outcome\n\n**What you get:**\n\n- **A size** per `printer`.\n\n**How to verify:**\n\n- Print.\n";

  it("words a Spec card from its spec's What you get, or says there's no spec or nothing under it", () => {
    expect(entryWhatYouGet("spec", null, null)).toEqual({ line: "No spec yet" });
    expect(entryWhatYouGet("spec", null, spec(null))).toEqual({ line: "No spec yet" });
    expect(entryWhatYouGet("spec", null, spec("# Font\n\n## Outcome\n\n- Done.\n"))).toEqual({
      line: "Nothing under What you get yet",
    });
    expect(entryWhatYouGet("spec", brief(["Ignored in Spec"]), spec(outcome))).toEqual({
      from: "spec", markdown: "- **A size** per `printer`.", nothingToTry: null,
    });
  });

  it("carries a Spec card's Nothing to try reason (docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md)", () => {
    const skipping = `${outcome}\n**Nothing to try:**\n\nOnly the planner's instructions change.\n`;
    expect(entryWhatYouGet("spec", null, spec(skipping))).toEqual({
      from: "spec", markdown: "- **A size** per `printer`.", nothingToTry: "Only the planner's instructions change.",
    });
  });

  it("words a Refine card from its brief's What done looks like, leaving blanks out", () => {
    expect(entryWhatYouGet("refine", null, null)).toEqual({ line: "No brief yet" });
    expect(entryWhatYouGet("refine", brief([]), null)).toEqual({ line: "Nothing under What done looks like yet" });
    expect(entryWhatYouGet("refine", brief(["", "  \n"]), null)).toEqual({ line: "Nothing under What done looks like yet" });
    expect(entryWhatYouGet("refine", brief(["Each printer has a size", " ", "Existing printers get 12"]), spec(outcome)))
      .toEqual({ from: "brief", bullets: ["Each printer has a size", "Existing printers get 12"] });
  });

  it("is null in every other lane", () => {
    for (const lane of ["ideas", "mockup", "plan", "build", "check", "tryit", "ship", "done"] as Lane[]) {
      expect(entryWhatYouGet(lane, brief(["Each printer has a size"]), spec(outcome))).toBeNull();
    }
  });
});

function cardRow(id: string, projectId: string, lane: Lane, state: CardState) {
  return {
    id, projectId, title: `Card ${id}`, ideaTitle: "x", ideaText: "x", lane, state, branch: null, worktreePath: null, brief: null,
    moveError: null, specPath: null, reviewedSpecHash: null, reviewApplying: false, plan: null, build: null,
    check: null, setup: null, port: null, feedback: null, appStopped: false, landing: null, landed: null,
    shipAfterCheck: false,
  };
}

describe("when a card started waiting", () => {
  let db: HiveDb;
  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  const since = (id: string) => db.getCard(id)!.waitingSince;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue" });
  });
  afterEach(() => {
    db.close();
    vi.useRealTimers();
  });

  it("restarts when the card starts needing you or changes lane while it does, and only then", () => {
    at("2026-11-27T10:00:00Z");
    db.insertCard(cardRow("a", "p", "build", "working"));
    expect(since("a")).toBe("2026-11-27T10:00:00.000Z");

    at("2026-11-27T10:05:00Z");
    db.updateCard("a", { state: "needs-you" });
    expect(since("a")).toBe("2026-11-27T10:05:00.000Z");

    at("2026-11-27T10:06:00Z");
    db.updateCard("a", { state: "needs-you", moveError: null });
    db.updateCard("a", { title: "Renamed" });
    expect(since("a")).toBe("2026-11-27T10:05:00.000Z");

    at("2026-11-27T10:07:00Z");
    db.updateCard("a", { lane: "tryit" });
    expect(since("a")).toBe("2026-11-27T10:07:00.000Z");

    at("2026-11-27T10:08:00Z");
    db.updateCard("a", { state: "working" });
    expect(since("a")).toBe("2026-11-27T10:07:00.000Z");
    at("2026-11-27T10:09:00Z");
    db.updateCard("a", { lane: "ship", state: "needs-you" });
    expect(since("a")).toBe("2026-11-27T10:09:00.000Z");
  });

  it("is filled in from the newest history row for cards already there when the column arrives", () => {
    vi.useRealTimers();
    const dir = mkdtempSync(join(tmpdir(), "hive-for-you-"));
    const path = join(dir, "hive.db");
    try {
      const old = new HiveDb(path);
      old.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue" });
      old.insertCard(cardRow("talked", "p", "refine", "needs-you"));
      old.insertCard(cardRow("quiet", "p", "tryit", "needs-you"));
      old.addEvent("talked", "chat", { from: "product-owner", text: "Hi", lane: "refine" }, randomUUID(), "2026-11-20T09:00:00.000Z");
      old.addEvent("talked", "chat", { from: "product-owner", text: "Ok", lane: "refine" }, randomUUID(), "2026-11-21T09:00:00.000Z");
      old.close();
      // As the database was before this change.
      const raw = new Database(path);
      raw.exec("ALTER TABLE cards DROP COLUMN waiting_since");
      raw.prepare("UPDATE cards SET created_at = ? WHERE id = 'quiet'").run("2026-11-19T08:00:00.000Z");
      raw.close();

      const reopened = new HiveDb(path);
      expect(reopened.getCard("talked")!.waitingSince).toBe("2026-11-21T09:00:00.000Z");
      expect(reopened.getCard("quiet")!.waitingSince).toBe("2026-11-19T08:00:00.000Z");
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Hive.forYou", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;

  const role = (name: string): Role => ({ name, model: "opus", kind: "work", instructions: `Be the ${name}.` });
  const brief = {
    title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
    whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
  };
  const listed = () => hive.forYou().items.map((i) => ({ id: i.card.id, kind: i.kind, text: i.text }));

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    hive = new Hive({
      db, hub: new EventHub(), git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-27", ports: fakePorts(), apps: fakeApps(),
    });
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
    vi.useRealTimers();
  });

  async function inRefine() {
    await hive.addProject(repo.root);
    const project = hive.board().projects[0]!;
    const card = hive.createCard(project.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    return { id: card.id, po: runner.last, worktree: hive.card(card.id).worktreePath! };
  }

  it("lists a Refine card once the product owner's turn ends, never while it works, and never an idea", async () => {
    const { id, po } = await inRefine();
    hive.createCard(hive.board().projects[0]!.id, "Font", "Another idea.");
    expect(listed()).toEqual([]);

    po.handlers.onSessionCreated();
    await po.end();
    expect(listed()).toEqual([{ id, kind: "your-turn", text: "Reply to the product owner, or say Good." }]);
    expect(hive.forYou().items[0]).toMatchObject({ projectName: "repo", pending: null, card: { lane: "refine" } });
  });

  it("lists a question with its pending item, and drops it once answered", async () => {
    const { id, po } = await inRefine();
    const questions = [{ question: "Per printer or all?", header: "Scope", multiSelect: false,
      options: [{ label: "Per printer", description: "" }, { label: "All", description: "" }] }];
    const decision = po.handlers.canUseTool("AskUserQuestion", { questions }, new AbortController().signal);
    await settle();

    const [item] = hive.forYou().items;
    expect(item).toMatchObject({ kind: "question", text: "Per printer or all?", pending: { kind: "question", questions } });
    hive.answer(item!.pending!.id, { answers: { "Per printer or all?": "Per printer" } });
    await decision;
    expect(listed()).toEqual([]);
  });

  it("shows an error line in the lane as stuck, in the hive's own words", async () => {
    const { id, po } = await inRefine();
    await po.end({ kind: "error", message: "The product owner's turn failed." });
    expect(listed()).toEqual([{ id, kind: "stuck", text: "The product owner's turn failed." }]);
  });

  it("follows Spec's review: your turn, sign off, then review again once the file changes", async () => {
    const { id, po, worktree } = await inRefine();
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(id, { skipMockup: true });
    const writer = runner.last;
    const specFile = join(worktree, hive.card(id).spec!.path);
    writeFileSync(specFile, "# Printer font size\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    expect(listed()[0]!.kind).toBe("your-turn");

    hive.review(id);
    expect(listed()).toEqual([]); // the blind reviewer is reading
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
    expect(listed()[0]).toMatchObject({ kind: "sign-off" });

    writeFileSync(specFile, "# Printer font size\n\nChanged by hand.\n");
    expect(listed()[0]).toMatchObject({ kind: "review-again" });
  });

  // docs/specs/2026-12-01-what-you-get-on-home-s-refine-and-spec-e.md: what a Refine or Spec entry carries, from
  // what the card holds and the spec on disk.
  describe("what you get", () => {
    const whatYouGetOf = (id: string) => hive.forYou().items.find((i) => i.card.id === id)?.whatYouGet;
    const outcome = (bullets: string[]) => [
      "# Printer font size", "", "## Outcome", "", "**What you get:**", "", ...bullets, "", "**How to verify:**", "",
      "- Print a label.", "", "## Key decisions", "", "- **Per printer** (new).", "",
    ].join("\n");

    it("says No brief yet on a Refine entry before write_brief, then carries its bullets, on a question and on your turn", async () => {
      const { id, po } = await inRefine();
      po.handlers.onSessionCreated();
      const questions = [{ question: "Per printer or all?", header: "Scope", multiSelect: false,
        options: [{ label: "Per printer", description: "" }, { label: "All", description: "" }] }];
      const decision = po.handlers.canUseTool("AskUserQuestion", { questions }, new AbortController().signal);
      await settle();
      expect(hive.forYou().items[0]).toMatchObject({ kind: "question", whatYouGet: { line: "No brief yet" } });

      await po.request.hiveTools!.writeBrief!({ ...brief, whatDoneLooksLike: ["Each printer has a size", " ", "Existing ones get 12"] });
      const bullets = { from: "brief", bullets: ["Each printer has a size", "Existing ones get 12"] };
      expect(hive.forYou().items[0]).toMatchObject({ kind: "question", whatYouGet: bullets });

      hive.answer(hive.forYou().items[0]!.pending!.id, { answers: { "Per printer or all?": "Per printer" } });
      await decision;
      await po.end();
      expect(hive.forYou().items[0]).toMatchObject({ kind: "your-turn", whatYouGet: bullets });
      expect(whatYouGetOf(id)).toEqual(bullets);
    });

    it("says No spec yet on a Spec entry before the file is written, then follows the Outcome's What you get on disk", async () => {
      const { id, worktree } = await waitingInRefine();
      await hive.good(id, { skipMockup: true });
      const writer = runner.last;
      writer.handlers.onSessionCreated();
      await writer.end();
      expect(whatYouGetOf(id)).toEqual({ line: "No spec yet" });

      const specFile = join(worktree, hive.card(id).spec!.path);
      writeFileSync(specFile, "# Printer font size\n\nThe spec.\n");
      expect(whatYouGetOf(id)).toEqual({ line: "Nothing under What you get yet" });

      writeFileSync(specFile, outcome(["- **A size per printer**, from 8 to 24,", "  set in `printer.fontSize`."]));
      expect(whatYouGetOf(id)).toEqual({
        from: "spec", markdown: "- **A size per printer**, from 8 to 24,\n  set in `printer.fontSize`.", nothingToTry: null,
      });

      writeFileSync(specFile, outcome(["- **A size per printer**, from 8 to 32."]));
      expect(whatYouGetOf(id)).toEqual({ from: "spec", markdown: "- **A size per printer**, from 8 to 32.", nothingToTry: null });

      // docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md: the line shows before you sign off.
      writeFileSync(specFile, outcome(["- **A size per printer**, from 8 to 32.", "", "**Nothing to try:**", "Only docs change."]));
      expect(whatYouGetOf(id)).toEqual({
        from: "spec", markdown: "- **A size per printer**, from 8 to 32.", nothingToTry: "Only docs change.",
      });
    });
  });

  const actionsOf = (id: string) => hive.forYou().items.find((i) => i.card.id === id)?.actions;

  /** A Refine card with a brief, its product owner's turn over. */
  async function waitingInRefine() {
    const s = await inRefine();
    await s.po.request.hiveTools!.writeBrief!(brief);
    s.po.handlers.onSessionCreated();
    await s.po.end();
    return s;
  }

  /** A Spec card whose spec writer has written the spec, with no review yet. */
  async function writtenSpec() {
    const s = await waitingInRefine();
    await hive.good(s.id, { skipMockup: true });
    const writer = runner.last;
    writeFileSync(join(s.worktree, hive.card(s.id).spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    return s;
  }

  it("offers both Goods on a Refine card waiting for your reply, and drops the card once Good moves it", async () => {
    const { id } = await waitingInRefine();
    expect(actionsOf(id)).toEqual([
      { id: "good", label: "Good · on to Mockup", primary: true, enabled: true, reason: null },
      { id: "skip-mockup", label: "Good · skip to Spec", primary: false, enabled: true, reason: null },
    ]);
    await hive.good(id, { skipMockup: true });
    expect(actionsOf(id)).toBeUndefined();
    expect(hive.card(id).lane).toBe("spec");
  });

  it("offers Keep and Don't keep on a Mockup card, greying Keep until the designer names a mockup", async () => {
    const { id } = await waitingInRefine();
    await hive.good(id);
    const designer = runner.last;
    designer.handlers.onSessionCreated();
    await designer.end();
    expect(actionsOf(id)).toEqual([
      { id: "keep", label: "Good · keep in docs/mockups", primary: true, enabled: false,
        reason: "Keep needs a mockup: the designer hasn't named one yet." },
      { id: "dont-keep", label: "Good · don't keep", primary: false, enabled: true, reason: null },
      { id: "back-to-refine", label: "Back to Refine", primary: false, enabled: true, reason: null },
    ]);
    const folder = hive.card(id).mockup!.folder;
    writeFileSync(join(hive.card(id).worktreePath!, folder, "index.html"), "<p>x</p>");
    await designer.request.hiveTools!.setMockup!({ page: `${folder}/index.html` });
    expect(actionsOf(id)?.[0]).toMatchObject({ id: "keep", enabled: true, reason: null });
  });

  // docs/specs/2026-11-30-mockup-entry-on-for-you-links-to-the-moc.md: the entry carries the card's MockupInfo, and
  // the page builds Open the mockup from it.
  it("carries a Mockup card's mockup, following the designer's newest set_mockup", async () => {
    const { id } = await waitingInRefine();
    await hive.good(id);
    const designer = runner.last;
    designer.handlers.onSessionCreated();
    await designer.end();
    const mockupOf = () => hive.forYou().items.find((i) => i.card.id === id)?.mockup;
    const folder = hive.card(id).mockup!.folder;
    expect(mockupOf()).toEqual({ folder, current: null, kept: null, files: [] });

    writeFileSync(join(hive.card(id).worktreePath!, folder, "index.html"), "<p>x</p>");
    await designer.request.hiveTools!.setMockup!({ page: `${folder}/index.html` });
    expect(mockupOf()).toMatchObject({ current: { kind: "pages", page: `${folder}/index.html` }, files: ["index.html"] });

    const link = "https://claude.ai/design/p/abc123";
    await designer.request.hiveTools!.setMockup!({ link });
    expect(mockupOf()?.current).toEqual({ kind: "link", url: link });
  });

  it("offers Review on a written spec with no review, greys Sign off, and drops the card while the review runs", async () => {
    const { id } = await writtenSpec();
    expect(actionsOf(id)).toEqual([
      { id: "review", label: "Review", primary: false, enabled: true, reason: null },
      { id: "review-signoff", label: "Review & sign off", primary: false, enabled: true, reason: null },
      { id: "signoff", label: "Sign off", primary: true, enabled: false, reason: "Run the review first" },
      { id: "back-to-refine", label: "Back to Refine", primary: false, enabled: true, reason: null, confirm: DROP_SPEC_QUESTION },
    ]);
    // The entry's card carries the switch, so Home's Spec entry shows it live.
    expect(hive.forYou().items.find((i) => i.card.id === id)?.card.pauseBeforePlanner).toBe(false);
    hive.setPauseBeforePlanner(id, true);
    expect(hive.forYou().items.find((i) => i.card.id === id)?.card.pauseBeforePlanner).toBe(true);
    hive.review(id);
    expect(actionsOf(id)).toBeUndefined();
  });

  it("greys Review & sign off with Already reviewed once the review is fresh, as it greys Review", async () => {
    const { id } = await writtenSpec();
    hive.review(id);
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
    expect(actionsOf(id)).toEqual([
      { id: "review", label: "Review", primary: false, enabled: false, reason: "Already reviewed" },
      { id: "review-signoff", label: "Review & sign off", primary: false, enabled: false, reason: "Already reviewed" },
      { id: "signoff", label: "Sign off", primary: true, enabled: true, reason: null },
      { id: "back-to-refine", label: "Back to Refine", primary: false, enabled: true, reason: null, confirm: DROP_SPEC_QUESTION },
    ]);
  });

  // docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md: Home offers both before sign-off, neither after.
  it("offers Back to Mockup and Back to Refine on an unsigned Spec entry with a mockup, and neither once signed off", () => {
    const withMockup: Partial<LaneActionInput> = {
      spec: { review: "none", hasText: true }, mockup: { folder: "docs/mockups/c", current: null, kept: false, files: [] },
    };
    const ids = (extra: Partial<LaneActionInput>) => forYouActions("your-turn", {
      lane: "spec", turnRunning: false, pending: false, lastChat: null, spec: null, landing: false, shipPlan: null,
      hasFeedback: false, ...extra,
    }).map((a) => a.id);
    expect(ids(withMockup)).toEqual(["review", "review-signoff", "signoff", "back-to-mockup", "back-to-refine"]);
    expect(ids({ ...withMockup, signedOff: true })).toEqual(["review", "review-signoff", "signoff"]);
  });

  it("carries the spec writer's question while a review is applied, with its Send & sign off offer", async () => {
    // docs/specs/2026-11-29-send-sign-off-on-the-review-s-questions.md: For you draws the same question card.
    const { id } = await writtenSpec();
    hive.review(id);
    const decision = { kind: "decision", category: "UX", where: "Outcome", stakes: "Unclear.", options: ["A", "B"] };
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [decision] } });
    void runner.last.handlers.canUseTool("AskUserQuestion", {
      questions: [{ question: "A or B?", header: "UX", multiSelect: false, options: [{ label: "A", description: "" }] }],
    }, new AbortController().signal);
    await settle();
    expect(hive.forYou().items.find((i) => i.card.id === id)?.pending).toMatchObject({
      kind: "question", offersSignoff: true,
    });
  });

  it("offers Retry and Back to Spec on a blocked build, and Back to Spec takes the developer's reason to the spec writer", async () => {
    const { id } = await writtenSpec();
    hive.review(id);
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
    await hive.signoff(id);
    await runner.last.end({
      kind: "ok",
      report: {
        status: "done", blockedReason: null, tests: [],
        steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
        chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }],
      },
    });
    await waitFor(() => runner.last.request.role.name === "developer");
    const developer = runner.last;
    developer.handlers.onSessionCreated();
    await developer.end({
      kind: "ok",
      report: { status: "blocked", blockedReason: "No printers table.", summary: "", departures: [], issues: [], decisions: [] },
    });
    await waitFor(() => runner.last.request.role.name === "spec-writer");
    const keeper = runner.last;
    await keeper.end({ kind: "ok", report: keeperReport(keeper.request.message) });
    await waitFor(() => hive.card(id).state === "needs-you");

    expect(hive.card(id).lane).toBe("build");
    expect(actionsOf(id)).toEqual([
      { id: "retry", label: "Retry", primary: false, enabled: true, reason: null },
      { id: "back-to-spec", label: "Back to Spec", primary: false, enabled: true, reason: null },
    ]);
    await hive.backToSpec(id);
    expect(hive.card(id).lane).toBe("spec");
    expect(runner.last.request.role.name).toBe("spec-writer");
    expect(runner.last.request.message).toContain("No printers table.");
  });

  // docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md
  describe("a talk lane's set_status", () => {
    const entry = (id: string) => hive.forYou().items.find((i) => i.card.id === id);

    /** A Refine card with a brief, its product owner's turn still running. */
    async function talking() {
      const s = await inRefine();
      await s.po.request.hiveTools!.writeBrief!(brief);
      s.po.handlers.onSessionCreated();
      return s;
    }

    it("lists a ready brief as ready, and Good moves on without asking", async () => {
      const { id, po } = await talking();
      expect(await po.request.hiveTools!.setStatus!({ status: "ready" })).toMatch(/^Recorded: ready/);
      expect(listed()).toEqual([]); // nothing shows while the turn runs
      await po.end();
      expect(listed()).toEqual([{ id, kind: "ready", text: "Brief ready. Say Good, or reply to the product owner." }]);
      expect(hive.card(id).turnStatus).toEqual({ status: "ready", waitingFor: null });
      expect(entry(id)!.actions.filter((a) => a.confirm)).toEqual([]);
    });

    it("lists a waiting card in the session's words, and Good and Good · skip ask first", async () => {
      const { id, po } = await talking();
      await po.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "  where the guidance\nlives  " });
      await po.end();
      expect(listed()).toEqual([{ id, kind: "your-turn", text: "Waiting for your reply: where the guidance lives" }]);
      expect(entry(id)!.actions.map((a) => [a.id, a.confirm])).toEqual([
        ["good", "The product owner is waiting for your reply: where the guidance lives"],
        ["skip-mockup", "The product owner is waiting for your reply: where the guidance lives"],
      ]);
      // Asking is the page's: the server still moves the card when you press.
      await hive.good(id, { skipMockup: true });
      expect(hive.card(id).lane).toBe("spec");
      expect(hive.card(id).turnStatus).toBeNull();
    });

    it("refuses a waiting with nothing to wait for, and cuts long words to one line", async () => {
      const { id, po } = await talking();
      expect(await po.request.hiveTools!.setStatus!({ status: "waiting" })).toMatch(/^Not recorded: say what/);
      expect(await po.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "   " })).toMatch(/^Not recorded/);
      expect(db.getCard(id)!.turnStatus).toBeNull();
      await po.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "x".repeat(300) });
      const words = db.getCard(id)!.turnStatus!.waitingFor!;
      expect(words.length).toBe(120);
      expect(words.endsWith("…")).toBe(true);
    });

    it("drops the status when the next turn starts, when a question opens, and when a turn fails", async () => {
      const { id, po } = await talking();
      await po.request.hiveTools!.setStatus!({ status: "ready" });
      await po.end();
      expect(hive.card(id).turnStatus).not.toBeNull();

      hive.sendMessage(id, "One more thing.");
      const next = runner.last;
      expect(hive.card(id).turnStatus).toBeNull();
      await next.request.hiveTools!.setStatus!({ status: "ready" });
      const questions = [{ question: "Per printer or all?", header: "Scope", multiSelect: false,
        options: [{ label: "Per printer", description: "" }] }];
      const decision = next.handlers.canUseTool("AskUserQuestion", { questions }, new AbortController().signal);
      await settle();
      expect(hive.card(id).turnStatus).toBeNull();
      hive.answer(hive.card(id).pending!.id, { answers: { "Per printer or all?": "Per printer" } });
      await decision;

      await next.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "the font" });
      await next.end({ kind: "error", message: "The turn failed." });
      expect(hive.card(id).turnStatus).toBeNull();
      expect(listed()).toEqual([{ id, kind: "stuck", text: "The turn failed." }]);
      expect(entry(id)!.actions.filter((a) => a.confirm)).toEqual([]);
    });

    it("keeps the status in the card's row, so a restarted hive still lists it", async () => {
      const { id, po } = await talking();
      await po.request.hiveTools!.setStatus!({ status: "waiting", waitingFor: "the font" });
      await po.end();
      const restarted = new Hive({
        db, hub: new EventHub(), git, runner: new FakeRunner(), probe: new FakeProbe(), role, log: () => {},
        specFormatDir: format.dir, today: () => "2026-11-27", ports: fakePorts(), apps: fakeApps(),
      });
      expect(restarted.forYou().items.map((i) => i.text)).toEqual(["Waiting for your reply: the font"]);
      expect(restarted.card(id).turnStatus).toEqual({ status: "waiting", waitingFor: "the font" });
      restarted.close();
    });

    it("isn't recorded during a spec keeper turn", async () => {
      const { id, po } = await talking();
      db.updateCard(id, { judging: { kind: "batch", issueIds: [] } });
      expect(await po.request.hiveTools!.setStatus!({ status: "ready" })).toBe("Not recorded during a keeper turn.");
      expect(db.getCard(id)!.turnStatus).toBeNull();
    });
  });

  describe("cards placed in a lane", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "blue" });
    });

    it("puts the card waiting longest first, whatever order the cards were made in", () => {
      vi.setSystemTime(new Date("2026-11-27T09:00:00Z"));
      db.insertCard(cardRow("older", "p", "build", "working"));
      vi.setSystemTime(new Date("2026-11-27T09:30:00Z"));
      db.insertCard(cardRow("newer", "p", "tryit", "needs-you"));
      vi.setSystemTime(new Date("2026-11-27T10:00:00Z"));
      db.updateCard("older", { lane: "tryit", state: "needs-you" });
      db.insertCard(cardRow("landed", "p", "done", "needs-you"));

      expect(hive.forYou().items.map((i) => [i.card.id, i.since, i.projectName])).toEqual([
        ["newer", "2026-11-27T09:30:00.000Z", "flux"],
        ["older", "2026-11-27T10:00:00.000Z", "flux"],
      ]);
    });

    it("offers Land on main and Back to Try it on a Ship card without reading git for the plan", () => {
      db.insertCard(cardRow("c", "p", "ship", "needs-you"));
      const shipPlan = vi.spyOn(hive, "shipPlan");
      const [item] = hive.forYou().items;
      expect(item!.actions).toEqual([
        { id: "land", label: "Land on main", primary: true, enabled: true, reason: null },
        { id: "back-to-tryit", label: "Back to Try it", primary: false, enabled: true, reason: null },
      ]);
      expect(shipPlan).not.toHaveBeenCalled();
    });

    it("offers Accept on a Try it card, and on a failed pick greys it and offers the error line's actions; app is null outside Try it", () => {
      vi.setSystemTime(new Date("2026-11-27T09:00:00Z"));
      db.insertCard(cardRow("t", "p", "tryit", "needs-you"));
      vi.setSystemTime(new Date("2026-11-27T09:10:00Z"));
      db.insertCard(cardRow("s", "p", "ship", "needs-you"));
      expect(hive.forYou().items[0]).toMatchObject({
        card: { id: "t" }, kind: "try-it",
        actions: [
          { id: "accept-land", label: "Accept & land on main", primary: true, enabled: true, reason: null },
          { id: "accept", label: "Accept", primary: false, enabled: true, reason: null },
        ],
      });
      expect(hive.forYou().items[1]).toMatchObject({ card: { id: "s" }, kind: "land", app: null });

      db.updateCard("t", { sendBack: { text: "The label overlaps." } });
      db.addEvent("t", "error", {
        message: "The spec keeper couldn't read your feedback.", actions: ["retry", "back-to-build", "back-to-spec"], lane: "tryit",
      }, randomUUID());
      const [item] = hive.forYou().items;
      expect(item).toMatchObject({ kind: "stuck", text: "The spec keeper couldn't read your feedback." });
      expect(item!.actions.map((a) => [a.id, a.enabled, a.reason])).toEqual([
        ["accept-land", false, "Send your feedback, or edit it away first."],
        ["accept", false, "Send your feedback, or edit it away first."],
        ["retry", true, null],
        ["back-to-build", true, null],
        ["back-to-spec", true, null],
      ]);
    });

    it("carries a mockup only in Mockup: a Try it or Ship card that kept one carries null", () => {
      const kept = { folder: "docs/mockups/x", current: { kind: "pages" as const, page: "docs/mockups/x/index.html" }, kept: true };
      db.insertCard(cardRow("t", "p", "tryit", "needs-you"));
      db.insertCard(cardRow("s", "p", "ship", "needs-you"));
      db.insertCard(cardRow("m", "p", "mockup", "needs-you"));
      for (const id of ["t", "s", "m"]) db.updateCard(id, { mockup: kept });
      expect(Object.fromEntries(hive.forYou().items.map((i) => [i.card.id, i.mockup]))).toEqual({
        t: null, s: null, m: { ...kept, files: [] },
      });
    });

    it("carries what you get only in Refine and Spec: Mockup, Try it and Ship cards carry null", () => {
      for (const [id, lane] of [["m", "mockup"], ["t", "tryit"], ["s", "ship"], ["r", "refine"]] as const) {
        db.insertCard(cardRow(id, "p", lane, "needs-you"));
        db.updateCard(id, { brief: { ...brief, whatDoneLooksLike: ["Each printer has a size"] } });
      }
      expect(Object.fromEntries(hive.forYou().items.map((i) => [i.card.id, i.whatYouGet]))).toEqual({
        m: null, t: null, s: null, r: { from: "brief", bullets: ["Each printer has a size"] },
      });
    });

    it("doesn't count a failed landing's error once the card has been back to Try it and accepted again", async () => {
      db.insertCard(cardRow("c", "p", "ship", "needs-you"));
      db.addEvent("c", "error", { message: "The push was refused.", actions: ["retry"], lane: "ship" }, randomUUID());
      expect(listed()).toEqual([{ id: "c", kind: "stuck", text: "The push was refused." }]);

      await hive.backToTryIt("c");
      expect(listed()).toEqual([{ id: "c", kind: "try-it", text: "Ready to test." }]);
      await hive.accept("c");
      expect(listed()).toEqual([{ id: "c", kind: "land", text: "Ready to land on main." }]);
      expect(db.lastChatItem("c", "ship")).toMatchObject({ kind: "message", from: "hive", text: "Back to Try it." });
    });
  });
});

// docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md, The backend.
describe("Hive.forYou's chats", () => {
  let db: HiveDb;
  let hive: Hive;
  const deleting = new Set<string>();
  const ask = (id: string, text: string): PendingItem => ({
    id, kind: "question", questions: [{ question: text, header: "H", multiSelect: false, options: [] }],
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    deleting.clear();
    db = new HiveDb(":memory:");
    db.insertProject({ id: "p", name: "flux", path: "/flux", trustWarning: false, color: "green" });
    const noop = () => {};
    hive = new Hive({
      db, hub: new EventHub(), git, runner: new FakeRunner(), probe: new FakeProbe(),
      role: (name) => ({ name, model: "opus", kind: "work", instructions: "" }), log: noop, specFormatDir: "/nowhere",
      today: () => "2026-12-23", ports: fakePorts(), apps: fakeApps(),
      chats: {
        ideaMade: noop, ideaStarted: noop, ideaStartFailed: noop, phaseMade: noop, ideaNote: noop,
        isDeleting: (id) => deleting.has(id), delete: noop,
      },
    });
  });
  afterEach(() => {
    hive.close();
    db.close();
    vi.useRealTimers();
  });

  it("lists a chat whose question waits, from when it was asked, with the question line, oldest first", () => {
    db.insertCard(cardRow("c", "p", "build", "needs-you"));
    for (const id of ["late", "early", "none", "perm", "gone"]) {
      db.insertChat({ id, projectId: "p", title: `Chat ${id}`, sessionId: `s-${id}` });
    }
    vi.setSystemTime(new Date("2026-12-23T09:00:00Z"));
    db.updateChat("early", { pending: ask("q-early", "Per printer?") });
    db.updateChat("gone", { pending: ask("q-gone", "Gone?") });
    db.updateChat("perm", {
      pending: { id: "q-perm", kind: "permission", toolName: "Bash", detail: "ls" },
    });
    vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
    db.updateChat("late", { pending: ask("q-late", "Which colour?") });
    // A later message moves the chat's updated_at, not when it started waiting.
    vi.setSystemTime(new Date("2026-12-23T11:00:00Z"));
    db.updateChat("early", { updatedAt: "2026-12-23T11:00:00.000Z" });
    deleting.add("gone");

    const { items, chats } = hive.forYou();
    expect(items.map((i) => i.card.id)).toEqual(["c"]);
    expect(chats.map((c) => c.chat.id)).toEqual(["early", "late"]);
    expect(chats[0]).toEqual({
      chat: { id: "early", projectId: "p", title: "Chat early" },
      projectName: "flux", projectColor: "green", projectIcon: null,
      since: "2026-12-23T09:00:00.000Z",
      text: "Per printer?",
      pending: ask("q-early", "Per printer?"),
    });
  });

  it("reads updated_at for a question asked before the hive stored when, and drops the chat once answered", () => {
    db.insertChat({ id: "old", projectId: "p", title: "Old", sessionId: "s" });
    db.updateChat("old", { pending: ask("q", "Still?") });
    db.db.prepare("UPDATE chats SET pending_since = NULL, updated_at = ? WHERE id = 'old'").run("2026-12-01T08:00:00.000Z");
    expect(hive.forYou().chats[0]!.since).toBe("2026-12-01T08:00:00.000Z");

    db.updateChat("old", { pending: null });
    expect(hive.forYou().chats).toEqual([]);
  });
});
