import { describe, expect, it } from "vitest";
import { IDEA_DRAFTING, PHASES_DRAFTING, ideaDraftBlock, type IdeaDraftInput } from "./index";

const on: IdeaDraftInput = { hasReply: true, turnRunning: false, asking: false, draftOpen: false, startFailed: false };

describe("ideaDraftBlock", () => {
  it("is on once the chat has a reply, nothing runs, nothing asks and no draft is open", () => {
    expect(ideaDraftBlock(on)).toBeNull();
  });

  it("gives each reason on its own", () => {
    expect(ideaDraftBlock({ ...on, asking: true })).toBe("Answer the question first");
    expect(ideaDraftBlock({ ...on, turnRunning: true })).toBe("Wait for Claude to finish");
    expect(ideaDraftBlock({ ...on, draftOpen: true })).toBe("Add or cancel the idea first");
    expect(ideaDraftBlock({ ...on, hasReply: false })).toBe("Say something first");
    expect(ideaDraftBlock({ ...on, startFailed: true })).toBe("Start or close the idea first");
  });

  it("names the phases for an open phases form, and keeps the other reasons first", () => {
    const open: IdeaDraftInput = { ...on, draftOpen: true, draftKind: "phases" };
    expect(ideaDraftBlock(open)).toBe("Add or cancel the phases first");
    expect(ideaDraftBlock({ ...open, draftKind: "idea" })).toBe("Add or cancel the idea first");
    expect(ideaDraftBlock({ ...open, turnRunning: true })).toBe("Wait for Claude to finish");
    expect(PHASES_DRAFTING).toBe("Claude is drafting the phases");
  });

  it("names Start and Close for a form whose start failed, in place of Add and Cancel", () => {
    expect(ideaDraftBlock({ ...on, draftOpen: true, startFailed: true })).toBe("Start or close the idea first");
    expect(ideaDraftBlock({ ...on, draftOpen: true, startFailed: true, hasReply: false })).toBe(
      "Start or close the idea first",
    );
  });

  it("still puts a question and a running turn before a failed start", () => {
    const failed: IdeaDraftInput = { ...on, draftOpen: true, startFailed: true };
    expect(ideaDraftBlock({ ...failed, asking: true, turnRunning: true })).toBe("Answer the question first");
    expect(ideaDraftBlock({ ...failed, turnRunning: true })).toBe("Wait for Claude to finish");
  });

  it("checks the reasons in order: question, turn, draft, reply", () => {
    const all: IdeaDraftInput = { hasReply: false, turnRunning: true, asking: true, draftOpen: true, startFailed: false };
    expect(ideaDraftBlock(all)).toBe("Answer the question first");
    expect(ideaDraftBlock({ ...all, asking: false })).toBe("Wait for Claude to finish");
    expect(ideaDraftBlock({ ...all, asking: false, turnRunning: false })).toBe("Add or cancel the idea first");
    expect(ideaDraftBlock({ ...all, asking: false, turnRunning: false, draftOpen: false })).toBe("Say something first");
  });

  it("names the draft turn in the reply box's words", () => {
    expect(IDEA_DRAFTING).toBe("Claude is drafting the idea");
  });
});
