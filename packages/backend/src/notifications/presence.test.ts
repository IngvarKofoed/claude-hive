// Presence (docs/specs/2026-11-29-notifications-when-a-card-needs-you.md, Presence): a tab counts only while its event
// stream is open.
import { describe, expect, it } from "vitest";
import { Presence } from "./presence";

describe("presence", () => {
  it("ignores a report for a tab with no stream open", () => {
    const presence = new Presence();
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(false);
    presence.open("a");
    expect(presence.anyInFront()).toBe(false);
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(true);
  });

  it("keeps a tab with two streams until both close", () => {
    const presence = new Presence();
    presence.open("a");
    presence.open("a");
    presence.report("a", true);
    presence.close("a");
    expect(presence.anyInFront()).toBe(true);
    presence.close("a");
    expect(presence.anyInFront()).toBe(false);
    // Gone: a late report doesn't bring it back.
    presence.report("a", true);
    expect(presence.anyInFront()).toBe(false);
  });

  it("stops counting a tab in front once its last stream closes", () => {
    const presence = new Presence();
    presence.open("a");
    presence.open("b");
    presence.report("a", true);
    presence.close("a");
    expect(presence.anyInFront()).toBe(false);
    presence.close("b");
    presence.close("b");
    expect(presence.anyInFront()).toBe(false);
  });

  it("clears a tab that reports it's no longer in front, while another tab can still be", () => {
    const presence = new Presence();
    presence.open("a");
    presence.open("b");
    presence.report("a", true);
    presence.report("b", true);
    presence.report("a", false);
    expect(presence.anyInFront()).toBe(true);
    presence.report("b", false);
    expect(presence.anyInFront()).toBe(false);
  });
});
