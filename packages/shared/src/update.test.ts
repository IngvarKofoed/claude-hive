import { describe, expect, it } from "vitest";
import { APP_COMMIT } from "./version";
import { isLastUpdate, UPDATE_EXIT_CODE, UPDATE_REFUSALS } from "./update";

describe("isLastUpdate", () => {
  it("accepts an update and a refusal, with or without a reason", () => {
    expect(isLastUpdate({ at: "2026-12-20T14:02:00.000Z", outcome: "updated", from: "v0.1.0-8-gab12cd3" })).toBe(true);
    expect(isLastUpdate({ at: "2026-12-20T14:02:00.000Z", outcome: "refused", from: "v1", reason: "dirty" })).toBe(true);
  });
  it("rejects malformed values", () => {
    for (const v of [
      null,
      undefined,
      "updated",
      42,
      [],
      {},
      { at: "", outcome: "updated", from: "v1" },
      { at: 1, outcome: "updated", from: "v1" },
      { at: "t", outcome: "done", from: "v1" },
      { at: "t", outcome: "updated" },
      { at: "t", outcome: "updated", from: 3 },
      { at: "t", outcome: "refused", from: "v1", reason: 7 },
    ]) {
      expect(isLastUpdate(v)).toBe(false);
    }
  });
});

describe("the contract", () => {
  it("exits with 75", () => expect(UPDATE_EXIT_CODE).toBe(75));
  it("words the refusals as the spec does", () => {
    expect(UPDATE_REFUSALS.fetchFailed("no route")).toBe("Couldn't fetch origin's main: no route");
    expect(UPDATE_REFUSALS.notOnMain("feature")).toBe("The hive's checkout is on feature, not main.");
  });
});

describe("APP_COMMIT", () => {
  it("is a 40-hex sha or null", () => {
    expect(APP_COMMIT === null || /^[0-9a-f]{40}$/.test(APP_COMMIT)).toBe(true);
  });
});
