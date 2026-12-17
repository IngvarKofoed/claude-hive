import { describe, expect, it } from "vitest";
import { readReviewNote, reviewNote } from "./reviewNote";

// The lines as the hive has stored them in Spec since the review gate, written out by hand: never built through
// reviewNote, so a reworded builder still has to read the rows already in every hive's database.
describe("readReviewNote", () => {
  it("reads the stored nothing-to-change lines as 0 and 0", () => {
    expect(readReviewNote("The review found nothing to change.")).toEqual({ fixes: 0, decisions: 0 });
    expect(readReviewNote("The review found nothing to change. You can sign off.")).toEqual({ fixes: 0, decisions: 0 });
  });

  it("reads the stored findings lines as their numbers", () => {
    expect(readReviewNote("The review found 1 fix and 2 decisions. The spec writer is applying them."))
      .toEqual({ fixes: 1, decisions: 2 });
    expect(readReviewNote("The review found 2 fixes and 1 decision. The spec writer is applying them."))
      .toEqual({ fixes: 2, decisions: 1 });
    expect(readReviewNote("The review found 0 fixes and 3 decisions. The spec writer is applying them."))
      .toEqual({ fixes: 0, decisions: 3 });
    expect(readReviewNote("The review found 12 fixes and 0 decisions. The spec writer is applying them."))
      .toEqual({ fixes: 12, decisions: 0 });
  });

  it("reads every other Spec note as null", () => {
    for (const text of [
      "The review is applied.",
      "The review is applied. You can sign off.",
      "The review was stopped. Press Review again.",
      "The spec changed during the review, so its findings may not fit. Press Review again.",
      "The review didn't return a report.",
      "the review found nothing to change.",
      "The review found nothing to change. You can sign off. And more.",
    ]) {
      expect(readReviewNote(text)).toBeNull();
    }
  });
});

describe("reviewNote", () => {
  it("builds exactly the lines the hive has always stored", () => {
    expect(reviewNote({ fixes: 0, decisions: 0, signoff: true })).toBe("The review found nothing to change.");
    expect(reviewNote({ fixes: 0, decisions: 0, signoff: false })).toBe("The review found nothing to change. You can sign off.");
    expect(reviewNote({ fixes: 1, decisions: 1, signoff: false }))
      .toBe("The review found 1 fix and 1 decision. The spec writer is applying them.");
    expect(reviewNote({ fixes: 2, decisions: 3, signoff: true }))
      .toBe("The review found 2 fixes and 3 decisions. The spec writer is applying them.");
  });

  it("builds lines its reader reads back", () => {
    for (const [fixes, decisions] of [[0, 0], [1, 0], [0, 1], [3, 4]] as const) {
      for (const signoff of [true, false]) {
        expect(readReviewNote(reviewNote({ fixes, decisions, signoff }))).toEqual({ fixes, decisions });
      }
    }
  });
});
