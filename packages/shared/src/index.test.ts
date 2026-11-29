import { describe, expect, it } from "vitest";
import { LANES, PROJECT_COLORS, lanesBefore, ordinal } from "./index";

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
