import { describe, expect, it } from "vitest";
import {
  LANE_ACTIONS, LANE_ACTION_LABEL, laneActions, turnStatusLine,
  type ChatItem, type ErrorAction, type LaneActionId, type LaneActionInput, type LaneActionState, type MockupInfo,
  type ReviewState, type ShipPlan,
} from "./index";

/** A mockup the designer has named, with its pages in the folder. */
const named: MockupInfo = {
  folder: "docs/mockups/c1", current: { kind: "pages", page: "docs/mockups/c1/index.html" }, kept: null, files: ["index.html"],
};

const base: LaneActionInput = {
  lane: "refine",
  turnRunning: false,
  pending: false,
  lastChat: null,
  spec: null,
  landing: false,
  shipPlan: null,
  hasFeedback: false,
};

const plan: ShipPlan = {
  base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
};

function error(actions: ErrorAction[]): ChatItem {
  return { kind: "error", id: "e1", at: "2026-11-28T10:00:00Z", message: "It failed.", actions };
}

function actions(input: Partial<LaneActionInput>): LaneActionState[] {
  return laneActions({ ...base, ...input });
}

function one(id: LaneActionId, input: Partial<LaneActionInput>): LaneActionState | undefined {
  return actions(input).find((a) => a.id === id);
}

/** The reason an action is greyed with, or "enabled". */
function why(id: LaneActionId, input: Partial<LaneActionInput>): string | null {
  const action = one(id, input);
  if (!action) throw new Error(`${id} isn't offered`);
  return action.enabled ? "enabled" : action.reason;
}

describe("LANE_ACTIONS", () => {
  it("lists each lane's actions in the spec's order", () => {
    expect(LANE_ACTIONS).toEqual({
      ideas: ["start"],
      refine: ["good", "skip-mockup", "retry", "stop"],
      mockup: ["keep", "dont-keep", "back-to-refine", "retry", "stop"],
      spec: ["review", "review-signoff", "signoff", "back-to-mockup", "back-to-refine", "retry", "stop"],
      plan: ["resume", "park", "retry", "back-to-spec", "stop"],
      build: ["retry", "back-to-spec", "stop"],
      check: ["retry", "back-to-build", "move-on", "back-to-spec", "stop"],
      tryit: ["send-back", "accept-land", "accept", "retry", "back-to-build", "back-to-spec", "stop"],
      ship: ["land", "prepare-and-land", "commit-and-land", "discard-and-land", "leave-queue", "back-to-tryit", "retry", "back-to-build", "stop"],
      done: [],
    });
  });

  it("has every error action among the lane action ids", () => {
    const errorActions: ErrorAction[] = ["retry", "review", "review-signoff", "back-to-spec", "back-to-build", "move-on"];
    for (const id of errorActions) expect(Object.keys(LANE_ACTION_LABEL)).toContain(id);
  });

  it("labels Review once, as Review", () => {
    expect(LANE_ACTION_LABEL.review).toBe("Review");
  });

  it("labels Review & sign off, between Review and Sign off in Spec", () => {
    expect(LANE_ACTION_LABEL["review-signoff"]).toBe("Review & sign off");
    expect(LANE_ACTIONS.spec.slice(0, 3)).toEqual(["review", "review-signoff", "signoff"]);
  });
});

describe("laneActions", () => {
  it("returns the offered actions in the lane's order, with their labels and primary flags", () => {
    const check = actions({
      lane: "check", turnRunning: true, lastChat: error(["move-on", "retry", "back-to-spec", "back-to-build"]),
    });
    expect(check.map((a) => a.id)).toEqual(["retry", "back-to-build", "move-on", "back-to-spec", "stop"]);
    expect(check.map((a) => a.label)).toEqual(["Retry", "Back to Build", "Move on", "Back to Spec", "Stop"]);

    const primary = (input: Partial<LaneActionInput>) => actions(input).filter((a) => a.primary).map((a) => a.label);
    expect(primary({ lane: "refine" })).toEqual(["Good · on to Mockup"]);
    expect(primary({ lane: "mockup", mockup: named })).toEqual(["Good · keep in docs/mockups"]);
    expect(primary({ lane: "spec" })).toEqual(["Sign off"]);
    expect(primary({ lane: "spec", spec: { review: "fresh", hasText: true } })).toEqual(["Sign off"]);
    expect(primary({ lane: "tryit" })).toEqual(["Accept & land on main"]);
    expect(primary({ lane: "tryit", hasFeedback: true })).toEqual(["Send back"]);
    expect(primary({ lane: "ship" })).toEqual(["Land on main"]);
    expect(actions({ lane: "ideas" })).toEqual([
      { id: "start", label: "Start", primary: true, enabled: true, reason: null },
    ]);
    expect(actions({ lane: "refine" }).map((a) => a.label)).toEqual(["Good · on to Mockup", "Good · skip to Spec"]);
    expect(actions({ lane: "mockup", mockup: named }).map((a) => a.label)).toEqual([
      "Good · keep in docs/mockups", "Good · don't keep", "Back to Refine",
    ]);
    expect(actions({ lane: "done" })).toEqual([]);
  });

  it("greys Start only while the idea's title or text is empty, and reads a missing extra as filled", () => {
    expect(why("start", { lane: "ideas" })).toBe("enabled");
    expect(why("start", { lane: "ideas", ideaFilled: true })).toBe("enabled");
    expect(why("start", { lane: "ideas", ideaFilled: false })).toBe("The idea needs a title and a text.");
    expect(one("start", { lane: "ideas", ideaFilled: false })?.primary).toBe(true);
  });

  it("greys both of Refine's Goods while the product owner works or a question is open", () => {
    for (const id of ["good", "skip-mockup"] as const) {
      expect(why(id, {})).toBe("enabled");
      expect(why(id, { turnRunning: true })).toBe("Wait for the product owner to finish");
      expect(why(id, { pending: true })).toBe("Wait for the product owner to finish");
    }
  });

  it("greys Keep as the server refuses it: while the designer works, before a mockup is named, and with no pages", () => {
    const mockup = (over: Partial<MockupInfo>): Partial<LaneActionInput> => ({ lane: "mockup", mockup: { ...named, ...over } });
    expect(why("keep", mockup({}))).toBe("enabled");
    expect(why("keep", { ...mockup({}), turnRunning: true })).toBe("Wait for the designer to finish");
    expect(why("keep", { ...mockup({}), pending: true })).toBe("Wait for the designer to finish");
    expect(why("keep", mockup({ current: null }))).toBe("Keep needs a mockup: the designer hasn't named one yet.");
    expect(why("keep", { lane: "mockup" })).toBe("Keep needs a mockup: the designer hasn't named one yet.");
    expect(why("keep", mockup({ files: [] }))).toBe("There's nothing to keep: the mockup's folder is empty.");
    // A link needs no files: Keep writes its README.
    expect(why("keep", mockup({ current: { kind: "link", url: "https://claude.ai/design/p/1" }, files: [] }))).toBe("enabled");
  });

  it("greys Don't keep only while the designer works or a question is open", () => {
    expect(why("dont-keep", { lane: "mockup" })).toBe("enabled");
    expect(why("dont-keep", { lane: "mockup", turnRunning: true })).toBe("Wait for the designer to finish");
    expect(why("dont-keep", { lane: "mockup", pending: true })).toBe("Wait for the designer to finish");
  });

  it("greys Review with the first matching reason", () => {
    const spec = (review: ReviewState, hasText = true) => ({
      lane: "spec" as const, spec: { review, hasText },
    });
    expect(why("review", spec("none"))).toBe("enabled");
    expect(why("review", spec("stale"))).toBe("enabled");
    expect(why("review", { ...spec("none"), turnRunning: true })).toBe("Wait for the spec writer to finish");
    expect(why("review", { ...spec("running", false), turnRunning: true })).toBe("Wait for the spec writer to finish");
    expect(why("review", spec("none", false))).toBe("Wait for the spec writer to write the spec");
    expect(why("review", { lane: "spec", spec: null })).toBe("Wait for the spec writer to write the spec");
    expect(why("review", spec("running"))).toBe("Wait for the review");
    expect(why("review", spec("applying"))).toBe("Wait for the review");
    expect(why("review", spec("unfinished"))).toBe("Finish the review first");
    expect(why("review", spec("fresh"))).toBe("Already reviewed");
    // An amendment's spec writer skipped the review: you may still run one (docs/specs/2026-11-28-try-it-send-back.md).
    expect(why("review", spec("skipped"))).toBe("enabled");
  });

  it("greys Review & sign off with exactly Review's reasons, and never makes it primary", () => {
    const states: ReviewState[] = ["none", "running", "applying", "unfinished", "fresh", "stale", "skipped"];
    const inputs: Partial<LaneActionInput>[] = [{ lane: "spec", spec: null }];
    for (const review of states) {
      for (const hasText of [true, false]) {
        for (const turnRunning of [false, true]) inputs.push({ lane: "spec", spec: { review, hasText }, turnRunning });
      }
    }
    for (const input of inputs) {
      expect(why("review-signoff", input)).toBe(why("review", input));
      expect(one("review-signoff", input)?.primary).toBe(false);
    }
    const spec = (review: ReviewState) => ({ lane: "spec" as const, spec: { review, hasText: true } });
    expect(why("review-signoff", spec("none"))).toBe("enabled");
    expect(why("review-signoff", spec("fresh"))).toBe("Already reviewed");
    expect(why("review-signoff", spec("unfinished"))).toBe("Finish the review first");
    expect(why("review-signoff", spec("running"))).toBe("Wait for the review");
    expect(why("review-signoff", { ...spec("none"), turnRunning: true })).toBe("Wait for the spec writer to finish");
    expect(why("review-signoff", { lane: "spec", spec: { review: "none", hasText: false } })).toBe(
      "Wait for the spec writer to write the spec",
    );
  });

  it("greys Sign off with the card page's old sentences", () => {
    const spec = (review: "none" | "stale" | "unfinished" | "running" | "applying" | "fresh" | "skipped", turnRunning = false) => ({
      lane: "spec" as const, turnRunning, spec: { review, hasText: true },
    });
    expect(why("signoff", spec("fresh"))).toBe("enabled");
    expect(why("signoff", spec("skipped"))).toBe("enabled");
    expect(why("signoff", spec("skipped", true))).toBe("Wait for the spec writer to finish");
    expect(why("signoff", spec("fresh", true))).toBe("Wait for the spec writer to finish");
    expect(why("signoff", spec("none"))).toBe("Run the review first");
    expect(why("signoff", { lane: "spec", spec: null })).toBe("Run the review first");
    expect(why("signoff", spec("stale"))).toBe("Review the changed spec again first");
    expect(why("signoff", spec("unfinished"))).toBe("Finish the review first");
    expect(why("signoff", spec("running"))).toBe("Wait for the review");
    expect(why("signoff", spec("applying"))).toBe("Wait for the review");
  });

  it("offers Review in Spec with or without an error line", () => {
    const spec = { review: "none" as const, hasText: true };
    expect(one("review", { lane: "spec", spec })).toBeDefined();
    expect(actions({ lane: "spec", spec, lastChat: error(["review"]) }).map((a) => a.id)).toEqual([
      "review", "review-signoff", "signoff", "back-to-refine",
    ]);
    expect(actions({ lane: "spec", spec, lastChat: error(["review-signoff"]) }).map((a) => a.id)).toEqual([
      "review", "review-signoff", "signoff", "back-to-refine",
    ]);
    expect(actions({ lane: "spec", spec, lastChat: error(["retry"]) }).map((a) => a.id)).toEqual([
      "review", "review-signoff", "signoff", "back-to-refine", "retry",
    ]);
  });

  it("offers an error action only when the last chat line is an error that lists it, and its lane lists it", () => {
    expect(one("retry", { lane: "build" })).toBeUndefined();
    const message: ChatItem = { kind: "message", id: "m", at: "", from: "developer", text: "Done." };
    expect(one("retry", { lane: "build", lastChat: message })).toBeUndefined();
    expect(actions({ lane: "build", lastChat: error(["retry", "back-to-spec"]) }).map((a) => a.id)).toEqual([
      "retry", "back-to-spec",
    ]);
    expect(actions({ lane: "build", lastChat: error(["retry"]) }).map((a) => a.id)).toEqual(["retry"]);
    // Refine doesn't list Back to Spec, so a line that carries it offers nothing.
    expect(actions({ lane: "refine", lastChat: error(["back-to-spec"]) }).map((a) => a.id)).toEqual(["good", "skip-mockup"]);
    expect(actions({ lane: "plan", lastChat: error(["move-on"]) }).map((a) => a.id)).toEqual([]);
  });

  it("greys error actions while a turn runs", () => {
    const input = { lane: "check" as const, lastChat: error(["retry", "move-on"]) };
    expect(why("retry", input)).toBe("enabled");
    expect(why("move-on", { ...input, turnRunning: true })).toBe("Wait for the running turn to finish");
  });

  it("offers Stop only while a turn runs, in a lane that lists it", () => {
    expect(one("stop", { lane: "plan" })).toBeUndefined();
    expect(one("stop", { lane: "plan", turnRunning: true })).toEqual({
      id: "stop", label: "Stop", primary: false, enabled: true, reason: null,
    });
    expect(one("stop", { lane: "tryit", turnRunning: true })).toBeUndefined();
    expect(one("stop", { lane: "ideas", turnRunning: true })).toBeUndefined();
  });

  it("offers Stop in Try it only while the seeder runs, and greys Send back and Accept with its line", () => {
    const line = "The seeder is preparing the test data. Wait for it, or Stop it to try the app as it is.";
    const tryit = { lane: "tryit" as const, hasFeedback: true };
    expect(actions({ ...tryit, turnRunning: true }).map((a) => a.id)).toEqual(["send-back", "accept-land", "accept"]);
    expect(actions({ ...tryit, seeding: true, turnRunning: true }).map((a) => a.id)).toEqual([
      "send-back", "accept-land", "accept", "stop",
    ]);
    expect(why("send-back", { ...tryit, seeding: true, turnRunning: true })).toBe(line);
    expect(why("accept-land", { ...tryit, seeding: true, turnRunning: true })).toBe(line);
    expect(why("accept", { ...tryit, seeding: true, turnRunning: true })).toBe(line);
    expect(why("accept", { ...tryit, seeding: true, sendBack: true })).toBe(line);
    expect(why("stop", { ...tryit, seeding: true })).toBe("enabled");
    expect(actions({ ...tryit, seeding: true, waiting: true }).map((a) => a.id)).toEqual([]);
  });

  it("offers only Stop while the card waits for Claude's API, and nothing in Try it", () => {
    const stuck = { lastChat: error(["retry", "back-to-spec", "move-on", "back-to-build"]), waiting: true };
    const ids = (input: Partial<LaneActionInput>) => actions({ ...stuck, ...input }).map((a) => a.id);
    expect(ids({ lane: "spec", spec: { review: "fresh", hasText: true } })).toEqual(["stop"]);
    expect(ids({ lane: "plan" })).toEqual(["stop"]);
    expect(ids({ lane: "build" })).toEqual(["stop"]);
    expect(ids({ lane: "check" })).toEqual(["stop"]);
    expect(ids({ lane: "ship", shipPlan: plan })).toEqual(["stop"]);
    expect(ids({ lane: "tryit", hasFeedback: true })).toEqual([]);
    expect(one("stop", { lane: "check", waiting: true })).toMatchObject({ enabled: true });
    // Not waiting: the lane's actions as before.
    expect(ids({ lane: "check", waiting: false })).toEqual(["retry", "back-to-build", "move-on", "back-to-spec"]);
  });

  // docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md: Park is a card control, not a lane action
  it("lists Park only in Plan, for a plan's wait: elsewhere it's the card's ☰", () => {
    // docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md and 2026-12-03-planner-says-when-a-card-has-to-wait.md
    for (const [lane, ids] of Object.entries(LANE_ACTIONS)) {
      if (lane !== "plan") expect([...ids] as string[], lane).not.toContain("park");
    }
    // Resume, offered only on a paused card, comes before it (docs/specs/2026-12-03-pause-before-build.md).
    expect(LANE_ACTIONS.plan.slice(0, 2)).toEqual(["resume", "park"]);
    // Plan lists it, but offers it only on a line that carries it.
    expect(actions({ lane: "plan", lastChat: error(["retry", "back-to-spec"]) }).map((a) => a.id)).not.toContain("park");
  });

  it("greys Send back and Accept with Try it's reasons", () => {
    const tryit = (input: Partial<LaneActionInput>) => ({ lane: "tryit" as const, ...input });
    expect(why("send-back", tryit({ turnRunning: true, hasFeedback: true }))).toBe("The spec keeper is working. Wait for it to finish.");
    // An empty box: greyed like any empty form, with no reason. Send back always carries words.
    expect(one("send-back", tryit({}))).toMatchObject({ enabled: false, reason: null });
    expect(why("send-back", tryit({ hasFeedback: true }))).toBe("enabled");
    // New words after a failed pick start a new one.
    expect(why("send-back", tryit({ hasFeedback: true, sendBack: true }))).toBe("enabled");

    expect(why("accept", tryit({}))).toBe("enabled");
    expect(why("accept", tryit({ hasFeedback: true }))).toBe("enabled");
    expect(why("accept", tryit({ turnRunning: true }))).toBe("The spec keeper is working. Wait for it to finish.");
    expect(why("accept", tryit({ sendBack: true }))).toBe("Send your feedback, or edit it away first.");
  });

  it("offers Try it's Retry from the error line, and a failed pick's Back to Build and Back to Spec", () => {
    expect(actions({ lane: "tryit" }).map((a) => a.id)).toEqual(["send-back", "accept-land", "accept"]);
    expect(actions({ lane: "tryit", lastChat: error(["retry"]) }).map((a) => a.id)).toEqual([
      "send-back", "accept-land", "accept", "retry",
    ]);
    const failed = actions({ lane: "tryit", sendBack: true, lastChat: error(["retry", "back-to-build", "back-to-spec"]) });
    expect(failed.map((a) => a.label)).toEqual([
      "Send back", "Accept & land on main", "Accept", "Retry", "Back to Build", "Back to Spec",
    ]);
    expect(failed.find((a) => a.id === "back-to-spec")).toMatchObject({ enabled: true, primary: false });
  });

  // docs/specs/2026-12-08-accept-land-on-main-in-try-it.md, The lane action
  describe("Accept & land on main", () => {
    const tryit = (input: Partial<LaneActionInput>) => ({ lane: "tryit" as const, ...input });

    it("is labelled Accept & land on main, right after Send back in Try it", () => {
      expect(LANE_ACTION_LABEL["accept-land"]).toBe("Accept & land on main");
      expect(LANE_ACTIONS.tryit.slice(0, 3)).toEqual(["send-back", "accept-land", "accept"]);
    });

    it("greys with Accept's reasons first, in order, then while the box has text", () => {
      const seeding = "The seeder is preparing the test data. Wait for it, or Stop it to try the app as it is.";
      const keeper = "The spec keeper is working. Wait for it to finish.";
      const stored = "Send your feedback, or edit it away first.";
      const typed = "Send your feedback, or clear it first.";
      expect(why("accept-land", tryit({}))).toBe("enabled");
      expect(why("accept-land", tryit({ seeding: true, turnRunning: true, sendBack: true, hasFeedback: true }))).toBe(seeding);
      expect(why("accept-land", tryit({ turnRunning: true, sendBack: true, hasFeedback: true }))).toBe(keeper);
      expect(why("accept-land", tryit({ sendBack: true, hasFeedback: true }))).toBe(stored);
      expect(why("accept-land", tryit({ sendBack: true }))).toBe(stored);
      expect(why("accept-land", tryit({ hasFeedback: true }))).toBe(typed);
      // Plain Accept keeps its own rule: typed words don't grey it.
      expect(why("accept", tryit({ hasFeedback: true }))).toBe("enabled");
    });

    it("is the main button with an empty box, and Send back is once the box has text", () => {
      expect(one("accept-land", tryit({}))).toMatchObject({ primary: true, enabled: true });
      expect(one("send-back", tryit({}))).toMatchObject({ primary: false });
      expect(one("accept-land", tryit({ hasFeedback: true }))).toMatchObject({ primary: false, enabled: false });
      expect(one("send-back", tryit({ hasFeedback: true }))).toMatchObject({ primary: true, enabled: true });
    });

    it("leaves Try it exactly one main button either way, and plain Accept never", () => {
      const cases: Partial<LaneActionInput>[] = [
        {}, { hasFeedback: true }, { sendBack: true }, { turnRunning: true }, { seeding: true },
        { sendBack: true, lastChat: error(["retry", "back-to-build", "back-to-spec"]) },
        { hasFeedback: true, lastChat: error(["retry"]) },
      ];
      for (const input of cases) {
        const all = actions(tryit(input));
        expect(all.filter((a) => a.primary), JSON.stringify(input)).toHaveLength(1);
        expect(all.find((a) => a.id === "accept")?.primary, JSON.stringify(input)).toBe(false);
      }
    });

    it("never asks first, even while a session says it waits", () => {
      const waiting = { status: "waiting" as const, waitingFor: "per printer" };
      expect(one("accept-land", tryit({ turnStatus: waiting }))?.confirm).toBeUndefined();
      expect(one("accept-land", tryit({ turnStatus: { status: "ready", waitingFor: null } }))?.confirm).toBeUndefined();
    });
  });

  it("greys Land on main with the first matching reason", () => {
    const ship = (input: Partial<LaneActionInput>) => ({ lane: "ship" as const, ...input });
    expect(why("land", ship({ shipPlan: plan }))).toBe("enabled");
    expect(why("land", ship({ landing: true, queuePlace: 1, shipPlan: plan }))).toBe("Landing…");
    expect(why("land", ship({ queuePlace: 2, shipPlan: { ...plan, unpushed: 2 } }))).toBe("Queued to land on main.");
    expect(why("land", ship({ queuePlace: 1 }))).toBe("Queued to land on main.");
    expect(why("land", ship({}))).toBe("Reading what landing will do…");
    expect(why("land", ship({ shipPlan: { ...plan, unpushed: 2, checkoutBlocks: true } }))).toBe(
      "Your local main has 2 commits that aren't on origin. Push them first.",
    );
    expect(why("land", ship({ shipPlan: { ...plan, checkoutBlocks: true, uncommitted: ["?? a"] } }))).toBe(
      "Your checkout has main checked out with uncommitted changes. Commit or stash them first.",
    );
    expect(why("land", ship({ shipPlan: { ...plan, uncommitted: ["?? a"] } }))).toBe(
      "Uncommitted work in the card's worktree won't land.",
    );
  });

  it("offers Discard them and land only with uncommitted work, with Land on main's reasons but the last", () => {
    const ship = (input: Partial<LaneActionInput>) => ({ lane: "ship" as const, ...input });
    expect(one("discard-and-land", ship({}))).toBeUndefined();
    expect(one("discard-and-land", ship({ shipPlan: plan }))).toBeUndefined();
    const dirty = { ...plan, uncommitted: ["?? notes.txt"] };
    expect(why("discard-and-land", ship({ shipPlan: dirty }))).toBe("enabled");
    expect(why("discard-and-land", ship({ shipPlan: dirty, landing: true }))).toBe("Landing…");
    expect(why("discard-and-land", ship({ shipPlan: dirty, queuePlace: 1 }))).toBe("Queued to land on main.");
    expect(why("discard-and-land", ship({ shipPlan: { ...dirty, unpushed: 1 } }))).toBe(
      "Your local main has 1 commits that aren't on origin. Push them first.",
    );
    expect(why("discard-and-land", ship({ shipPlan: { ...dirty, checkoutBlocks: true } }))).toBe(
      "Your checkout has main checked out with uncommitted changes. Commit or stash them first.",
    );
    expect(actions({ lane: "ship", shipPlan: dirty }).map((a) => a.id)).toEqual(["land", "commit-and-land", "discard-and-land", "back-to-tryit"]);
  });

  it("greys Back to Try it while the card lands, and keeps it while the card is queued", () => {
    expect(why("back-to-tryit", { lane: "ship" })).toBe("enabled");
    expect(why("back-to-tryit", { lane: "ship", landing: true })).toBe("The card is landing.");
    expect(why("back-to-tryit", { lane: "ship", queuePlace: 2 })).toBe("enabled");
  });

  it("never greys Land on main for a queue it would join", () => {
    const ship = (input: Partial<LaneActionInput>) => ({ lane: "ship" as const, ...input });
    expect(why("land", ship({ shipPlan: { ...plan, wouldQueue: 2 } }))).toBe("enabled");
    expect(why("discard-and-land", ship({ shipPlan: { ...plan, wouldQueue: 1, uncommitted: ["?? a"] } }))).toBe("enabled");
  });

  it("offers Leave the queue only while the card is queued", () => {
    expect(one("leave-queue", { lane: "ship", shipPlan: plan })).toBeUndefined();
    expect(one("leave-queue", { lane: "ship", shipPlan: plan, queuePlace: null })).toBeUndefined();
    expect(one("leave-queue", { lane: "ship", shipPlan: plan, queuePlace: 2 })).toMatchObject({
      label: "Leave the queue", enabled: true, reason: null, primary: false,
    });
    expect(actions({ lane: "ship", shipPlan: { ...plan, uncommitted: ["?? a"] }, queuePlace: 1 }).map((a) => a.id)).toEqual([
      "land", "commit-and-land", "discard-and-land", "leave-queue", "back-to-tryit",
    ]);
  });

  it("offers Ship's Retry and Back to Build from the error line", () => {
    expect(actions({ lane: "ship", shipPlan: plan, lastChat: error(["retry", "back-to-build"]) }).map((a) => a.id)).toEqual([
      "land", "back-to-tryit", "retry", "back-to-build",
    ]);
  });

  // docs/changelog/2026-12-24-prepare-again-in-ship.md
  it("puts Ship's way on first, as the one main button: from the line, or from the plan where there's no line", () => {
    const main = (input: Parameters<typeof actions>[0]) => actions(input).filter((a) => a.primary).map((a) => a.id);
    const cut = error(["prepare-and-land", "retry", "back-to-build"]);
    expect(actions({ lane: "ship", shipPlan: plan, lastChat: cut }).map((a) => a.id)).toEqual([
      "land", "prepare-and-land", "back-to-tryit", "retry", "back-to-build",
    ]);
    expect(main({ lane: "ship", shipPlan: plan, lastChat: cut })).toEqual(["prepare-and-land"]);
    // docs/changelog/2026-12-24-prepare-again-discards-files.md
    const prepare = (uncommitted: string[]) =>
      actions({ lane: "ship", shipPlan: { ...plan, uncommitted }, lastChat: cut }).find((a) => a.id === "prepare-and-land")!;
    expect(prepare([])).toEqual({ id: "prepare-and-land", label: "Prepare again & land", primary: true, enabled: true, reason: null });
    expect(prepare(["?? left.log"])).toMatchObject({
      label: "Discard them, prepare again & land", primary: true, enabled: true, files: ["?? left.log"],
      confirm: expect.stringMatching(/^This discards the uncommitted files/),
    });
    const dirty = { ...plan, uncommitted: ["?? a.uid"], offers: ["commit-and-land" as const] };
    const left = error(["commit-and-land", "discard-and-land"]);
    for (const lastChat of [left, null]) {
      expect(actions({ lane: "ship", shipPlan: dirty, lastChat }).map((a) => a.id)).toEqual([
        "land", "commit-and-land", "discard-and-land", "back-to-tryit",
      ]);
      expect(main({ lane: "ship", shipPlan: dirty, lastChat })).toEqual(["commit-and-land"]);
    }
    // An ordinary failure doesn't make either the main button, whatever an older plan says.
    expect(main({ lane: "ship", shipPlan: dirty, lastChat: error(["retry", "back-to-build"]) })).toEqual(["land"]);
  });

  // docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md
  it("offers Commit them and land on any uncommitted files, the main button only when Ship's line offers it", () => {
    const dirty = { ...plan, uncommitted: ["?? a.uid", " M b.gd"] };
    const ids = (input: Parameters<typeof actions>[0]) => actions(input).map((a) => a.id);
    const main = (input: Parameters<typeof actions>[0]) => actions(input).filter((a) => a.primary).map((a) => a.id);
    expect(ids({ lane: "ship", shipPlan: dirty })).toEqual(["land", "commit-and-land", "discard-and-land", "back-to-tryit"]);
    expect(main({ lane: "ship", shipPlan: dirty })).toEqual(["land"]);
    expect(one("commit-and-land", { lane: "ship", shipPlan: dirty })).toMatchObject({ enabled: true, primary: false });
    expect(main({ lane: "ship", shipPlan: dirty, lastChat: error(["retry"]) })).toEqual(["land"]);
    expect(main({ lane: "ship", shipPlan: dirty, lastChat: error(["commit-and-land", "discard-and-land"]) }))
      .toEqual(["commit-and-land"]);
    // Neither files nor a line: not offered.
    expect(one("commit-and-land", { lane: "ship", shipPlan: plan })).toBeUndefined();
    expect(one("commit-and-land", { lane: "ship", shipPlan: plan, lastChat: error(["retry"]) })).toBeUndefined();
  });
});

// docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md
describe("Accept & land on main with uncommitted files", () => {
  const tryit = (input: Partial<LaneActionInput>) => one("accept-land", { lane: "tryit", ...input });

  it("asks with the files and both choices, and stays the main button", () => {
    const files = ["?? a.gd.uid", " M b.gd"];
    expect(tryit({ shipPlan: { ...plan, uncommitted: files } })).toEqual({
      id: "accept-land", label: "Accept & land on main", primary: true, enabled: true, reason: null,
      confirm: expect.stringMatching(/^The card's worktree has uncommitted files that wouldn't land\. They can include what the app and its test data wrote while you tried it/),
      files, choices: ["commit-and-land", "discard-and-land"],
    });
  });

  it("asks nothing with a clean worktree or no plan", () => {
    for (const shipPlan of [plan, null]) {
      const a = tryit({ shipPlan })!;
      expect(a).toMatchObject({ primary: true, enabled: true });
      expect(a).not.toHaveProperty("confirm");
      expect(a).not.toHaveProperty("files");
      expect(a).not.toHaveProperty("choices");
    }
  });
});

// docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The confirmation
describe("a talk lane's ready or waiting", () => {
  const waiting = { status: "waiting" as const, waitingFor: "where the guidance lives" };
  const ready = { status: "ready" as const, waitingFor: null };
  const confirms = (input: Partial<LaneActionInput>) =>
    laneActions({ ...base, ...input }).map((a) => [a.id, a.confirm ?? null]);

  it("makes the actions that move on ask first while the session waits, naming the session", () => {
    const asks = "The product owner is waiting for your reply: where the guidance lives";
    expect(confirms({ lane: "refine", turnStatus: waiting })).toEqual([["good", asks], ["skip-mockup", asks]]);
    expect(confirms({ lane: "mockup", turnStatus: waiting, mockup: named })).toEqual([
      ["keep", "The designer is waiting for your reply: where the guidance lives"],
      ["dont-keep", "The designer is waiting for your reply: where the guidance lives"],
      ["back-to-refine", null],
          ]);
    const spec = { review: "fresh" as ReviewState, hasText: true };
    const writer = "The spec writer is waiting for your reply: where the guidance lives";
    expect(confirms({ lane: "spec", spec, turnStatus: waiting })).toEqual([
      ["review", writer], ["review-signoff", writer], ["signoff", writer],
      ["back-to-refine", "This drops the draft spec. The next time the card enters Spec, a new spec writer writes it again."],
    ]);
  });

  it("never asks on Retry or Stop, for a ready session, or with no status", () => {
    const failed = error(["retry"]);
    expect(confirms({ lane: "refine", turnStatus: waiting, lastChat: failed, turnRunning: true }))
      .toEqual([["good", expect.any(String)], ["skip-mockup", expect.any(String)], ["retry", null], ["stop", null]]);
    expect(confirms({ lane: "refine", turnStatus: ready })).toEqual([["good", null], ["skip-mockup", null]]);
    expect(confirms({ lane: "refine" })).toEqual([["good", null], ["skip-mockup", null]]);
    // An action that doesn't ask has no confirm key at all, so a list compared whole is unchanged.
    expect(laneActions({ ...base, turnStatus: ready })[0]).not.toHaveProperty("confirm");
  });

  it("words the status line for each talk lane, and none elsewhere", () => {
    expect(turnStatusLine("refine", ready)).toBe("Brief ready");
    expect(turnStatusLine("mockup", ready)).toBe("Mockup ready");
    expect(turnStatusLine("spec", ready)).toBe("Spec ready");
    expect(turnStatusLine("spec", waiting)).toBe("Waiting for your reply: where the guidance lives");
    expect(turnStatusLine("refine", null)).toBeNull();
    expect(turnStatusLine("plan", ready)).toBeNull();
  });
});

describe("Start on an idea that waits for another card", () => {
  it("is greyed with Start's reason while the card it waits for isn't on main", () => {
    const waitsFor = { id: "a", title: "Phase 1", lane: "build" as const };
    expect(why("start", { lane: "ideas", waitsFor })).toBe("Start waits until “Phase 1” is on main.");
    // The wait wins over empty fields: it's the reason a saved idea has too.
    expect(why("start", { lane: "ideas", waitsFor, ideaFilled: false })).toBe("Start waits until “Phase 1” is on main.");
  });

  it("is enabled once the card is in Done, or gone", () => {
    expect(why("start", { lane: "ideas", waitsFor: { id: "a", title: "Phase 1", lane: "done" } })).toBe("enabled");
    expect(why("start", { lane: "ideas", waitsFor: { id: "a", title: null, lane: null } })).toBe("enabled");
    expect(why("start", { lane: "ideas", waitsFor: null })).toBe("enabled");
  });
});

// docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, The actions. Park is otherwise a card control in the
// card's ☰ (docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md): only the wait line carries it.
describe("a plan that has to wait", () => {
  const building = { id: "c2", title: "Editor: lanes and steps", lane: "build" as const };
  function waitLine(card: { id: string; title: string | null; lane: LaneActionInput["lane"] | null } | null): ChatItem {
    return {
      kind: "error", id: "w1", at: "2026-12-03T10:00:00Z", message: "The plan has to wait.",
      actions: ["park", "retry", "back-to-spec"], wait: { missing: "The lanes editor.", card },
    };
  }

  it("puts Park first and makes it the main button, then Retry and Back to Spec", () => {
    const list = actions({ lane: "plan", lastChat: waitLine(building) });
    expect(list.map((a) => [a.id, a.label, a.primary])).toEqual([
      ["park", "Park", true], ["retry", "Retry", false], ["back-to-spec", "Back to Spec", false],
    ]);
  });

  it("makes Retry the main button once the named card is on main: every planner turn brings in the latest main", () => {
    // docs/changelog/2026-12-12-planner-brings-in-the-latest-main.md
    const list = actions({ lane: "plan", lastChat: waitLine({ ...building, lane: "done" }) });
    expect(list.map((a) => [a.id, a.primary])).toEqual([["park", false], ["retry", true], ["back-to-spec", false]]);
    // A card deleted since, or no card, leaves Park the main button.
    expect(actions({ lane: "plan", lastChat: waitLine(null) }).filter((a) => a.primary).map((a) => a.id)).toEqual(["park"]);
    expect(actions({ lane: "plan", lastChat: waitLine({ id: "c2", title: null, lane: null }) }).filter((a) => a.primary).map((a) => a.id))
      .toEqual(["park"]);
    // Retry on any other Plan line stays a plain button.
    expect(one("retry", { lane: "plan", lastChat: error(["retry", "back-to-spec"]) })?.primary).toBe(false);
  });

  it("puts Park first on a wait with no card too", () => {
    expect(actions({ lane: "plan", lastChat: waitLine(null) }).map((a) => a.id)).toEqual(["park", "retry", "back-to-spec"]);
  });

  it("offers Park only on the line that carries it: never on a blocked plan, with no line, or outside Plan", () => {
    expect(actions({ lane: "plan", lastChat: error(["retry", "back-to-spec"]) }).map((a) => a.id)).toEqual(["retry", "back-to-spec"]);
    expect(actions({ lane: "plan" }).map((a) => a.id)).toEqual([]);
    expect(one("park", { lane: "build", lastChat: waitLine(building) })).toBeUndefined();
  });

  it("greys Park on the line while a turn runs, and drops it while the card waits for Claude's API", () => {
    expect(why("park", { lane: "plan", lastChat: waitLine(building), turnRunning: true })).toBe("Wait for the running turn to finish");
    expect(actions({ lane: "plan", lastChat: waitLine(building), waiting: true }).map((a) => a.id)).toEqual(["stop"]);
  });

  it("asks that the idea waits for the named card", () => {
    expect(one("park", { lane: "plan", branch: "hive/beer", lastChat: waitLine(building) })?.confirm).toBe(
      "Park this card? It goes back to Ideas and waits for “Editor: lanes and steps”. Its work is kept on hive/beer. Start begins again from the latest main.",
    );
  });

  it("says the idea is ready to Start when the named card is in Done", () => {
    expect(one("park", { lane: "plan", branch: "hive/beer", lastChat: waitLine({ ...building, lane: "done" }) })?.confirm).toBe(
      "Park this card? It goes back to Ideas, ready to Start, since “Editor: lanes and steps” is on main. Its work is kept on hive/beer. Start begins again from the latest main.",
    );
  });

  it("asks today's line with no card, or while a turn runs", () => {
    const today = "Park this card? It goes back to Ideas, and its work is kept on hive/beer. Start begins again from the latest main.";
    expect(one("park", { lane: "plan", branch: "hive/beer", lastChat: waitLine(null) })?.confirm).toBe(today);
    expect(one("park", { lane: "plan", branch: "hive/beer", lastChat: waitLine({ id: "c2", title: null, lane: null }) })?.confirm).toBe(today);
    expect(one("park", { lane: "plan", branch: "hive/beer", lastChat: waitLine(building), turnRunning: true })?.confirm).toBe(today);
  });
});

describe("Pause before the planner, and a paused card", () => {
  // docs/specs/2026-12-03-pause-before-build.md, docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md

  it("has no Sign off & pause: the pause is a switch on the card, not a lane action", () => {
    expect(LANE_ACTIONS.spec).toEqual(["review", "review-signoff", "signoff", "back-to-mockup", "back-to-refine", "retry", "stop"]);
    expect(Object.values(LANE_ACTION_LABEL)).not.toContain("Sign off & pause");
    const list = actions({ lane: "spec", spec: { review: "fresh", hasText: true }, signedOff: true });
    expect(list.map((a) => [a.id, a.primary])).toEqual([["review", false], ["review-signoff", false], ["signoff", true]]);
  });

  it("offers a paused Plan card exactly Resume, as the main button, then Back to Spec, both enabled", () => {
    expect(LANE_ACTION_LABEL.resume).toBe("Resume");
    expect(actions({ lane: "plan", paused: true })).toEqual([
      { id: "resume", label: "Resume", primary: true, enabled: true, reason: null },
      { id: "back-to-spec", label: "Back to Spec", primary: false, enabled: true, reason: null },
    ]);
  });

  it("offers no Resume on a Plan card that isn't paused, and Back to Spec only on an error line that carries it", () => {
    expect(actions({ lane: "plan" })).toEqual([]);
    expect(actions({ lane: "plan", paused: false, turnRunning: true }).map((a) => a.id)).toEqual(["stop"]);
    expect(actions({ lane: "plan", lastChat: error(["retry", "back-to-spec"]) }).map((a) => a.id)).toEqual(["retry", "back-to-spec"]);
    expect(why("back-to-spec", { lane: "plan", lastChat: error(["back-to-spec"]), turnRunning: true })).toBe(
      "Wait for the running turn to finish",
    );
    expect(one("resume", { lane: "plan", lastChat: error(["retry"]) })).toBeUndefined();
  });
});

describe("a backend that can't be reached", () => {
  it("greys every action on offer as Can't reach <machine>., Stop included", () => {
    const greyed = actions({ lane: "check", turnRunning: true, reachable: false, machine: "studio" });
    expect(greyed.map((a) => a.id)).toEqual(["stop"]);
    expect(greyed.every((a) => !a.enabled && a.reason === "Can't reach studio.")).toBe(true);
    const error_ = actions({ lane: "check", lastChat: error(["retry", "back-to-build"]), reachable: false, machine: "studio" });
    expect(error_.map((a) => [a.id, a.enabled, a.reason])).toEqual([
      ["retry", false, "Can't reach studio."],
      ["back-to-build", false, "Can't reach studio."],
    ]);
  });

  it("reads missing as reachable, and names this backend without a machine", () => {
    expect(why("good", { lane: "refine" })).toBe("enabled");
    expect(why("good", { lane: "refine", reachable: true })).toBe("enabled");
    expect(why("good", { lane: "refine", reachable: false })).toBe("Can't reach this backend.");
  });
});

describe("Back to Refine and Back to Mockup", () => {
  it("offers Back to Refine in Mockup: enabled when idle, greyed while the designer works, never asking", () => {
    expect(one("back-to-refine", { lane: "mockup", mockup: named })).toEqual({
      id: "back-to-refine", label: "Back to Refine", primary: false, enabled: true, reason: null,
    });
    expect(why("back-to-refine", { lane: "mockup", turnRunning: true })).toBe("Wait for the designer to finish");
    expect(why("back-to-refine", { lane: "mockup", pending: true })).toBe("Wait for the designer to finish");
    expect(one("back-to-mockup", { lane: "mockup", mockup: named })).toBeUndefined();
  });

  it("offers Back to Refine in Spec with no spec text, and Back to Mockup only with a mockup, both asking first", () => {
    const drop = "This drops the draft spec. The next time the card enters Spec, a new spec writer writes it again.";
    const noMockup = actions({ lane: "spec" });
    expect(noMockup.find((a) => a.id === "back-to-mockup")).toBeUndefined();
    expect(one("back-to-refine", { lane: "spec" })).toMatchObject({ enabled: true, primary: false, confirm: drop });
    const withMockup = actions({ lane: "spec", mockup: { ...named, kept: true } });
    expect(withMockup.map((a) => a.id)).toEqual(["review", "review-signoff", "signoff", "back-to-mockup", "back-to-refine"]);
    expect(withMockup.find((a) => a.id === "back-to-mockup")).toMatchObject({ label: "Back to Mockup", enabled: true, confirm: drop });
  });

  it("greys both in Spec while the writer works or the review runs, and offers neither once signed off", () => {
    const m = { mockup: named };
    expect(why("back-to-refine", { lane: "spec", turnRunning: true })).toBe("Wait for the spec writer to finish");
    expect(why("back-to-mockup", { lane: "spec", pending: true, ...m })).toBe("Wait for the spec writer to finish");
    expect(why("back-to-refine", { lane: "spec", spec: { review: "running", hasText: true } })).toBe("Wait for the review");
    expect(why("back-to-refine", { lane: "spec", turnRunning: true, spec: { review: "running", hasText: true } })).toBe("Wait for the review");
    expect(why("back-to-mockup", { lane: "spec", spec: { review: "applying", hasText: true }, ...m })).toBe("Wait for the review");
    expect(one("back-to-refine", { lane: "spec", signedOff: true })).toBeUndefined();
    expect(one("back-to-mockup", { lane: "spec", signedOff: true, ...m })).toBeUndefined();
    expect(one("back-to-refine", { lane: "mockup", signedOff: true })).toBeUndefined();
    expect(actions({ lane: "spec", waiting: true, turnRunning: true, ...m }).map((a) => a.id)).toEqual(["stop"]);
  });
});
