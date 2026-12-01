import { describe, expect, it } from "vitest";
import type { Question } from "@hive/shared";
import { buildAnswers, isComplete, pickOption, togglePick, typeOwnWords, type QuestionInput } from "./answers";

const single: Question = {
  question: "One point per day?",
  header: "Detail",
  multiSelect: false,
  options: [
    { label: "Daily", description: "" },
    { label: "Every change", description: "" },
  ],
};
const multi: Question = { ...single, question: "Which seeds?", header: "Scope", multiSelect: true };

describe("buildAnswers", () => {
  it("uses the picked label for a single select", () => {
    expect(buildAnswers([single], { picks: { [single.question]: ["Daily"] }, free: {} })).toEqual({
      [single.question]: "Daily",
    });
  });

  it("joins picked labels with a comma for a multi select", () => {
    expect(buildAnswers([multi], { picks: { [multi.question]: ["A", "B"] }, free: {} })).toEqual({
      [multi.question]: "A, B",
    });
  });

  it("lets free text win over a pick, and ignores blank free text", () => {
    const input = {
      picks: { [single.question]: ["Daily"], [multi.question]: ["A"] },
      free: { [single.question]: "  Hourly  ", [multi.question]: "   " },
    };
    expect(buildAnswers([single, multi], input)).toEqual({ [single.question]: "Hourly", [multi.question]: "A" });
  });

  it("leaves unanswered questions out", () => {
    const answers = buildAnswers([single, multi], { picks: {}, free: { [multi.question]: "all" } });
    expect(answers).toEqual({ [multi.question]: "all" });
    expect(isComplete([single, multi], answers)).toBe(false);
  });
});

describe("togglePick", () => {
  it("replaces for single select and clears on a second click", () => {
    expect(togglePick(["Daily"], "Every change", false)).toEqual(["Every change"]);
    expect(togglePick(["Daily"], "Daily", false)).toEqual([]);
  });

  it("adds and removes for multi select", () => {
    expect(togglePick(["A"], "B", true)).toEqual(["A", "B"]);
    expect(togglePick(["A", "B"], "A", true)).toEqual(["B"]);
  });
});

describe("pickOption", () => {
  it("picks and empties that question's words", () => {
    const next = pickOption({ picks: {}, free: { [single.question]: "hmm" } }, single, "Daily");
    expect(next).toEqual({ picks: { [single.question]: ["Daily"] }, free: { [single.question]: "" } });
  });

  it("un-picks on a second click of a single select and leaves the words empty", () => {
    const once = pickOption({ picks: {}, free: {} }, single, "Daily");
    const twice = pickOption(once, single, "Daily");
    expect(twice.picks[single.question]).toEqual([]);
    expect(twice.free[single.question]).toBe("");
  });

  it("adds to the picks of a multi select", () => {
    const a = pickOption({ picks: {}, free: {} }, multi, "A");
    const b = pickOption(a, multi, "B");
    expect(b.picks[multi.question]).toEqual(["A", "B"]);
  });

  it("leaves another question's picks and words as they were", () => {
    const input = { picks: { [multi.question]: ["A"] }, free: { [multi.question]: "x" } };
    const next = pickOption(input, single, "Daily");
    expect(next.picks[multi.question]).toEqual(["A"]);
    expect(next.free[multi.question]).toBe("x");
  });

  it("does not mutate its input", () => {
    const input: QuestionInput = { picks: { [single.question]: ["Daily"] }, free: { [single.question]: "w" } };
    const before = structuredClone(input);
    pickOption(input, single, "Every change");
    expect(input).toEqual(before);
  });
});

describe("typeOwnWords", () => {
  it("un-picks a single select and keeps the text as typed, spaces included", () => {
    const next = typeOwnWords({ picks: { [single.question]: ["Daily"] }, free: {} }, single, "  Hourly ");
    expect(next.picks[single.question]).toEqual([]);
    expect(next.free[single.question]).toBe("  Hourly ");
  });

  it("clears every pick of a multi select", () => {
    const next = typeOwnWords({ picks: { [multi.question]: ["A", "B"] }, free: {} }, multi, "all");
    expect(next.picks[multi.question]).toEqual([]);
  });

  it("leaves picks alone for spaces only, but stores the spaces", () => {
    const input = { picks: { [multi.question]: ["A", "B"] }, free: {} };
    const next = typeOwnWords(input, multi, "   ");
    expect(next.picks).toBe(input.picks);
    expect(next.free[multi.question]).toBe("   ");
  });

  it("brings no pick back when the field is emptied again", () => {
    const typed = typeOwnWords({ picks: { [single.question]: ["Daily"] }, free: {} }, single, "x");
    const emptied = typeOwnWords(typed, single, "");
    expect(emptied.picks[single.question]).toEqual([]);
    const answers = buildAnswers([single], emptied);
    expect(answers).toEqual({});
    expect(isComplete([single], answers)).toBe(false);
  });

  it("leaves another question's picks and words as they were", () => {
    const input = { picks: { [single.question]: ["Daily"] }, free: { [single.question]: "w" } };
    const next = typeOwnWords(input, multi, "all");
    expect(next.picks[single.question]).toEqual(["Daily"]);
    expect(next.free[single.question]).toBe("w");
  });

  it("does not mutate its input", () => {
    const input: QuestionInput = { picks: { [single.question]: ["Daily"] }, free: { [single.question]: "w" } };
    const before = structuredClone(input);
    typeOwnWords(input, single, "new");
    typeOwnWords(input, single, "  ");
    expect(input).toEqual(before);
  });
});
