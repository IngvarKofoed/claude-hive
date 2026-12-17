import { describe, expect, it } from "vitest";
import { feedbackReading } from "./feedbackReading";

const bug = { what: "It crashes", kind: "bug", why: "No printers." };
const spec = { what: "Limit 32", kind: "spec", why: "The spec says 24." };
const row = (reading: unknown) => ({ text: "words", reading });
const notRecorded = { kind: "not-recorded" };

describe("feedbackReading", () => {
  it("reads null as no reading", () => {
    expect(feedbackReading(row(null))).toEqual({ kind: "no-reading" });
  });

  it("reads a valid reading with its reason and points in order, dropping extra keys", () => {
    const out = feedbackReading(row({ reason: "Two points.", status: "done", points: [{ ...spec, x: 1 }, { ...bug, y: 2 }] }));
    expect(out).toEqual({ kind: "read", reason: "Two points.", points: [spec, bug] });
  });

  it("reads a row without the key as not recorded", () => {
    expect(feedbackReading({ text: "words" })).toEqual(notRecorded);
    expect(feedbackReading({ text: "words", amendment: "a1" })).toEqual(notRecorded);
  });

  it("reads data that isn't an object as not recorded", () => {
    for (const data of [null, undefined, "text", [], 3]) expect(feedbackReading(data)).toEqual(notRecorded);
  });

  it("reads anything malformed as not recorded", () => {
    const bad: unknown[] = [
      [], "reading", 5,
      { points: [bug] },
      { reason: 3, points: [bug] },
      { reason: "r", points: [] },
      { reason: "r", points: "bug" },
      { reason: "r" },
      { reason: "r", points: [{ ...bug, kind: "other" }] },
      { reason: "r", points: [{ kind: "bug", why: "w" }] },
      { reason: "r", points: [{ what: "w", kind: "bug" }] },
      { reason: "r", points: ["bug"] },
      { reason: "r", points: [null] },
    ];
    for (const reading of bad) expect(feedbackReading(row(reading))).toEqual(notRecorded);
  });
});
