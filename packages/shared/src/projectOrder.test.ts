import { describe, expect, it } from "vitest";
import { fillSlots } from "./projectOrder";

describe("fillSlots", () => {
  it("takes the shown order when every project is shown", () => {
    expect(fillSlots(["a", "b", "c"], ["c", "a", "b"])).toEqual(["c", "a", "b"]);
  });

  it("keeps a hidden project at its index", () => {
    expect(fillSlots(["a", "b", "c"], ["c", "a"])).toEqual(["c", "b", "a"]);
    expect(fillSlots(["a", "b", "c", "d"], ["d", "b"])).toEqual(["a", "d", "c", "b"]);
  });

  it("skips ids it doesn't know, and repeats", () => {
    expect(fillSlots(["a", "b", "c"], ["x", "c", "a", "c", "y", "b"])).toEqual(["c", "a", "b"]);
  });

  it("leaves projects that weren't named where they are", () => {
    expect(fillSlots(["a", "b", "c"], ["b"])).toEqual(["a", "b", "c"]);
    expect(fillSlots(["a", "b", "c"], [])).toEqual(["a", "b", "c"]);
    expect(fillSlots([], ["a"])).toEqual([]);
  });

  it("returns the stored order when nothing moved", () => {
    expect(fillSlots(["a", "b", "c"], ["a", "b", "c"])).toEqual(["a", "b", "c"]);
    expect(fillSlots(["a", "b", "c"], ["a", "c"])).toEqual(["a", "b", "c"]);
  });

  it("doesn't change the order it's given", () => {
    const order = ["a", "b", "c"];
    fillSlots(order, ["c", "b", "a"]);
    expect(order).toEqual(["a", "b", "c"]);
  });
});
