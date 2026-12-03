import { describe, expect, it } from "vitest";
import { LANES } from "./index";
import { canPark, parkQuestion } from "./park";

describe("canPark", () => {
  it("is true from Refine through Try it, and false for Ideas, Ship and Done", () => {
    for (const lane of ["refine", "mockup", "spec", "plan", "build", "check", "tryit"] as const) {
      expect(canPark(lane), lane).toBe(true);
    }
    for (const lane of ["ideas", "ship", "done"] as const) {
      expect(canPark(lane), lane).toBe(false);
    }
  });

  it("answers for every lane", () => {
    expect(LANES.map((l) => l.id).filter(canPark)).toEqual(["refine", "mockup", "spec", "plan", "build", "check", "tryit"]);
  });
});

describe("parkQuestion", () => {
  it("is today's line word for word, naming the branch", () => {
    expect(parkQuestion("hive/x")).toBe(
      "Park this card? It goes back to Ideas, and its work is kept on hive/x. Start begins again from the latest main.",
    );
  });

  it("says its branch when the card has none", () => {
    expect(parkQuestion(null)).toBe(
      "Park this card? It goes back to Ideas, and its work is kept on its branch. Start begins again from the latest main.",
    );
  });
});
