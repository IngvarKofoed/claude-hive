import { describe, expect, it } from "vitest";
import { behindWords, lastUpdateWords, updateQuestion } from "./updateWords";

describe("updateQuestion", () => {
  it("counts the running turns and leaves the landing sentence out with none landing", () => {
    expect(updateQuestion("studio", { turns: 2, landings: 0 })).toBe(
      "Update studio? 2 turns are running there, and updating cuts them off. Most hands-off turns carry on by themselves once it's back. A few stop with Retry, and a chat reply ends with a line saying it was cut off.",
    );
  });
  it("says 1 turn is, and adds the landing sentence when one lands", () => {
    const words = updateQuestion("studio", { turns: 1, landings: 1 });
    expect(words).toContain("1 turn is running there");
    expect(words.endsWith(" A card landing on main is undone, for you to Retry.")).toBe(true);
  });
  it("says nothing is running", () => {
    expect(updateQuestion("studio", { turns: 0, landings: 0 })).toBe(
      "Update studio? Nothing is running there. It's back in a minute or so.",
    );
  });
  it("keeps the landing sentence with no turn", () => {
    expect(updateQuestion("studio", { turns: 0, landings: 1 })).toContain("A card landing on main is undone, for you to Retry.");
  });
});

describe("behindWords and lastUpdateWords", () => {
  it("words how far behind", () => {
    expect(behindWords(2)).toBe("2 commits behind origin's main");
    expect(behindWords(1)).toBe("1 commit behind origin's main");
    expect(behindWords(0)).toBe("Up to date");
    expect(behindWords(null)).toBe("Can't tell how far behind");
  });
  it("words the last update", () => {
    const at = new Date(2026, 11, 20, 14, 2).toISOString();
    expect(lastUpdateWords(null)).toBeNull();
    expect(lastUpdateWords({ at, outcome: "updated", from: "v0.1.0-8-gab12cd3" })).toBe("Updated at 14:02, from v0.1.0-8-gab12cd3.");
    expect(lastUpdateWords({ at, outcome: "refused", from: "v1", reason: "dirty" })).toBe("Update at 14:02 refused: dirty");
  });
});
