import { describe, expect, it } from "vitest";
import { PROJECT_COLORS, type ProjectColor } from "@hive/shared";
import { isProjectColor, nextProjectColor } from "./projectColor";

const ALL = PROJECT_COLORS.map((c) => c.id);

describe("nextProjectColor", () => {
  it("gives blue when no project has a color", () => {
    expect(nextProjectColor([])).toBe("blue");
  });

  it("gives the first free color in palette order", () => {
    expect(nextProjectColor(["blue"])).toBe("orange");
    expect(nextProjectColor(["orange", "blue"])).toBe("green");
    expect(nextProjectColor(["blue", "green", "orange", "pink"])).toBe("purple");
  });

  it("gives blue when all 8 are used once", () => {
    expect(nextProjectColor(ALL)).toBe("blue");
  });

  it("gives the least-used color once all are taken", () => {
    expect(nextProjectColor([...ALL, "blue"])).toBe("orange");
    expect(nextProjectColor([...ALL, ...ALL, "blue", "orange", "green", "purple", "pink", "amber", "slate"])).toBe("teal");
  });

  it("gives the earliest in palette order on a tie", () => {
    const taken: ProjectColor[] = [...ALL, "blue", "green", "slate"];
    expect(nextProjectColor(taken)).toBe("orange");
    expect(nextProjectColor([...ALL, "blue", "orange"])).toBe("green");
  });
});

describe("isProjectColor", () => {
  it("accepts only palette keys", () => {
    for (const id of ALL) expect(isProjectColor(id)).toBe(true);
    for (const value of ["Blue", "red", "#2563eb", "", null, undefined, 3]) expect(isProjectColor(value)).toBe(false);
  });
});
