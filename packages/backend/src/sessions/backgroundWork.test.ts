// The background-work tracker, with plain `now` values and no timers
// (docs/specs/2026-12-25-hands-off-turns-wait-for-their-backgroun.md).
import { describe, expect, it } from "vitest";
import { BackgroundWork, type TranscriptTail } from "./backgroundWork";

const MIN = 60_000;
const bash = (id: string, description = `cmd ${id}`) => ({ task_id: id, task_type: "local_bash", description });
const agent = (id: string, description = `agent ${id}`) => ({ task_id: id, task_type: "local_agent", description });
const none = () => null;

const user = (text: string) => ({ type: "user", message: { role: "user", content: [{ type: "text", text }] } });
const assistantText = (text: string) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
const assistantCall = (id: string) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: {} }] } });
const result = (id: string) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });

describe("BackgroundWork", () => {
  it("replaces the live set whole with each payload and leaves out ambient tasks", () => {
    const w = new BackgroundWork();
    w.levelChanged([bash("a"), bash("b"), { ...bash("c"), ambient: true }], 0);
    expect([...w.live.keys()]).toEqual(["a", "b"]);
    w.levelChanged([bash("b")], 1);
    expect([...w.live.keys()]).toEqual(["b"]);
    w.levelChanged([], 2);
    expect(w.busy).toBe(false);
  });

  it("reads the waiting line from the oldest live task, singular for one", () => {
    const w = new BackgroundWork();
    w.levelChanged([bash("a")], 0);
    expect(w.waitingLine(3 * MIN)).toBe("Waiting for 1 background task · 3 min");
    w.levelChanged([bash("a"), bash("b")], 5 * MIN);
    expect(w.waitingLine(12 * MIN + 30_000)).toBe("Waiting for 2 background tasks · 12 min");
  });

  it("reaches the cap only after the wait with no news; a notification or an own turn restarts the clock", () => {
    const cap = 60 * MIN;
    const w = new BackgroundWork();
    w.levelChanged([bash("a"), bash("b")], 0);
    expect(w.capReached(59 * MIN, cap)).toBe(false);
    expect(w.capReached(60 * MIN, cap)).toBe(true);

    const busy = new BackgroundWork();
    busy.levelChanged([bash("a"), bash("b")], 0);
    // Overlapping helpers that keep reporting never hit it.
    busy.notified({ task_id: "a" }, 40 * MIN);
    busy.levelChanged([bash("b"), bash("c")], 40 * MIN);
    busy.ownTurn(90 * MIN);
    expect(busy.capReached(149 * MIN, cap)).toBe(false);
    busy.notified({ task_id: "b" }, 140 * MIN);
    expect(busy.capReached(199 * MIN, cap)).toBe(false);
    expect(busy.capReached(200 * MIN, cap)).toBe(true);
  });

  it("judges a task that left with no notification only a full minute later, and not once its notification came", () => {
    const w = new BackgroundWork();
    w.started({ task_id: "a", description: "baseline timing" });
    w.levelChanged([bash("a"), bash("b")], 0);
    w.levelChanged([], 1 * MIN);
    expect(w.silentStops(1 * MIN, none)).toEqual([]);
    expect(w.silentStops(1 * MIN + 59_000, none)).toEqual([]);
    w.notified({ task_id: "b" }, 1 * MIN + 59_000);
    expect(w.silentStops(2 * MIN, none)).toEqual([
      { taskId: "a", description: "baseline timing", at: 2 * MIN, why: "ended with no notification", live: false },
    ]);
    expect(w.silentStops(3 * MIN, none)).toEqual([]);
  });

  describe("a live subagent", () => {
    const tail = (entries: unknown[], mtimeMs = 0): TranscriptTail => ({ mtimeMs, entries });

    it("is 'interrupted' when its transcript ends on [Request interrupted, once", () => {
      const w = new BackgroundWork();
      w.levelChanged([agent("x", "tests")], 0);
      const read = () => tail([assistantCall("t1"), user("[Request interrupted by user]")], 0);
      expect(w.silentStops(1 * MIN, read)).toMatchObject([{ taskId: "x", description: "tests", why: "interrupted", live: true }]);
      expect(w.silentStops(2 * MIN, read)).toEqual([]);
    });

    it("is 'silent for 10 min' when unchanged 10 minutes with no open tool call", () => {
      const w = new BackgroundWork();
      w.levelChanged([agent("x")], 0);
      const read = () => tail([assistantCall("t1"), result("t1"), assistantText("thinking about it")], 0);
      expect(w.silentStops(9 * MIN, read)).toEqual([]);
      expect(w.silentStops(10 * MIN, read)).toMatchObject([{ taskId: "x", why: "silent for 10 min" }]);
    });

    it("is never judged while its last call waits for a result, nor when its transcript is missing", () => {
      const w = new BackgroundWork();
      w.levelChanged([agent("x"), agent("y")], 0);
      const read = (id: string) => (id === "x" ? tail([assistantText("go"), assistantCall("t1")], 0) : null);
      expect(w.silentStops(60 * MIN, read)).toEqual([]);
    });

    it("isn't judged once it reported, nor is a shell task", () => {
      const w = new BackgroundWork();
      w.levelChanged([agent("x"), bash("b")], 0);
      w.notified({ task_id: "x" }, 1);
      const read = () => tail([user("[Request interrupted by user for tool use]")], 0);
      expect(w.silentStops(20 * MIN, read)).toEqual([]);
    });
  });
});
