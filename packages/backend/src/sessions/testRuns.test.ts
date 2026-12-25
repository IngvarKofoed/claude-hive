import { describe, expect, it } from "vitest";
import { isTestRun, isWaitLoop, TestClock, testCandidates } from "./testRuns";

describe("isTestRun", () => {
  it("counts the setup's command with wrappers, arguments and its npm equivalent", () => {
    expect(isTestRun("timeout 600 npm test -- one.test.ts", "npm test")).toBe(true);
    expect(isTestRun("npm run test", "npm test")).toBe(true);
    expect(isTestRun("cd pkg && npm test 2>&1 | tail", "npm test")).toBe(true);
    expect(isTestRun("PORT=5213 npm test", "npm test")).toBe(true);
    expect(isTestRun("npm test -w packages/backend", "npm test")).toBe(true);
    expect(isTestRun("time npm  test", "npm test")).toBe(true);
    expect(isTestRun("env CI=1 npm test", "npm test")).toBe(true);
    expect(isTestRun("(npm test)", "npm test")).toBe(true);
    expect(isTestRun("npm run build || npm test", "npm test")).toBe(true);
    expect(isTestRun("npm test", "npm run test")).toBe(true);
  });

  it("doesn't count other commands, or the command as an argument", () => {
    expect(isTestRun("npm run build", "npm test")).toBe(false);
    expect(isTestRun("npm run test:unit", "npm test")).toBe(false);
    expect(isTestRun("pip install pytest", "pytest")).toBe(false);
    expect(isTestRun("echo npm test", "npm test")).toBe(false);
    expect(isTestRun("npx vitest run x", "npm test")).toBe(false);
  });

  it("splits the setup's command into parts, leaving out cd and assignments", () => {
    expect(testCandidates("cd app && PORT=1 npm test")).toEqual(["npm test", "npm run test"]);
    expect(isTestRun("npm test", "cd app && npm test")).toBe(true);
    expect(isTestRun("pytest -x", "make db; pytest")).toBe(true);
    expect(isTestRun("make db", "make db; pytest")).toBe(true);
    expect(isTestRun("pytest", "PORT=5213 pytest")).toBe(true);
  });

  it("counts nothing with no test command", () => {
    expect(isTestRun("npm test", null)).toBe(false);
    expect(isTestRun("npm test", "")).toBe(false);
  });
});

describe("isWaitLoop", () => {
  const loop = "until ! pgrep -f vitest; do sleep 5; done";
  it("counts a sleep loop only while a background test run is out", () => {
    expect(isWaitLoop(loop, "npm test", true)).toBe(true);
    expect(isWaitLoop(loop, "npm test", false)).toBe(false);
  });
  it("counts a loop that names the test command", () => {
    expect(isWaitLoop("while ! npm test; do sleep 2; done", "npm test", false)).toBe(true);
  });
  it("doesn't count a loop with no sleep", () => {
    expect(isWaitLoop("while read l; do echo $l; done", "npm test", true)).toBe(false);
  });
});

describe("TestClock", () => {
  it("times a test call from now − duration_ms to its end", () => {
    const c = new TestClock("npm test");
    c.pre("a", null, "npm test", false, 1000);
    c.post("a", 5000, 3000);
    c.pre("b", null, "npm run build", false, 6000);
    c.post("b", 9000, 3000);
    expect(c.finish(0, 10_000)).toBe(3000);
  });

  it("counts overlapping parallel runs once, and never more than the turn", () => {
    const c = new TestClock("npm test");
    c.pre("a", null, "npm test", false, 1000);
    c.pre("b", "sub1", "npm test", false, 2000);
    c.post("a", 5000);
    c.post("b", 7000);
    c.pre("c", "sub2", "npm test", false, 8000);
    c.post("c", 12_000);
    expect(c.finish(0, 10_000)).toBe(8000);
    expect(c.finish(0, 10_000)).toBeLessThanOrEqual(10_000);
  });

  it("closes an open call at the turn's end", () => {
    const c = new TestClock("npm test");
    c.pre("a", null, "npm test", false, 4000);
    expect(c.finish(1000, 9000)).toBe(5000);
  });

  it("keeps a background run open until its task ends, and counts a wait loop only while it's out", () => {
    const c = new TestClock("npm test");
    c.pre("a", null, "npm test", true, 1000);
    c.post("a", 1100, 50, "task1");
    expect(c.backgroundOut(null)).toBe(true);
    expect(c.backgroundOut("sub1")).toBe(false);
    c.pre("w", null, "until ! pgrep -f vitest; do sleep 5; done", false, 2000);
    c.post("w", 4000);
    c.taskEnded("task1", 6000);
    expect(c.backgroundOut(null)).toBe(false);
    c.pre("w2", null, "until curl -s localhost:5213; do sleep 1; done", false, 7000);
    c.post("w2", 9000);
    expect(c.finish(0, 20_000)).toBe(5000);
  });

  it("a background run with no notification counts to the turn's end", () => {
    const c = new TestClock("npm test");
    c.pre("a", null, "npm test", true, 1000);
    c.post("a", 1100, undefined, "task1");
    expect(c.finish(0, 3000)).toBe(2000);
  });

  it("a wait loop in another thread doesn't count", () => {
    const c = new TestClock("npm test");
    c.pre("a", "sub1", "npm test", true, 0);
    c.post("a", 10, undefined, "t");
    c.pre("w", null, "while true; do sleep 1; done", false, 0);
    c.post("w", 5000);
    c.taskEnded("t", 100);
    expect(c.finish(0, 10_000)).toBe(100);
  });

  it("returns 0 with no test command", () => {
    const c = new TestClock(null);
    c.pre("a", null, "npm test", false, 0);
    c.post("a", 1000);
    expect(c.finish(0, 2000)).toBe(0);
  });
});
