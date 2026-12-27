import { renderHook, act, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, ChatItem, ShipPlan, SpecIssue } from "@hive/shared";
import { api } from "../api/client";
import {
  laneActionCalls, LaneActionDoneProvider, actionOf, greyedReason, landActions, laneActionsFor, stillAsking,
  useLaneActionPress, type LaneActionCall,
} from "./laneActions";

const detail: CardDetail = {
  id: "c1",
  projectId: "p1",
  projectName: "magic-grow",
  projectColor: "blue",
  projectIcon: null,
  title: "Seed price history",
  ideaTitle: "idea",
  ideaText: "idea",
  lane: "refine",
  state: "needs-you",
  moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, parks: [], waitsFor: null,
  branch: "hive/x",
  worktreePath: "/r/.claude/worktrees/x",
  brief: null,
  mockup: null,
  signedOff: false,
  spec: null,
  specPath: null,
  plan: null,
  build: null,
  check: null,
  checkRun: null,
  smallBugsSent: [],
  setup: null,
  seed: null,
  port: null,
  feedback: null,
  shipAfterCheck: false,
  checklist: null,
  apps: [],
  appStopped: false,
  issues: [],
  decisions: [],
  chat: [],
  pastChats: {},
  history: { plans: [], builds: [], checks: [], tryit: [] },
  pending: null,
  turnRunning: false,
  landed: null,
  landing: false,
  sendBack: null,
  amendment: null,
  fromChat: null,
  sessionCount: 0,
  waitedBy: [],
};

const plan: ShipPlan = {
  base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
};

const error = (actions: Extract<ChatItem, { kind: "error" }>["actions"]): ChatItem => ({
  kind: "error", id: "e", at: "2026-11-28T10:00:00Z", message: "It failed.", actions,
});

const issue = (status: SpecIssue["status"]): SpecIssue => ({
  id: status, foundIn: "build", where: "Design", problem: "p", guess: "g", status, judgment: null, answer: null,
});

afterEach(() => vi.restoreAllMocks());

describe("laneActionsFor", () => {
  it("reads the last chat line only", () => {
    const older = { ...detail, lane: "check" as const, chat: [error(["retry", "move-on"]), { ...error([]), id: "e2" }] };
    expect(laneActionsFor(older).map((a) => a.id)).toEqual([]);
    const last = { ...detail, lane: "check" as const, chat: [error(["retry", "move-on"])] };
    expect(laneActionsFor(last).map((a) => a.id)).toEqual(["retry", "move-on"]);
  });

  it("reads the running turn and the open question", () => {
    expect(actionOf(laneActionsFor(detail), "good")?.enabled).toBe(true);
    expect(actionOf(laneActionsFor({ ...detail, turnRunning: true }), "good")?.enabled).toBe(false);
    expect(actionOf(laneActionsFor({ ...detail, turnRunning: true }), "stop")).toBeDefined();
    const pending = { id: "q", kind: "permission", toolName: "Bash", input: {} } as unknown as CardDetail["pending"];
    expect(actionOf(laneActionsFor({ ...detail, pending }), "good")?.reason).toBe("Wait for the product owner to finish");
  });

  it("reads the spec's review and whether it has text", () => {
    const spec = (review: "none" | "fresh", text: string | null) => ({
      ...detail, lane: "spec" as const, spec: { path: "docs/specs/x.md", text, review, signoffAfterReview: false, signoffAfterAnswers: false },
    });
    expect(actionOf(laneActionsFor(spec("none", null)), "review")?.reason).toBe("Wait for the spec writer to write the spec");
    expect(actionOf(laneActionsFor(spec("none", "# Spec")), "review")?.enabled).toBe(true);
    expect(actionOf(laneActionsFor(spec("none", "# Spec")), "signoff")?.reason).toBe("Run the review first");
    expect(actionOf(laneActionsFor(spec("fresh", "# Spec")), "signoff")?.enabled).toBe(true);
  });

  it("reads Try it's feedback box", () => {
    const tryit = { ...detail, lane: "tryit" as const };
    expect(actionOf(laneActionsFor(tryit), "send-back")?.enabled).toBe(false);
    expect(actionOf(laneActionsFor(tryit, { hasFeedback: true }), "send-back")?.enabled).toBe(true);
    // The spec keeper's questions are asked in Check, so issues don't grey Accept in Try it.
    expect(actionOf(laneActionsFor({ ...tryit, issues: [issue("waiting")] }), "accept")?.enabled).toBe(true);
  });

  it("makes Accept & land on main Try it's main button while the box is empty, and Send back while it has words", () => {
    const tryit = { ...detail, lane: "tryit" as const };
    const empty = laneActionsFor(tryit);
    expect(actionOf(empty, "accept-land")).toMatchObject({ label: "Accept & land on main", primary: true, enabled: true });
    expect(actionOf(empty, "send-back")?.primary).toBe(false);
    expect(actionOf(empty, "accept")?.primary).toBe(false);
    const typed = laneActionsFor(tryit, { hasFeedback: true });
    expect(actionOf(typed, "send-back")?.primary).toBe(true);
    expect(actionOf(typed, "accept-land")).toMatchObject({
      primary: false, enabled: false, reason: "Send your feedback, or clear it first.",
    });
    expect(actionOf(typed, "accept")?.primary).toBe(false);
  });

  it("reads the seeder's run: Stop is offered, Send back and Accept greyed", () => {
    const seed = { state: "running" as const, reason: null, summary: null, made: [], where: null, rules: [], startedAt: null, endedAt: null, laterVisit: false, lane: "tryit" as const, changed: [] };
    const tryit = { ...detail, lane: "tryit" as const, turnRunning: true };
    expect(actionOf(laneActionsFor(tryit), "stop")).toBeUndefined();
    const seeding = laneActionsFor({ ...tryit, seed }, { hasFeedback: true });
    expect(actionOf(seeding, "stop")?.enabled).toBe(true);
    expect(actionOf(seeding, "accept")?.reason).toContain("The seeder is preparing the test data.");
    expect(actionOf(laneActionsFor({ ...tryit, seed: { ...seed, state: "ready" } }), "stop")).toBeUndefined();
  });

  it("reads landing from the card, or from a working Ship card, and the plan from extras", () => {
    const ship = { ...detail, lane: "ship" as const };
    expect(actionOf(laneActionsFor(ship), "land")?.reason).toBe("Reading what landing will do…");
    expect(actionOf(laneActionsFor(ship, { shipPlan: plan }), "land")?.enabled).toBe(true);
    expect(actionOf(laneActionsFor({ ...ship, landing: true }, { shipPlan: plan }), "land")?.reason).toBe("Landing…");
    expect(actionOf(laneActionsFor({ ...ship, state: "working" }, { shipPlan: plan }), "land")?.reason).toBe("Landing…");
    expect(actionOf(laneActionsFor({ ...ship, state: "working", queuePlace: null, waiting: null }), "land")?.reason).toBe("Landing…");
    expect(actionOf(laneActionsFor({ ...ship, state: "working" }), "back-to-tryit")?.reason).toBe("The card is landing.");
    // Only a Ship card reads a working state as landing.
    expect(actionOf(laneActionsFor({ ...detail, lane: "tryit", state: "working" }), "accept")?.enabled).toBe(true);
  });
});

describe("a queued Ship card", () => {
  const queued = { ...detail, lane: "ship" as const, state: "working" as const, queuePlace: 2 };

  it("greys Land on main, keeps Back to Try it, and offers Leave the queue", () => {
    const actions = laneActionsFor(queued, { shipPlan: plan });
    expect(actionOf(actions, "land")).toMatchObject({ enabled: false, reason: "Queued to land on main." });
    expect(actionOf(actions, "back-to-tryit")?.enabled).toBe(true);
    expect(actionOf(actions, "leave-queue")).toMatchObject({ label: "Leave the queue", enabled: true });
  });

  it("offers Leave the queue only while queued", () => {
    const ship = { ...detail, lane: "ship" as const };
    expect(actionOf(laneActionsFor(ship, { shipPlan: plan }), "leave-queue")).toBeUndefined();
  });
});

describe("landActions", () => {
  it("gives Land on main alone for a clean plan", () => {
    expect(landActions(plan)).toEqual([
      { id: "land", label: "Land on main", primary: true, enabled: true, reason: null },
    ]);
  });

  it("greys Land on main with uncommitted work and offers Discard them and land", () => {
    expect(landActions({ ...plan, uncommitted: ["?? notes.txt"] })).toEqual([
      { id: "land", label: "Land on main", primary: true, enabled: false, reason: "Uncommitted work in the card's worktree won't land." },
      { id: "commit-and-land", label: "Commit them and land", primary: false, enabled: true, reason: null },
      { id: "discard-and-land", label: "Discard them and land", primary: false, enabled: true, reason: null },
    ]);
  });

  it("doesn't grey Land on main when it would queue", () => {
    expect(landActions({ ...plan, wouldQueue: 2 })[0]).toMatchObject({ id: "land", enabled: true, reason: null });
  });
});

describe("laneActionCalls", () => {
  const LANE_ACTION_CALLS = laneActionCalls(api);
  it.each<[LaneActionCall, Parameters<typeof api.good>[1]]>([
    ["good", { skipMockup: false }],
    ["skip-mockup", { skipMockup: true }],
    ["keep", { keep: true }],
    ["dont-keep", { keep: false }],
  ])("calls %s through api.good with its body", async (id, body) => {
    const spy = vi.spyOn(api, "good").mockResolvedValue(undefined as never);
    await LANE_ACTION_CALLS[id]("c1");
    expect(spy).toHaveBeenCalledWith("c1", body);
  });

  // Only the calls listed: every key of the client together is too big a union for vi.spyOn's types.
  type CalledThrough = "review" | "signoff" | "retry" | "backToSpec" | "backToBuild" | "moveOn" | "accept" | "backToTryIt" | "leaveQueue" | "stop";
  it.each<[LaneActionCall, CalledThrough]>([
    ["review", "review"],
    ["signoff", "signoff"],
    ["retry", "retry"],
    ["back-to-spec", "backToSpec"],
    ["back-to-build", "backToBuild"],
    ["move-on", "moveOn"],
    ["accept", "accept"],
    ["back-to-tryit", "backToTryIt"],
    ["leave-queue", "leaveQueue"],
    ["stop", "stop"],
  ])("calls %s through api.%s", async (id, name) => {
    const spy = vi.spyOn(api, name).mockResolvedValue(undefined as never);
    await LANE_ACTION_CALLS[id]("c1");
    expect(spy).toHaveBeenCalledWith("c1");
  });

  it("calls accept with no body, and accept-land with land: true", async () => {
    const spy = vi.spyOn(api, "accept").mockResolvedValue(undefined as never);
    await LANE_ACTION_CALLS.accept("c1");
    expect(spy.mock.calls.at(-1)).toEqual(["c1"]);
    await LANE_ACTION_CALLS["accept-land"]("c1");
    expect(spy).toHaveBeenLastCalledWith("c1", { land: true });
  });

  it("calls review with no body, and review-signoff with a sign-off request", async () => {
    const spy = vi.spyOn(api, "review").mockResolvedValue({ ok: true });
    await LANE_ACTION_CALLS.review("c1");
    expect(spy.mock.calls.at(-1)).toEqual(["c1"]);
    await LANE_ACTION_CALLS["review-signoff"]("c1");
    expect(spy).toHaveBeenLastCalledWith("c1", { signoff: true });
  });

  // docs/specs/2026-12-03-pause-before-build.md: Pause before the planner is a switch on the card, so Sign off sends
  // no body (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
  it("calls signoff with no body, and resume through api.resume", async () => {
    const signoff = vi.spyOn(api, "signoff").mockResolvedValue(undefined as never);
    await LANE_ACTION_CALLS.signoff("c1");
    expect(signoff.mock.calls.at(-1)).toEqual(["c1"]);
    expect(Object.keys(LANE_ACTION_CALLS)).not.toContain("signoff-pause");
    const resume = vi.spyOn(api, "resume").mockResolvedValue(undefined as never);
    await LANE_ACTION_CALLS.resume("c1");
    expect(resume).toHaveBeenCalledWith("c1");
  });

  it("lands, and lands with a discard", async () => {
    const spy = vi.spyOn(api, "land").mockResolvedValue({ ok: true });
    await LANE_ACTION_CALLS.land("c1");
    expect(spy).toHaveBeenLastCalledWith("c1");
    await LANE_ACTION_CALLS["discard-and-land"]("c1");
    expect(spy).toHaveBeenLastCalledWith("c1", { discard: true });
    await LANE_ACTION_CALLS["commit-and-land"]("c1");
    expect(spy).toHaveBeenLastCalledWith("c1", { commit: true });
    await LANE_ACTION_CALLS["prepare-and-land"]("c1");
    expect(spy).toHaveBeenLastCalledWith("c1", { prepare: true });
    await LANE_ACTION_CALLS["prepare-and-land"]("c1", true);
    expect(spy).toHaveBeenLastCalledWith("c1", { discard: true, prepare: true });
  });
});

describe("laneActionsFor and the idea's fields", () => {
  it("passes ideaFilled from extras: false greys Start with its reason", () => {
    const ideas = { ...detail, lane: "ideas" as const };
    expect(actionOf(laneActionsFor(ideas, { ideaFilled: false }), "start")).toMatchObject({
      enabled: false, reason: "The idea needs a title and a text.", primary: true,
    });
    expect(actionOf(laneActionsFor(ideas, { ideaFilled: true }), "start")?.enabled).toBe(true);
  });

  it("reads a missing extra as filled", () => {
    const ideas = { ...detail, lane: "ideas" as const };
    expect(actionOf(laneActionsFor(ideas), "start")).toMatchObject({ enabled: true, reason: null });
  });
});

describe("greyedReason", () => {
  it("is empty while the primary action is enabled", () => {
    expect(greyedReason(laneActionsFor(detail))).toBeNull();
    expect(greyedReason([])).toBeNull();
  });

  it("is the primary's reason while it's greyed", () => {
    expect(greyedReason(laneActionsFor({ ...detail, turnRunning: true }))).toBe("Wait for the product owner to finish");
  });

  it("is the first other greyed reason when the primary is greyed only for an empty box", () => {
    const tryit = { ...detail, lane: "tryit" as const, sendBack: { text: "Not per printer" } };
    const actions = laneActionsFor(tryit, { hasFeedback: false });
    expect(actionOf(actions, "send-back")).toMatchObject({ enabled: false, reason: null });
    expect(greyedReason(actions)).toBe("Send your feedback, or edit it away first.");
  });

  it("is the first greyed reason when no primary is on offer", () => {
    const spec = {
      ...detail,
      lane: "spec" as const,
      turnRunning: true,
      chat: [error(["retry"])],
    };
    const actions = laneActionsFor(spec).filter((a) => a.id === "stop" || a.id === "retry");
    expect(actions.map((a) => a.id)).toEqual(["retry", "stop"]);
    expect(greyedReason(actions)).toBe("Wait for the running turn to finish");
  });
});

describe("a waiting card", () => {
  const waiting = { kind: "limit", name: "5-hour limit", resetsAt: null } as const;

  it("offers only Stop in Spec, Plan, Build, Check and Ship, and nothing in Try it", () => {
    for (const lane of ["spec", "plan", "build", "check"] as const) {
      const card = { ...detail, lane, state: "working" as const, waiting };
      expect(laneActionsFor(card).map((a) => a.id)).toEqual(["stop"]);
    }
    const ship = { ...detail, lane: "ship" as const, state: "working" as const, waiting };
    expect(laneActionsFor(ship).map((a) => a.id)).toEqual(["stop"]);
    const tryit = laneActionsFor({ ...detail, lane: "tryit", state: "working", waiting });
    expect(tryit.map((a) => a.id)).toEqual([]);
  });

  it("offers its usual actions again once the wait is gone", () => {
    const actions = laneActionsFor({ ...detail, lane: "plan", state: "working", turnRunning: false });
    expect(actions.map((a) => a.id)).not.toEqual(["stop"]);
  });
});

describe("useLaneActionPress", () => {
  const wrap = (done: (id: string) => void) =>
    ({ children }: { children: ReactNode }) =>
      createElement(LaneActionDoneProvider, { value: done }, children);

  it("runs a given call (Start, Send back), then onMoved and the lane-action report", async () => {
    const done = vi.fn();
    const onMoved = vi.fn();
    const start = vi.fn().mockResolvedValue(undefined);
    const sendBack = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useLaneActionPress("c1", { calls: { start, "send-back": sendBack }, onMoved }), {
      wrapper: wrap(done),
    });
    await act(() => result.current.press("start"));
    expect(start).toHaveBeenCalledOnce();
    expect(onMoved).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenLastCalledWith("start");
    await act(() => result.current.press("send-back"));
    expect(sendBack).toHaveBeenCalledOnce();
    expect(done).toHaveBeenLastCalledWith("send-back");
  });

  it("runs the shared call from laneActionCalls when none is given, and takes a whole action too", async () => {
    const accept = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    const done = vi.fn();
    const onMoved = vi.fn();
    const { result } = renderHook(() => useLaneActionPress("c1", { onMoved }), { wrapper: wrap(done) });
    await act(() => result.current.press(actionOf(laneActionsFor({ ...detail, lane: "tryit" }), "accept")!));
    expect(accept).toHaveBeenCalledWith("c1");
    expect(onMoved).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith("accept");
    expect(result.current.error).toBeNull();
  });

  it("sets error on a refusal, and reports nothing and doesn't call onMoved", async () => {
    vi.spyOn(api, "accept").mockRejectedValue(new Error("Nope"));
    const done = vi.fn();
    const onMoved = vi.fn();
    const { result } = renderHook(() => useLaneActionPress("c1", { onMoved }), { wrapper: wrap(done) });
    await act(() => result.current.press("accept"));
    expect(result.current.error).toBe("Nope");
    expect(onMoved).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
  });

  it("refuses Start and Send back that have no call of their own", async () => {
    const onMoved = vi.fn();
    const { result } = renderHook(() => useLaneActionPress("c1", { onMoved }));
    await act(() => result.current.press("start"));
    expect(result.current.error).toMatch(/start needs its call/);
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("is busy while the call runs, and clears an earlier error on the next press", async () => {
    let finish: () => void = () => {};
    const slow = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useLaneActionPress("c1", { calls: { retry: slow }, onMoved: () => {} }));
    let pressed: Promise<void> = Promise.resolve();
    act(() => { pressed = result.current.press("retry"); });
    await waitFor(() => expect(result.current.busy).toBe(true));
    await act(async () => { finish(); await pressed; });
    expect(result.current.busy).toBe(false);
  });

  it("sends one request for a double press", async () => {
    let finish: () => void = () => {};
    const retry = vi.spyOn(api, "retry").mockImplementation(() => new Promise<never>((resolve) => { finish = () => resolve(undefined as never); }));
    const { result } = renderHook(() => useLaneActionPress("c1", { onMoved: () => {} }));
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.press("retry");
      void result.current.press("retry");
    });
    expect(retry).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await first; });
    expect(result.current.busy).toBe(false);
  });
});

// docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md, The confirmation
describe("stillAsking", () => {
  const asks = { id: "good" as const, label: "Good · on to Mockup", primary: true, enabled: true, reason: null,
    confirm: "The product owner is waiting for your reply: the font" };

  it("gives the live action while it still asks, so the row shows its current line", () => {
    const now = { ...asks, confirm: "The product owner is waiting for your reply: the size" };
    expect(stillAsking([now], asks)).toBe(now);
    expect(stillAsking([asks], null)).toBeNull();
  });

  it("drops a held row once the session stops waiting, the action greys, or it's gone", () => {
    const { confirm: _dropped, ...ready } = asks;
    expect(stillAsking([ready], asks)).toBeNull();
    expect(stillAsking([{ ...asks, enabled: false, reason: "Wait for the product owner to finish" }], asks)).toBeNull();
    expect(stillAsking([], asks)).toBeNull();
  });
});
