import { describe, expect, it } from "vitest";
import { visitRoundAnchor } from "./visits";

describe("visitRoundAnchor", () => {
  it("names a visit's round on the Tokens page by lane and n", () => {
    expect(visitRoundAnchor({ lane: "build", n: 2 })).toBe("build-2");
  });

  it("names an unrecorded entry's round 'before'", () => {
    expect(visitRoundAnchor({ lane: "spec", n: null })).toBe("spec-before");
  });
});
