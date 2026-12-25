import { describe, expect, it } from "vitest";
import {
  LANES, NOTIFY_KINDS, NOTIFY_KIND_OF, PROJECT_COLORS, canChatAbout, lanesBefore, ordinal, type ForYouKind,
} from "./index";

describe("lanes", () => {
  it("lists the ten lanes in board order", () => {
    expect(LANES.map((l) => l.id)).toEqual([
      "ideas", "refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship", "done",
    ]);
  });

  it("has no implemented flag now that every lane is built", () => {
    for (const lane of LANES) expect(lane).not.toHaveProperty("implemented");
  });

  it("lists the lanes before a lane, in board order", () => {
    expect(lanesBefore("ideas")).toEqual([]);
    expect(lanesBefore("spec")).toEqual(["ideas", "refine", "mockup"]);
    expect(lanesBefore("done")).toEqual(["ideas", "refine", "mockup", "spec", "plan", "build", "check", "tryit", "ship"]);
  });
});

describe("project colors", () => {
  it("lists 8 unique colors in assignment order, starting with blue, each with a name", () => {
    expect(PROJECT_COLORS.map((c) => c.id)).toEqual(["blue", "orange", "green", "purple", "pink", "teal", "amber", "slate"]);
    expect(new Set(PROJECT_COLORS.map((c) => c.id)).size).toBe(8);
    for (const color of PROJECT_COLORS) expect(color.name).toMatch(/^[A-Z][a-z]+$/);
  });
});

describe("ordinal", () => {
  it("names a queue place in English", () => {
    const places = [1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111, 112].map(ordinal);
    expect(places).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th", "112th"]);
  });
});

describe("notify kinds", () => {
  it("lists the seven kinds in the Settings page's order, each with a label and a description", () => {
    expect(NOTIFY_KINDS.map((k) => k.id)).toEqual(["questions", "stuck", "usage-limit", "your-turn", "ready", "chat-questions", "landed"]);
    expect(NOTIFY_KINDS[2]).toEqual({
      id: "usage-limit",
      label: "Usage limit",
      description: "The plan's usage limit stops your cards: once each time it's hit, with when it resets",
    });
    for (const kind of NOTIFY_KINDS) {
      expect(kind.label).not.toBe("");
      expect(kind.description).not.toBe("");
    }
  });

  it("puts every For you kind but paused under one of the switches", () => {
    const forYouKinds: ForYouKind[] = [
      "question", "permission", "stuck", "your-turn", "ready", "sign-off", "review-again", "try-it", "land", "waiting",
      "plan-waits",
    ];
    const ids = NOTIFY_KINDS.map((k) => k.id);
    expect(Object.keys(NOTIFY_KIND_OF).sort()).toEqual([...forYouKinds, "paused"].sort());
    for (const kind of forYouKinds) expect(ids).toContain(NOTIFY_KIND_OF[kind]);
    // A paused card notifies nobody (docs/specs/2026-12-03-pause-before-build.md).
    expect(NOTIFY_KIND_OF.paused).toBeNull();
    expect(NOTIFY_KIND_OF.question).toBe("questions");
    expect(NOTIFY_KIND_OF.waiting).toBe("stuck");
    expect(NOTIFY_KIND_OF.land).toBe("ready");
    // A ready brief isn't your turn to reply (docs/specs/2026-11-30-talk-lanes-say-ready-or-waiting.md).
    expect(NOTIFY_KIND_OF.ready).toBe("ready");
    expect(NOTIFY_KIND_OF["your-turn"]).toBe("your-turn");
  });
});

describe("canChatAbout", () => {
  const questions = [{ question: "Per printer or all?", header: "Scope", options: [], multiSelect: false }];

  it("offers Chat about this on a session's plain question", () => {
    expect(canChatAbout({ id: "q", kind: "question", questions })).toBe(true);
  });

  it("leaves it off the keeper's questions, a question asked during a review, a permission and nothing", () => {
    expect(canChatAbout({ id: "q", kind: "question", questions, issueIds: ["i1"] })).toBe(false);
    expect(canChatAbout({ id: "q", kind: "question", questions, duringReview: true })).toBe(false);
    expect(canChatAbout({ id: "p", kind: "permission", toolName: "Bash", detail: "rm -rf" })).toBe(false);
    expect(canChatAbout(null)).toBe(false);
  });
});
