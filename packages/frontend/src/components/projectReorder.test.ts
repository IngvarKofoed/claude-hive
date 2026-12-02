import { describe, expect, it } from "vitest";
import { dropIndex, followLive, moveTo, REORDER_HELP, spoken } from "./projectReorder";

describe("moveTo", () => {
  it("moves a project to the top, to the bottom and in between", () => {
    expect(moveTo(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveTo(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveTo(["a", "b", "c", "d"], "a", 2)).toEqual(["b", "c", "a", "d"]);
  });

  it("gives back the same list for a move in place, out of range or of an unknown id", () => {
    const ids = ["a", "b", "c"];
    expect(moveTo(ids, "b", 1)).toBe(ids);
    expect(moveTo(ids, "c", 9)).toBe(ids);
    expect(moveTo(ids, "x", 0)).toBe(ids);
    expect(moveTo(ids, "a", -3)).toBe(ids);
  });
});

describe("dropIndex", () => {
  const others = [
    { id: "a", mid: 10 },
    { id: "b", mid: 50 },
  ];

  it("goes before the first heading whose middle is below the lifted copy's", () => {
    expect(dropIndex(0, others)).toBe(0);
    expect(dropIndex(9, others)).toBe(0);
    expect(dropIndex(11, others)).toBe(1);
    expect(dropIndex(49, others)).toBe(1);
    expect(dropIndex(51, others)).toBe(2);
  });

  it("stays above a heading until the copy's middle passes the heading's", () => {
    expect(dropIndex(10, others)).toBe(1);
    expect(dropIndex(50, others)).toBe(2);
  });

  it("is 0 with no other heading", () => {
    expect(dropIndex(100, [])).toBe(0);
  });
});

describe("followLive", () => {
  it("keeps the preview's order and puts a project added or shown again at the end", () => {
    expect(followLive(["c", "a", "b"], ["a", "b", "c", "d"], "c")).toEqual({
      order: ["c", "a", "b", "d"],
      movedGone: false,
    });
  });

  it("takes out a project removed or hidden", () => {
    expect(followLive(["c", "a", "b"], ["a", "c"], "c")).toEqual({ order: ["c", "a"], movedGone: false });
  });

  it("says when the moved project itself left", () => {
    expect(followLive(["c", "a", "b"], ["a", "b"], "c")).toEqual({ order: ["a", "b"], movedGone: true });
  });

  it("gives back the same preview when nothing changed but the order", () => {
    const preview = ["c", "a", "b"];
    expect(followLive(preview, ["a", "b", "c"], "c").order).toBe(preview);
  });
});

describe("the spoken words", () => {
  it("are the spec's, word for word", () => {
    expect(REORDER_HELP).toBe(
      "Press Space to pick the project up, the up and down arrows to move it, Space to drop it, and Escape to put it back.",
    );
    expect(spoken.pickedUp("flux", 2, 4)).toBe("Picked up flux, position 2 of 4.");
    expect(spoken.moved("flux", 3, 4)).toBe("flux, position 3 of 4.");
    expect(spoken.dropped("flux", 3, 4)).toBe("Dropped flux at position 3 of 4.");
    expect(spoken.back("flux", 2, 4)).toBe("flux is back at position 2 of 4.");
  });
});
