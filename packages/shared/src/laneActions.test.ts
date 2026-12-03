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
      refine: ["good", "skip-mockup", "retry", "stop", "park"],
      mockup: ["keep", "dont-keep", "retry", "stop", "park"],
      spec: ["review", "review-signoff", "signoff", "retry", "stop", "park"],
      plan: ["retry", "back-to-spec", "stop", "park"],
      build: ["retry", "back-to-spec", "stop", "park"],
      check: ["retry", "back-to-build", "move-on", "back-to-spec", "stop", "park"],
      tryit: ["send-back", "accept", "retry", "back-to-build", "back-to-spec", "park"],
      ship: ["land", "discard-and-land", "leave-queue", "back-to-tryit", "retry", "back-to-build", "stop"],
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
    expect(check.map((a) => a.id)).toEqual(["retry", "back-to-build", "move-on", "back-to-spec", "stop", "park"]);
    expect(check.map((a) => a.label)).toEqual(["Retry", "Back to Build", "Move on", "Back to Spec", "Stop", "Park"]);

    const primary = (input: Partial<LaneActionInput>) => actions(input).filter((a) => a.primary).map((a) => a.label);
    expect(primary({ lane: "refine" })).toEqual(["Good · on to Mockup"]);
    expect(primary({ lane: "mockup", mockup: named })).toEqual(["Good · keep in docs/mockups"]);
    expect(primary({ lane: "spec" })).toEqual(["Sign off"]);
    expect(primary({ lane: "spec", spec: { review: "fresh", hasText: true } })).toEqual(["Sign off"]);
    expect(primary({ lane: "tryit" })).toEqual(["Send back"]);
    expect(primary({ lane: "ship" })).toEqual(["Land on main"]);
    expect(actions({ lane: "ideas" })).toEqual([
      { id: "start", label: "Start", primary: true, enabled: true, reason: null },
    ]);
    expect(actions({ lane: "refine" }).map((a) => a.label)).toEqual(["Good · on to Mockup", "Good · skip to Spec", "Park"]);
    expect(actions({ lane: "mockup", mockup: named }).map((a) => a.label)).toEqual([
      "Good · keep in docs/mockups", "Good · don't keep", "Park",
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
      "review", "review-signoff", "signoff", "park",
    ]);
    expect(actions({ lane: "spec", spec, lastChat: error(["review-signoff"]) }).map((a) => a.id)).toEqual([
      "review", "review-signoff", "signoff", "park",
    ]);
    expect(actions({ lane: "spec", spec, lastChat: error(["retry"]) }).map((a) => a.id)).toEqual([
      "review", "review-signoff", "signoff", "retry", "park",
    ]);
  });

  it("offers an error action only when the last chat line is an error that lists it, and its lane lists it", () => {
    expect(one("retry", { lane: "build" })).toBeUndefined();
    const message: ChatItem = { kind: "message", id: "m", at: "", from: "developer", text: "Done." };
    expect(one("retry", { lane: "build", lastChat: message })).toBeUndefined();
    expect(actions({ lane: "build", lastChat: error(["retry", "back-to-spec"]) }).map((a) => a.id)).toEqual([
      "retry", "back-to-spec", "park",
    ]);
    expect(actions({ lane: "build", lastChat: error(["retry"]) }).map((a) => a.id)).toEqual(["retry", "park"]);
    // Refine doesn't list Back to Spec, so a line that carries it offers nothing.
    expect(actions({ lane: "refine", lastChat: error(["back-to-spec"]) }).map((a) => a.id)).toEqual(["good", "skip-mockup", "park"]);
    expect(actions({ lane: "plan", lastChat: error(["move-on"]) }).map((a) => a.id)).toEqual(["park"]);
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

  it("offers only Stop and Park while the card waits for Claude's API, and only Park in Try it", () => {
    const stuck = { lastChat: error(["retry", "back-to-spec", "move-on", "back-to-build"]), waiting: true };
    const ids = (input: Partial<LaneActionInput>) => actions({ ...stuck, ...input }).map((a) => a.id);
    expect(ids({ lane: "spec", spec: { review: "fresh", hasText: true } })).toEqual(["stop", "park"]);
    expect(ids({ lane: "plan" })).toEqual(["stop", "park"]);
    expect(ids({ lane: "build" })).toEqual(["stop", "park"]);
    expect(ids({ lane: "check" })).toEqual(["stop", "park"]);
    expect(ids({ lane: "ship", shipPlan: plan })).toEqual(["stop"]);
    expect(ids({ lane: "tryit", hasFeedback: true })).toEqual(["park"]);
    expect(one("stop", { lane: "check", waiting: true })).toMatchObject({ enabled: true });
    expect(one("park", { lane: "check", waiting: true })).toMatchObject({ enabled: true });
    // Not waiting: the lane's actions as before.
    expect(ids({ lane: "check", waiting: false })).toEqual(["retry", "back-to-build", "move-on", "back-to-spec", "park"]);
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
    expect(actions({ lane: "tryit" }).map((a) => a.id)).toEqual(["send-back", "accept", "park"]);
    expect(actions({ lane: "tryit", lastChat: error(["retry"]) }).map((a) => a.id)).toEqual(["send-back", "accept", "retry", "park"]);
    const failed = actions({ lane: "tryit", sendBack: true, lastChat: error(["retry", "back-to-build", "back-to-spec"]) });
    expect(failed.map((a) => a.label)).toEqual(["Send back", "Accept", "Retry", "Back to Build", "Back to Spec", "Park"]);
    expect(failed.find((a) => a.id === "back-to-spec")).toMatchObject({ enabled: true, primary: false });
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
    expect(actions({ lane: "ship", shipPlan: dirty }).map((a) => a.id)).toEqual(["land", "discard-and-land", "back-to-tryit"]);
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
      "land", "discard-and-land", "leave-queue", "back-to-tryit",
    ]);
  });

  it("offers Ship's Retry and Back to Build from the error line", () => {
    expect(actions({ lane: "ship", shipPlan: plan, lastChat: error(["retry", "back-to-build"]) }).map((a) => a.id)).toEqual([
      "land", "back-to-tryit", "retry", "back-to-build",
    ]);
  });
});

// docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The confirmation
describe("a talk lane's ready or waiting", () => {
  const waiting = { status: "waiting" as const, waitingFor: "where the guidance lives" };
  const ready = { status: "ready" as const, waitingFor: null };
  const confirms = (input: Partial<LaneActionInput>) =>
    laneActions({ ...base, ...input }).map((a) => [a.id, a.confirm ?? null]);
  const parks = "Park this card? It goes back to Ideas, and its work is kept on its branch. Start begins again from the latest main.";

  it("makes the actions that move on ask first while the session waits, naming the session", () => {
    const asks = "The product owner is waiting for your reply: where the guidance lives";
    expect(confirms({ lane: "refine", turnStatus: waiting })).toEqual([["good", asks], ["skip-mockup", asks], ["park", parks]]);
    expect(confirms({ lane: "mockup", turnStatus: waiting, mockup: named })).toEqual([
      ["keep", "The designer is waiting for your reply: where the guidance lives"],
      ["dont-keep", "The designer is waiting for your reply: where the guidance lives"],
      ["park", parks],
    ]);
    const spec = { review: "fresh" as ReviewState, hasText: true };
    const writer = "The spec writer is waiting for your reply: where the guidance lives";
    expect(confirms({ lane: "spec", spec, turnStatus: waiting })).toEqual([
      ["review", writer], ["review-signoff", writer], ["signoff", writer], ["park", parks],
    ]);
  });

  it("never asks on Retry or Stop, for a ready session, or with no status", () => {
    const failed = error(["retry"]);
    expect(confirms({ lane: "refine", turnStatus: waiting, lastChat: failed, turnRunning: true }))
      .toEqual([["good", expect.any(String)], ["skip-mockup", expect.any(String)], ["retry", null], ["stop", null], ["park", parks]]);
    expect(confirms({ lane: "refine", turnStatus: ready })).toEqual([["good", null], ["skip-mockup", null], ["park", parks]]);
    expect(confirms({ lane: "refine" })).toEqual([["good", null], ["skip-mockup", null], ["park", parks]]);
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

// docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, The page
describe("Park", () => {
  const parkLanes = ["refine", "mockup", "spec", "plan", "build", "check", "tryit"] as const;

  it("is offered, enabled and last from Refine through Try it, and never in Ideas, Ship or Done", () => {
    for (const lane of parkLanes) {
      const list = actions({ lane, mockup: named, shipPlan: plan, turnRunning: true, pending: true });
      expect(list.at(-1)).toMatchObject({ id: "park", label: "Park", enabled: true, reason: null, primary: false });
    }
    for (const lane of ["ideas", "ship", "done"] as const) {
      expect(one("park", { lane, shipPlan: plan, turnRunning: true })).toBeUndefined();
    }
  });

  it("asks first, naming the branch, or its branch when there's none", () => {
    expect(one("park", { lane: "build", branch: "hive/printer-font" })?.confirm).toBe(
      "Park this card? It goes back to Ideas, and its work is kept on hive/printer-font. Start begins again from the latest main.",
    );
    expect(one("park", { lane: "build", branch: null })?.confirm).toBe(
      "Park this card? It goes back to Ideas, and its work is kept on its branch. Start begins again from the latest main.",
    );
    expect(one("park", { lane: "build" })?.confirm).toContain("kept on its branch.");
  });

  it("asks with its own line whatever the talk lane's session says", () => {
    const waiting = { status: "waiting" as const, waitingFor: "per printer" };
    expect(one("park", { lane: "refine", branch: "hive/x", turnStatus: waiting })?.confirm).toBe(
      "Park this card? It goes back to Ideas, and its work is kept on hive/x. Start begins again from the latest main.",
    );
  });

  it("stays on offer while the card waits for Claude's API", () => {
    expect(actions({ lane: "build", waiting: true }).map((a) => a.id)).toEqual(["stop", "park"]);
    expect(actions({ lane: "tryit", waiting: true }).map((a) => a.id)).toEqual(["park"]);
  });
});
