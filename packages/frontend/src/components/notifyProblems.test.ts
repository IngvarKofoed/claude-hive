import { describe, expect, it } from "vitest";
import { MAC, STUDIO } from "./backendFixtures";
import { cantReach } from "./notifyProblems";
import { device, notify, response, shared } from "./settings/notifyFixtures";

const ENDED = { ended: { at: "2026-12-19T10:00:00.000Z", message: "Apple ended the subscription" } };
const FAILED = { lastFailure: { at: "2026-12-19T10:00:00.000Z", message: "Google answered 403" } };

/** One device on one backend, with its switch on or off. */
function one(enabled: boolean, over = {}) {
  const set = shared({ devices: { d1: { enabled, kinds: {} as never, badge: true } } });
  const { value } = notify([{ backend: MAC, settings: response([device("d1", "iPhone", over)], set) }], set);
  return cantReach(value.perBackend, value.shared);
}

describe("cantReach", () => {
  it("is false before any settings, and with no device", () => {
    expect(cantReach([], null)).toBe(false);
    const { value } = notify([{ backend: MAC, settings: response([]) }]);
    expect(cantReach(value.perBackend, value.shared)).toBe(false);
  });

  it("is true for an ended device or a last failure while its switch is on", () => {
    expect(one(true, ENDED)).toBe(true);
    expect(one(true, FAILED)).toBe(true);
  });

  it("is false for the same device while its Send notifications is off", () => {
    expect(one(false, ENDED)).toBe(false);
    expect(one(false, FAILED)).toBe(false);
  });

  it("is false for a device with no problem, and a new device counts as on", () => {
    expect(one(true)).toBe(false);
    const { value } = notify([{ backend: MAC, settings: response([device("d2", "iPad", ENDED)]) }]);
    expect(cantReach(value.perBackend, value.shared)).toBe(true);
  });

  it("looks at every backend, and skips one that didn't answer", () => {
    const { value } = notify([
      { backend: MAC, settings: response([device("d1", "iPhone")]) },
      { backend: STUDIO, settings: response([device("d1", "iPhone", FAILED)]) },
    ]);
    expect(cantReach(value.perBackend, value.shared)).toBe(true);
    const down = notify([
      { backend: MAC, settings: response([device("d1", "iPhone")]) },
      { backend: STUDIO, settings: null },
    ]).value;
    expect(cantReach(down.perBackend, down.shared)).toBe(false);
  });
});
