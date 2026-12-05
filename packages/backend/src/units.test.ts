import { describe, expect, it } from "vitest";
import {
  CHECK_ROUNDS, KEEPER_FIX_ROUNDS, afterBlocking, canMove, fateOf, laneAfter, laneAfterBuild, laneAfterCheck, laneAfterJudging, laneAfterAnswers,
  laneAfterSendBack,
  laneAfterEmptyPlan, laneAfterPlan, pastCheck, roundBugs, seederPlan, testerPlan,
} from "./board/moves";
import { LANES, canPark, type CheckRound, type SetupReport, type TesterRound } from "@hive/shared";
import { loadRole, parseRole } from "./sessions/roles";
import { describeTool, InputQueue } from "./sessions/sdkRunner";
import { parseIdeaDraftReport } from "./spec/reports";

describe("the spec keeper's routing (docs/specs/2026-11-28-spec-keeper.md)", () => {
  const j = (verdict: "spec-wrong" | "code-wrong" | "no-change", level: "minor" | "changes-signoff" | "severe" = "minor", repeats: string | null = null) =>
    ({ verdict, level, repeats });

  it("settles minor issues, asks changes-signoff and every repeat, and stops on severe", () => {
    expect(fateOf(j("spec-wrong"), "batch", 0)).toBe("spec-fixed");
    expect(fateOf(j("no-change"), "batch", 0)).toBe("no-change");
    expect(fateOf(j("code-wrong"), "batch", 0)).toBe("fix");
    expect(fateOf(j("spec-wrong", "changes-signoff"), "batch", 0)).toBe("waits");
    expect(fateOf(j("spec-wrong", "minor", "earlier"), "batch", 0)).toBe("waits");
    expect(fateOf(j("code-wrong", "minor", "earlier"), "batch", 0)).toBe("waits");
    expect(fateOf(j("code-wrong", "severe", "earlier"), "batch", 0)).toBe("severe");
  });

  it("asks a code fix judged as built, or past the fix rounds", () => {
    expect(fateOf(j("code-wrong"), "as-built", 0)).toBe("waits");
    expect(fateOf(j("code-wrong"), "batch", KEEPER_FIX_ROUNDS - 1)).toBe("fix");
    expect(fateOf(j("code-wrong"), "batch", KEEPER_FIX_ROUNDS)).toBe("waits");
  });

  it("Check → Check on severe, asks in Check when an issue waits, Build on a code fix, else Try it, or Ship for a card Ship sent back", () => {
    expect(laneAfterJudging(["fix", "severe"], false)).toBe("check");
    expect(laneAfterJudging(["waits", "severe"], false)).toBe("check");
    expect(laneAfterJudging(["fix", "waits"], false)).toBe("ask");
    expect(laneAfterJudging(["waits"], true)).toBe("ask");
    expect(laneAfterJudging(["fix", "spec-fixed"], false)).toBe("build");
    expect(laneAfterJudging(["spec-fixed", "no-change"], false)).toBe("tryit");
    expect(laneAfterJudging(["spec-fixed"], true)).toBe("ship");
  });

  it("your answers: Build when one asks for a code change or the batch had fixes, else Try it, or Ship for a card Ship sent back", () => {
    expect(laneAfterAnswers(true, false, false)).toBe("build");
    expect(laneAfterAnswers(false, true, true)).toBe("build");
    expect(laneAfterAnswers(true, true, true)).toBe("build");
    expect(laneAfterAnswers(false, false, false)).toBe("tryit");
    expect(laneAfterAnswers(false, false, true)).toBe("ship");
  });

  it("a blocked build: severe stops, no-change falls back, changes-signoff or a repeat asks, else the developer carries on", () => {
    expect(afterBlocking(j("no-change", "severe"))).toBe("stop");
    expect(afterBlocking(j("no-change", "changes-signoff"))).toBe("fall-back");
    expect(afterBlocking(j("code-wrong", "changes-signoff"))).toBe("ask");
    expect(afterBlocking(j("code-wrong", "minor", "earlier"))).toBe("ask");
    expect(afterBlocking(j("spec-wrong"))).toBe("spec-fixed");
    expect(afterBlocking(j("code-wrong"))).toBe("carry-on");
  });

  it("Check → Ship for a card Ship sent back", () => {
    expect(laneAfterCheck("done", 0, 1, true)).toBe("ship");
  });

  it("past Check: a spec's Nothing to try skips Try it, unless the card has been in Try it since its last start", () => {
    // docs/specs/2026-12-03-skip-try-it-when-there-s-nothing-to-try.md, Where Check sends the card
    const base = { shipAfterCheck: false, nothingToTry: null, triedThisStart: false };
    expect(pastCheck(base)).toEqual({ toShip: false, skipped: null });
    expect(pastCheck({ ...base, nothingToTry: "Docs only." })).toEqual({ toShip: true, skipped: "Docs only." });
    expect(pastCheck({ ...base, nothingToTry: "Docs only.", triedThisStart: true })).toEqual({ toShip: false, skipped: null });
    expect(pastCheck({ ...base, shipAfterCheck: true })).toEqual({ toShip: true, skipped: null });
    expect(pastCheck({ ...base, shipAfterCheck: true, triedThisStart: true })).toEqual({ toShip: true, skipped: null });
    expect(pastCheck({ shipAfterCheck: true, nothingToTry: "Docs only.", triedThisStart: false })).toEqual({
      toShip: true, skipped: "Docs only.",
    });
  });

  it("toShip sends a passing round, a judged batch with nothing to ask, and your answers to Ship", () => {
    const { toShip } = pastCheck({ shipAfterCheck: false, nothingToTry: "Docs only.", triedThisStart: false });
    expect(laneAfterCheck("done", 0, 2, toShip)).toBe("ship");
    expect(laneAfterJudging(["spec-fixed", "no-change"], toShip)).toBe("ship");
    expect(laneAfterAnswers(false, false, toShip)).toBe("ship");
    expect(laneAfterCheck("done", 1, 1, toShip)).toBe("build");
  });

  it("Check stays in Check while open spec issues wait for the keeper, but only on a round without bugs", () => {
    expect(laneAfterCheck("done", 0, 1, false, 2)).toBe("check");
    expect(laneAfterCheck("done", 0, 1, true, 1)).toBe("check");
    expect(laneAfterCheck("done", 1, 1, false, 2)).toBe("build");
  });
});

describe("card moves (docs/architecture/card-moves.md)", () => {
  it("Refine → Mockup on Good, and Mockup → Spec on Good", () => {
    expect(laneAfter("refine", "good")).toBe("mockup");
    expect(laneAfter("mockup", "good")).toBe("spec");
    expect(laneAfter("spec", "good")).toBeNull();
    expect(laneAfter("ideas", "good")).toBeNull();
  });

  it("Refine → Spec on Good · skip to Spec, and nowhere else", () => {
    expect(laneAfter("refine", "skip-mockup")).toBe("spec");
    expect(laneAfter("mockup", "skip-mockup")).toBeNull();
    expect(laneAfter("spec", "skip-mockup")).toBeNull();
  });

  it("Spec → Plan on Sign off", () => {
    expect(laneAfter("spec", "signoff")).toBe("plan");
    expect(laneAfter("refine", "signoff")).toBeNull();
  });

  it("Plan → Build when the planner's report is done, and stays in Plan when it's blocked or missing", () => {
    expect(laneAfterPlan("done")).toBe("build");
    expect(laneAfterPlan("blocked")).toBe("plan");
    expect(laneAfterPlan("missing")).toBe("plan");
    // A plan that has to wait stays in Plan, as a blocked one does (docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md)
    expect(laneAfterPlan("waiting")).toBe("plan");
  });

  // docs/changelog/2026-12-05-amendment-with-nothing-to-build.md
  it("a done plan with no steps: Plan outside an amendment, Try it for an amendment that builds nothing, else Build", () => {
    const spec = { what: "A question", kind: "spec" as const, why: "" };
    const bug = { what: "It crashes", kind: "bug" as const, why: "" };
    const nothing = { points: [spec], heldFixes: 0, changed: [] };
    expect(laneAfterEmptyPlan(null)).toBe("plan");
    expect(laneAfterEmptyPlan(nothing)).toBe("tryit");
    expect(laneAfterEmptyPlan({ ...nothing, points: [spec, bug] })).toBe("build");
    expect(laneAfterEmptyPlan({ ...nothing, points: [] })).toBe("build");
    expect(laneAfterEmptyPlan({ ...nothing, heldFixes: 1 })).toBe("build");
    expect(laneAfterEmptyPlan({ ...nothing, changed: ["src/app.ts"] })).toBe("build");
    expect(laneAfterEmptyPlan({ ...nothing, changed: null })).toBe("build");
  });

  it("Plan → Spec on Back to Spec", () => {
    expect(laneAfter("plan", "back-to-spec")).toBe("spec");
    expect(laneAfter("check", "back-to-spec")).toBe("spec");
    expect(laneAfter("refine", "back-to-spec")).toBeNull();
  });

  it("Build → Check when the developer's report is done, and stays in Build when it's blocked or missing", () => {
    expect(laneAfterBuild("done")).toBe("check");
    expect(laneAfterBuild("blocked")).toBe("build");
    expect(laneAfterBuild("missing")).toBe("build");
  });

  it("stays in Build when the report is done but the merge of main is unfinished", () => {
    expect(laneAfterBuild("done", true)).toBe("build");
  });

  it("Build → Spec on Back to Spec, until the spec keeper exists", () => {
    expect(laneAfter("build", "back-to-spec")).toBe("spec");
  });

  it("Park → Ideas from Refine through Try it, and nowhere from Ideas, Ship or Done", () => {
    for (const lane of ["refine", "mockup", "spec", "plan", "build", "check", "tryit"] as const) {
      expect(laneAfter(lane, "park")).toBe("ideas");
    }
    for (const lane of ["ideas", "ship", "done"] as const) expect(laneAfter(lane, "park")).toBeNull();
  });

  it("the card's ☰ lists Park exactly where the server's guard lets it through (shared canPark)", () => {
    for (const { id: lane } of LANES) expect(canPark(lane), lane).toBe(laneAfter(lane, "park") !== null);
  });

  it("Check → Try it when the reviewer's report is done with no bugs", () => {
    expect(laneAfterCheck("done", 0, 1)).toBe("tryit");
    expect(laneAfterCheck("done", 0, 5)).toBe("tryit");
  });

  it("Check → Build when round 1 finds bugs", () => {
    expect(CHECK_ROUNDS).toBe(2);
    expect(laneAfterCheck("done", 3, 1)).toBe("build");
  });

  it("stays in Check when round 2 or later still finds bugs (the round limit)", () => {
    expect(laneAfterCheck("done", 1, 2)).toBe("check");
    expect(laneAfterCheck("done", 1, 3)).toBe("check");
  });

  it("stays in Check when the reviewer's report is blocked or missing", () => {
    expect(laneAfterCheck("blocked", 0, 1)).toBe("check");
    expect(laneAfterCheck("missing", 0, 1)).toBe("check");
  });

  it("Check → Build on Back to Build, and Check → Try it on Move on", () => {
    expect(laneAfter("check", "back-to-build")).toBe("build");
    expect(laneAfter("check", "move-on")).toBe("tryit");
    expect(laneAfter("build", "back-to-build")).toBeNull();
    expect(laneAfter("build", "move-on")).toBeNull();
  });

  it("Send back: Spec if any point changes the spec, otherwise Build (docs/specs/2026-11-28-try-it-send-back.md)", () => {
    expect(laneAfterSendBack([{ kind: "bug" }])).toBe("build");
    expect(laneAfterSendBack([{ kind: "bug" }, { kind: "bug" }])).toBe("build");
    expect(laneAfterSendBack([{ kind: "spec" }])).toBe("spec");
    expect(laneAfterSendBack([{ kind: "bug" }, { kind: "spec" }])).toBe("spec");
  });

  it("Try it → Build or Spec on a failed pick's Back to Build and Back to Spec", () => {
    expect(laneAfter("tryit", "back-to-build")).toBe("build");
    expect(laneAfter("tryit", "back-to-spec")).toBe("spec");
  });

  it("Try it → Build on Send back, Try it → Ship on Accept, and Ship → Try it until Ship is built", () => {
    expect(laneAfter("tryit", "feedback")).toBe("build");
    expect(laneAfter("tryit", "accept")).toBe("ship");
    expect(laneAfter("ship", "back-to-tryit")).toBe("tryit");
    expect(laneAfter("check", "feedback")).toBeNull();
    expect(laneAfter("build", "accept")).toBeNull();
    expect(laneAfter("tryit", "back-to-tryit")).toBeNull();
  });

  it("allows dragging only Ideas → Refine", () => {
    expect(canMove("ideas", "refine")).toBe(true);
    expect(canMove("ideas", "mockup")).toBe(false);
    expect(canMove("refine", "mockup")).toBe(false);
    expect(canMove("refine", "ideas")).toBe(false);
  });
});

describe("roles", () => {
  it("reads settings from the front matter and the instructions below it", () => {
    const role = parseRole("x", "---\nmodel: opus\nkind: conversation\n---\nDo the thing.\n");
    expect(role).toEqual({ name: "x", model: "opus", kind: "conversation", instructions: "Do the thing." });
    expect(() => parseRole("x", "no front matter")).toThrow();
  });

  it("loads the product owner, told to ask with AskUserQuestion and to keep the brief through write_brief", () => {
    const role = loadRole("product-owner");
    expect(role.model).toBe("opus");
    expect(role.instructions).toContain("AskUserQuestion");
    expect(role.instructions).toContain("write_brief");
  });
});

describe("the SDK runner's helpers", () => {
  it("queues messages in order and ends", async () => {
    const q = new InputQueue();
    q.push("one");
    const it = q[Symbol.asyncIterator]();
    expect((await it.next()).value?.message.content).toBe("one");
    const waiting = it.next();
    q.push("two");
    expect((await waiting).value?.message.content).toBe("two");
    q.end();
    expect((await it.next()).done).toBe(true);
  });

  it("describes tool calls as passing activity lines", () => {
    expect(describeTool("Read", { file_path: "/w/src/a.ts" }, "/w")).toBe("reading src/a.ts…");
    expect(describeTool("AskUserQuestion", {}, "/w")).toBeNull();
    expect(describeTool("mcp__hive__write_brief", {}, "/w")).toBe("updating the brief…");
  });
});

describe("the idea draft's report (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md)", () => {
  it("gives the title and text of a done report, trimmed", () => {
    expect(parseIdeaDraftReport({ status: "done", reason: null, title: " Bigger font ", text: " Make it adjustable. " }))
      .toEqual({ title: "Bigger font", text: "Make it adjustable." });
  });

  it("gives the reason of a blocked report, or says it gave none", () => {
    expect(parseIdeaDraftReport({ status: "blocked", reason: "No idea yet.", title: "", text: "" }))
      .toEqual({ reason: "No idea yet." });
    expect(parseIdeaDraftReport({ status: "blocked", reason: null, title: "", text: "" }))
      .toEqual({ reason: "Claude couldn't draft an idea, and gave no reason." });
  });

  it("treats a done report with an empty title or text as empty", () => {
    expect(parseIdeaDraftReport({ status: "done", reason: null, title: "Font", text: "  " }))
      .toEqual({ reason: "The draft came back empty." });
    expect(parseIdeaDraftReport({ status: "done", reason: null, title: "", text: "Text." }))
      .toEqual({ reason: "The draft came back empty." });
  });

  it("says no draft came back when there's no report, or it has no known status", () => {
    expect(parseIdeaDraftReport(undefined)).toEqual({ reason: "No draft came back." });
    expect(parseIdeaDraftReport({ status: "maybe" })).toEqual({ reason: "No draft came back." });
  });
});

// Check's tester as plain code (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, A round and Check's way on).
describe("the tester's plan", () => {
  const setup = (over: Partial<SetupReport> = {}): SetupReport => ({
    status: "done", reason: null, copied: [], leftOut: [], installed: "", test: "", shared: [], notes: "", data: null,
    start: [{ what: "the app", command: "npm run dev", dir: ".", port: 5213, url: "http://localhost:5213/", open: true }],
    ...over,
  });

  it("gives setup-failed for a failed or missing setup, with its reason", () => {
    expect(testerPlan({ setup: null, bullets: ["One"], mockupPages: [] }))
      .toEqual({ kind: "setup-failed", reason: "The worktree was never set up." });
    expect(testerPlan({ setup: setup({ status: "failed", reason: "npm install failed.", start: [] }), bullets: ["One"], mockupPages: [] }))
      .toEqual({ kind: "setup-failed", reason: "The worktree's setup failed: npm install failed." });
  });

  it("gives no-page when no start entry has an address", () => {
    const plan = testerPlan({
      setup: setup({ start: [{ what: "the worker", command: "node w.js", dir: ".", port: 5213, url: null }] }),
      bullets: ["One"], mockupPages: [],
    });
    expect(plan.kind).toBe("no-page");
    expect(testerPlan({ setup: setup({ start: [] }), bullets: ["One"], mockupPages: [] }).kind).toBe("no-page");
  });

  it("gives nothing-to-check with no bullets and no kept mockup pages", () => {
    expect(testerPlan({ setup: setup(), bullets: [], mockupPages: [] }).kind).toBe("nothing-to-check");
  });

  it("runs otherwise, with the entry to open", () => {
    const plan = testerPlan({ setup: setup(), bullets: [], mockupPages: ["index.html"] });
    expect(plan).toEqual({ kind: "run", open: setup().start[0] });
    expect(testerPlan({ setup: setup(), bullets: ["One"], mockupPages: [] }).kind).toBe("run");
  });

  it("checks the setup before the page, and the page before what there is to check", () => {
    expect(testerPlan({ setup: setup({ status: "failed", start: [] }), bullets: [], mockupPages: [] }).kind).toBe("setup-failed");
    expect(testerPlan({ setup: setup({ start: [] }), bullets: [], mockupPages: [] }).kind).toBe("no-page");
  });
});

// Try it's seeder as plain code (docs/specs/2026-12-03-test-data-for-try-it.md, When the seeder runs).
describe("the seeder's plan", () => {
  const app = { what: "the app", command: "npm run dev", dir: ".", port: 5213, url: "http://localhost:5213/", open: true };
  const setup = (over: Partial<SetupReport> = {}): SetupReport => ({
    status: "done", reason: null, copied: [], leftOut: [], installed: "", test: "", shared: [], notes: "",
    data: { kind: "worktree", where: ".hive-data/" }, start: [app], ...over,
  });
  const plan = (s: SetupReport | null) => seederPlan({ setup: s, projectName: "flux" });

  it("gives setup-failed for a failed, running or missing setup", () => {
    const failed = { kind: "setup-failed", reason: "the worktree's setup didn't finish.",
      note: "No test data: the worktree's setup didn't finish." };
    expect(plan(null)).toEqual(failed);
    expect(plan(setup({ status: "failed", reason: "npm install failed." }))).toEqual(failed);
    expect(plan(setup({ status: "running" }))).toEqual(failed);
  });

  it("gives no-page, with no note, when no entry has a page to open", () => {
    expect(plan(setup({ start: [] }))).toEqual({ kind: "no-page", reason: "the app has no page to open.", note: null });
    expect(plan(setup({ start: [{ ...app, url: null }] })).kind).toBe("no-page");
  });

  it("gives outside, naming the project and where", () => {
    expect(plan(setup({ data: { kind: "outside", where: "a Postgres server on localhost:5432" } }))).toEqual({
      kind: "outside",
      reason: "flux keeps its data in a Postgres server on localhost:5432, outside the worktree, so the seeder didn't run.",
      note: "No test data: flux keeps its data in a Postgres server on localhost:5432, outside the worktree, so the seeder " +
        "didn't run.",
    });
  });

  it("gives no-data when the app keeps none", () => {
    expect(plan(setup({ data: { kind: "none", where: "" } })))
      .toEqual({ kind: "no-data", reason: "the app keeps no data.", note: "No test data: the app keeps no data." });
  });

  it("gives data-unknown for a setup from before the field", () => {
    const p = plan(setup({ data: null }));
    expect(p.kind).toBe("data-unknown");
    expect(p.kind !== "run" && p.note).toBe("No test data: this worktree was set up before the hive tracked where the app " +
      "keeps its data. Prepare it again, then Prepare test data again.");
  });

  it("runs otherwise, with the entry to open", () => {
    expect(plan(setup())).toEqual({ kind: "run", open: app });
  });

  it("checks the setup first, then the page, then where the data is", () => {
    expect(plan(setup({ status: "failed", start: [], data: { kind: "outside", where: "x" } })).kind).toBe("setup-failed");
    expect(plan(setup({ start: [], data: { kind: "outside", where: "x" } })).kind).toBe("no-page");
    expect(plan(setup({ start: [], data: null })).kind).toBe("no-page");
  });
});

describe("a round's bugs", () => {
  const tester = (over: Partial<TesterRound> = {}): TesterRound => ({
    outcome: "checked", reason: "", summary: "", mockup: null, shared: [], app: [], issues: [],
    bullets: [
      { n: 1, text: "It opens.", result: "pass", evidence: "Opened." },
      { n: 2, text: "It can't verify.", result: "cant-verify", evidence: "Needs a printer." },
      { n: 3, text: "Saving keeps the name.", result: "fail", evidence: "The name was gone after reload." },
    ],
    ...over,
  });
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
  const round = (over: Partial<CheckRound> = {}): CheckRound => ({
    round: 1, summary: "", bugs: [{ where: "src/a.ts:3", problem: "Off by one." }], smallBugs: [],
    tester: tester({ app: [{ what: "the worker", reason: "Stopped (exit 1).", output: lines }] }),
    ...over,
  });

  it("lists the reviewer's bugs, then each failed bullet, then each process that didn't come up", () => {
    const bugs = roundBugs(round());
    expect(bugs.map((b) => b.where)).toEqual(["src/a.ts:3", "How to verify 3", "The app: the worker"]);
    expect(bugs[1]!.problem).toContain("Saving keeps the name.");
    expect(bugs[1]!.problem).toContain("The name was gone after reload.");
    expect(bugs[2]!.problem).toContain("Stopped (exit 1).");
    expect(bugs[2]!.problem).toContain("line 30");
    expect(bugs[2]!.problem).toContain("line 11");
    expect(bugs[2]!.problem).not.toContain("line 10\n");
  });

  it("is the reviewer's bugs alone for a round without a tester", () => {
    expect(roundBugs(round({ tester: null }))).toEqual([{ where: "src/a.ts:3", problem: "Off by one." }]);
    expect(roundBugs({ round: 1, summary: "", bugs: [] } as unknown as CheckRound)).toEqual([]);
  });

  it("is counted by laneAfterCheck with the reviewer's", () => {
    const only = roundBugs(round({ bugs: [], tester: tester() }));
    expect(only).toHaveLength(1);
    expect(laneAfterCheck("done", only.length, 1)).toBe("build");
    expect(laneAfterCheck("done", roundBugs(round({ bugs: [], tester: tester({ bullets: [] }) })).length, 1)).toBe("tryit");
  });
});
