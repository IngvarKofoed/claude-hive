import { describe, expect, it } from "vitest";
import { deleteQuestion } from "./deleteText";

const TO_BIN = "goes to the bin for an hour";

describe("deleteQuestion", () => {
  it.each([
    ["an idea", { lane: "ideas" as const }, "tile" as const],
    ["an idea on its page", { lane: "ideas" as const, parks: [] }, "page" as const],
    ["a landed card", { lane: "done" as const }, "tile" as const],
    ["a tile", { lane: "build" as const, state: "needs-you" }, "tile" as const],
    ["a parked tile", { lane: "build" as const, parkCount: 1 }, "tile" as const],
    ["the card page", { lane: "build" as const, branch: "hive/x" }, "page" as const],
  ])("says %s goes to the bin for an hour", (_name, card, place) => {
    expect(deleteQuestion(card, place)).toContain(TO_BIN);
  });

  it("says a working tile's turn stops, after its question", () => {
    const text = deleteQuestion({ lane: "build", state: "working" }, "tile");
    expect(text).toBe(
      "Delete this card? Its turn stops, and it goes to the bin for an hour, where you can restore it. Then it's deleted for good.",
    );
  });

  it("keeps the parked-branch wording", () => {
    expect(deleteQuestion({ lane: "build", parkCount: 1 }, "tile")).toBe(
      "Delete this card and its branches? It goes to the bin for an hour, where you can restore it. Then it's deleted for good, and work that isn't on main is lost.",
    );
  });

  it("adds, on the card page, what is removed after the hour", () => {
    expect(deleteQuestion({ lane: "build", branch: "hive/x" }, "page")).toBe(
      "Delete this card? It goes to the bin for an hour, where you can restore it. After that, its worktree and the branch hive/x are removed and its history is deleted: work that isn't on main is lost.",
    );
  });

  it("says the waiting ideas go to the bin with it", () => {
    const one = [{ id: "i", title: "I", through: null }];
    expect(deleteQuestion({ lane: "build" }, "tile", one)).toMatch(/This idea waits for it, and goes to the bin with it:$/);
    const two = [...one, { id: "j", title: "J", through: null }];
    expect(deleteQuestion({ lane: "build" }, "tile", two)).toMatch(/These 2 ideas wait for it, and go to the bin with it:$/);
  });
});
