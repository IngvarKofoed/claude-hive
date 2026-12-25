import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addCost, emptyCost, type Cost, type IssueJudgment, type IssueLevel, type SendBackPoint, type TokenCounts } from "@hive/shared";
import type { StatsEventRow, StatsIssueRow, StatsNoteRow, StatsSessionRow, StatsTurnRow } from "../db";
import type { TurnUsage } from "../sessions/types";
import { localDate, spendRoleOf, statsView, type StatsInput } from "./statsView";

// Weeks are the Mac's local time: pinned here, so the tests read the same anywhere. Copenhagen is UTC+1 in December.
let tz: string | undefined;
beforeAll(() => {
  tz = process.env.TZ;
  process.env.TZ = "Europe/Copenhagen";
});
afterAll(() => {
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});

const counts = (input: number, output: number): TokenCounts => ({ input, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output });
const usage = (input: number, output = 0, subagents: TurnUsage["subagents"] = []): TurnUsage => ({
  own: { "claude-opus-5-5": counts(input, output) },
  subagents,
});

// Thursday 17 Dec 2026, 11:00 in Copenhagen: this week's Monday is 14 Dec.
const NOW = new Date("2026-12-17T10:00:00Z");
const MON = "2026-12-14";

let n = 0;
/** A session on a card whose lane visits were recorded from 1 Nov, so turns were counted when it started. */
const session = (over: Partial<StatsSessionRow> = {}): StatsSessionRow => ({
  id: `s${++n}`, cardId: "c1", projectId: "p1", role: "reviewer", lane: "check", startedAt: "2026-12-15T09:00:00Z",
  firstVisitAt: "2026-11-01T09:00:00Z", ...over,
});
const turn = (s: StatsSessionRow, over: Partial<StatsTurnRow> = {}): StatsTurnRow => ({
  sessionId: s.id, startedAt: s.startedAt, endedAt: "2026-12-15T09:10:00Z", outcome: "report: done", label: null, usage: usage(100), testMs: 0,
  ...over,
});
const check = (data: Record<string, unknown>, over: Partial<StatsEventRow> = {}): StatsEventRow => ({
  cardId: "c1", projectId: "p1", type: "check", at: "2026-12-15T10:00:00Z",
  data: { round: 1, summary: "", bugs: [], smallBugs: [], ...data }, ...over,
});
const feedback = (data: Record<string, unknown>, over: Partial<StatsEventRow> = {}): StatsEventRow => ({
  cardId: "c1", projectId: "p1", type: "feedback", at: "2026-12-16T10:00:00Z", data: { text: "…", ...data }, ...over,
});
const judged = (level: IssueLevel): IssueJudgment => ({
  verdict: "spec-wrong", level, reason: "", recommendation: "", repeats: null, plain: null,
});
const issue = (over: Partial<StatsIssueRow> = {}): StatsIssueRow => ({
  id: `i${++n}`, foundIn: "check", where: "Design", problem: "A gap", guess: "Filled it", status: "open", judgment: null,
  answer: null, cardId: "c1", projectId: "p1", createdAt: "2026-12-15T10:00:00Z", ...over,
});
const note = (text: string, over: Partial<StatsNoteRow> = {}): StatsNoteRow => ({
  cardId: "c1", projectId: "p1", at: "2026-12-15T08:00:00Z", text, ...over,
});
const bullet = (result: "pass" | "fail" | "cant-verify", i = 1) => ({ n: i, text: `bullet ${i}`, result, evidence: "" });
const tester = (over: Record<string, unknown> = {}) => ({
  outcome: "checked", reason: "", summary: "", bullets: [], mockup: null, app: [], shared: [], issues: [], ...over,
});
const point = (kind: "bug" | "spec"): SendBackPoint => ({ what: `a ${kind}`, kind, why: "" });

function view(over: Partial<StatsInput>) {
  return statsView({
    projects: [{ id: "p1" }, { id: "p2" }], sessions: [], turns: [], events: [], issues: [], amendments: new Map(),
    notes: [], now: NOW, ...over,
  });
}
const cellOf = (v: ReturnType<typeof view>, week = MON, projectId = "p1") =>
  v.cells.find((c) => c.week === week && c.projectId === projectId)!;

describe("weeks", () => {
  it("puts a turn at Sunday 23:30 local in its week, and one at Monday 00:10 in the next", () => {
    const sunday = session({ startedAt: "2026-12-06T22:30:00Z" }); // Sun 6 Dec, 23:30 in Copenhagen
    const monday = session({ startedAt: "2026-12-06T23:10:00Z" }); // Mon 7 Dec, 00:10
    expect(localDate(sunday.startedAt)).toBe("2026-12-06");
    expect(localDate(monday.startedAt)).toBe("2026-12-07");
    const v = view({
      sessions: [sunday, monday],
      turns: [
        turn(sunday, { endedAt: "2026-12-06T22:40:00Z" }),
        turn(monday, { endedAt: "2026-12-06T23:20:00Z", usage: usage(7) }),
      ],
    });
    expect(cellOf(v, "2026-11-30").reviewer.cost.models["claude-opus-5-5"]!.input).toBe(100);
    expect(cellOf(v, "2026-12-07").reviewer.cost.models["claude-opus-5-5"]!.input).toBe(7);
  });

  it("runs newest first from the oldest cell's week to now's week, an empty week included", () => {
    const s = session({ startedAt: "2026-11-25T09:00:00Z" });
    const v = view({ sessions: [s], turns: [turn(s, { endedAt: "2026-11-25T09:05:00Z" })] });
    expect(v.weeks).toEqual(["2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23"]);
    expect(v.cells.map((c) => c.week)).toEqual(["2026-11-23"]);
  });

  it("is just this week with nothing recorded", () => {
    expect(view({}).weeks).toEqual([MON]);
    expect(view({}).cells).toEqual([]);
  });
});

describe("cost", () => {
  it("sums endedAt − startedAt over the turns", () => {
    const s = session();
    const v = view({
      sessions: [s],
      turns: [
        turn(s, { startedAt: "2026-12-15T09:00:00Z", endedAt: "2026-12-15T09:10:00Z" }),
        turn(s, { startedAt: "2026-12-15T10:00:00Z", endedAt: "2026-12-15T10:05:00Z" }),
      ],
    });
    expect(cellOf(v).reviewer.cost).toMatchObject({ turns: 2, ms: 15 * 60_000, timeMissing: 0, tokensMissing: 0 });
  });

  it("counts a turn with no usage in tokensMissing, and a cut-off turn in timeMissing with no time", () => {
    const s = session();
    const v = view({
      sessions: [s],
      turns: [
        turn(s, { usage: null }),
        turn(s, { outcome: "cut off", usage: null, endedAt: "2026-12-15T20:00:00Z" }),
      ],
    });
    expect(cellOf(v).reviewer.cost).toMatchObject({ turns: 2, ms: 10 * 60_000, timeMissing: 1, tokensMissing: 2 });
  });

  it("counts a session with no turn rows from before its card's first visit as one turn with nothing recorded", () => {
    const s = session({ startedAt: "2026-12-08T09:00:00Z", firstVisitAt: "2026-12-09T09:00:00Z" });
    const v = view({ sessions: [s] });
    expect(cellOf(v, "2026-12-07").reviewer.cost).toEqual({ turns: 1, ms: 0, timeMissing: 1, models: {}, tokensMissing: 1, testMs: 0, testMissing: 1 });
  });

  it("counts one on a card with no visits as nothing recorded too", () => {
    const v = view({ sessions: [session({ startedAt: "2026-12-08T09:00:00Z", firstVisitAt: null })] });
    expect(cellOf(v, "2026-12-07").reviewer.cost).toMatchObject({ turns: 1, timeMissing: 1, tokensMissing: 1 });
  });

  it("counts nothing for a later session with no turn rows, such as a tester whose app didn't come up", () => {
    // As the Tokens page has it: the session never ran a turn, so it cost nothing and nothing is missing.
    const failed = session({ role: "tester", startedAt: "2026-12-15T10:00:00Z" });
    const checked = session({ role: "tester", startedAt: "2026-12-16T10:00:00Z" });
    const v = view({
      sessions: [failed, checked],
      turns: [turn(checked, { startedAt: checked.startedAt, endedAt: "2026-12-16T10:05:00Z" })],
      events: [check({ tester: tester({ outcome: "app-failed" }) }), check({ tester: tester() })],
    });
    expect(cellOf(v).tester.cost).toMatchObject({ turns: 1, ms: 5 * 60_000, timeMissing: 0, tokensMissing: 0 });
    expect(cellOf(v).hive.cost).toMatchObject({ turns: 1, timeMissing: 0, tokensMissing: 0 });
    // Alone, it makes no cell at all.
    expect(view({ sessions: [failed] }).cells).toEqual([]);
  });

  it("leaves a running turn out, and doesn't count its session as unrecorded", () => {
    const s = session();
    const v = view({ sessions: [s], turns: [turn(s, { endedAt: null, outcome: null, usage: null })] });
    expect(v.cells).toEqual([]);
  });

  it("adds a turn's subagents' tokens into its models", () => {
    const s = session();
    const sub = { id: "t1", label: "Explore", type: "Explore", models: { "claude-sonnet-5-5": counts(5, 1) } };
    const v = view({ sessions: [s], turns: [turn(s, { usage: usage(10, 2, [sub]) })] });
    expect(cellOf(v).reviewer.cost.models).toEqual({ "claude-opus-5-5": counts(10, 2), "claude-sonnet-5-5": counts(5, 1) });
  });

  it("puts the seeder's Check sessions in inCheck as well as its cost", () => {
    const inCheck = session({ role: "seeder", lane: "check" });
    const inTryIt = session({ role: "seeder", lane: "tryit" });
    const v = view({ sessions: [inCheck, inTryIt], turns: [turn(inCheck, { usage: usage(3) }), turn(inTryIt, { usage: usage(4) })] });
    expect(cellOf(v).seeder.cost.models["claude-opus-5-5"]!.input).toBe(7);
    expect(cellOf(v).seeder.inCheck.models["claude-opus-5-5"]!.input).toBe(3);
    expect(cellOf(v).seeder.inCheck.turns).toBe(1);
  });

  it("counts every role's turns in the hive's spend, and the four roles each in their own", () => {
    const dev = session({ role: "developer", lane: "build" });
    const rev = session({ role: "reviewer" });
    const tst = session({ role: "tester" });
    const blind = session({ role: "spec-reviewer", lane: "spec" });
    const v = view({
      sessions: [dev, rev, tst, blind],
      turns: [turn(dev, { usage: usage(1000) }), turn(rev, { usage: usage(1) }), turn(tst, { usage: usage(2) }), turn(blind, { usage: usage(4) })],
    });
    const c = cellOf(v);
    expect(c.hive.cost.models["claude-opus-5-5"]!.input).toBe(1007);
    expect(c.hive.cost.turns).toBe(4);
    expect(c.reviewer.cost.models["claude-opus-5-5"]!.input).toBe(1);
    expect(c.tester.cost.models["claude-opus-5-5"]!.input).toBe(2);
    expect(c.specReview.cost.models["claude-opus-5-5"]!.input).toBe(4);
  });
});

describe("spendRoleOf", () => {
  // The labels as turnLabel stores them today, written out by hand: renaming one there still has to read the old rows.
  const cases: [string | null, string][] = [
    [null, "spec-writer"],
    ["Resumed after a restart", "spec-writer"],
    ["Spec keeper · batch", "spec-keeper"],
    ["Spec keeper · as built", "spec-keeper"],
    ["Spec keeper · blocked build", "spec-keeper"],
    ["Spec keeper · your answers", "spec-keeper"],
    ["Feedback reader · Send back", "feedback-reader"],
    ["Spec amender · Amendment 3", "spec-amender"],
    ["Review findings", "review-findings"],
  ];

  it("splits a spec writer's turns by their label, resumed after a restart or not", () => {
    for (const [label, key] of cases) {
      expect(spendRoleOf("spec-writer", label), String(label)).toBe(key);
      if (label && label !== "Resumed after a restart") {
        expect(spendRoleOf("spec-writer", `${label} · resumed after a restart`), label).toBe(key);
      }
    }
  });

  it("matches a rider's whole name only, and leaves any other label with the spec writer", () => {
    expect(spendRoleOf("spec-writer", "Spec keeper")).toBe("spec-keeper");
    expect(spendRoleOf("spec-writer", "Spec keepers · batch")).toBe("spec-writer");
    expect(spendRoleOf("spec-writer", "Review findings applied")).toBe("spec-writer");
    expect(spendRoleOf("spec-writer", "Something new")).toBe("spec-writer");
  });

  it("gives any other session its own role whatever the label, an unknown role included", () => {
    expect(spendRoleOf("developer", "Spec keeper · batch")).toBe("developer");
    expect(spendRoleOf("reviewer", "Review findings")).toBe("reviewer");
    expect(spendRoleOf("product-owner", "Resumed after a restart")).toBe("product-owner");
    expect(spendRoleOf("manager", null)).toBe("manager");
    expect(spendRoleOf("manager", "Spec amender · Amendment 1")).toBe("manager");
  });
});

describe("every role's cost", () => {
  const sumRoles = (roles: Record<string, Cost>) => Object.values(roles).reduce((a, b) => addCost(a, b), emptyCost());

  /** A mix of every kind of turn: riders, check roles, an unknown role, gaps and a session from before turns. */
  function mixed() {
    const writer = session({ role: "spec-writer", lane: "spec" });
    const dev = session({ role: "developer", lane: "build" });
    const rev = session({ role: "reviewer" });
    const tst = session({ role: "tester" });
    const seedCheck = session({ role: "seeder", lane: "check" });
    const seedTry = session({ role: "seeder", lane: "tryit" });
    const blind = session({ role: "spec-reviewer", lane: "spec" });
    const manager = session({ role: "manager", lane: "build" });
    const oldWriter = session({ role: "spec-writer", lane: "spec", startedAt: "2026-12-08T09:00:00Z", firstVisitAt: "2026-12-09T09:00:00Z" });
    const otherProject = session({ role: "developer", lane: "build", projectId: "p2", cardId: "c2" });
    return view({
      sessions: [writer, dev, rev, tst, seedCheck, seedTry, blind, manager, oldWriter, otherProject],
      turns: [
        turn(writer, { usage: usage(1) }),
        turn(writer, { label: "Resumed after a restart", usage: usage(2), outcome: "cut off" }),
        turn(writer, { label: "Spec keeper · batch", usage: usage(4) }),
        turn(writer, { label: "Spec keeper · as built · resumed after a restart", usage: null }),
        turn(writer, { label: "Feedback reader · Send back", usage: usage(8) }),
        turn(writer, { label: "Spec amender · Amendment 1", usage: usage(16) }),
        turn(writer, { label: "Review findings", usage: usage(32) }),
        turn(dev, { usage: usage(64, 5, [{ id: "t1", label: "Explore", type: "Explore", models: { "claude-sonnet-5-5": counts(3, 1) } }]) }),
        turn(rev, { usage: usage(128) }),
        turn(tst, { usage: null }),
        turn(seedCheck, { usage: usage(256) }),
        turn(seedTry, { usage: usage(512) }),
        turn(blind, { usage: usage(1024) }),
        turn(manager, { usage: usage(2048) }),
        turn(otherProject, { usage: usage(4096) }),
      ],
    });
  }

  it("carries each turn's cost under its row, and only rows with a cost", () => {
    const c = cellOf(mixed());
    const input = (key: string) => c.roles[key]!.models["claude-opus-5-5"]?.input ?? 0;
    expect(Object.keys(c.roles).sort()).toEqual([
      "developer", "feedback-reader", "manager", "review-findings", "reviewer", "seeder", "spec-amender", "spec-keeper",
      "spec-reviewer", "spec-writer", "tester",
    ]);
    expect(c.roles["spec-writer"]).toMatchObject({ turns: 2, timeMissing: 1, tokensMissing: 0 });
    expect(input("spec-writer")).toBe(3);
    expect(c.roles["spec-keeper"]).toMatchObject({ turns: 2, tokensMissing: 1 });
    expect(input("spec-keeper")).toBe(4);
    expect(input("feedback-reader")).toBe(8);
    expect(input("spec-amender")).toBe(16);
    expect(input("review-findings")).toBe(32);
    expect(c.roles.developer!.models).toEqual({ "claude-opus-5-5": counts(64, 5), "claude-sonnet-5-5": counts(3, 1) });
    expect(c.roles.seeder).toMatchObject({ turns: 2 });
    expect(input("seeder")).toBe(768);
    expect(input("manager")).toBe(2048);
    expect(c.roles.tester).toMatchObject({ turns: 1, tokensMissing: 1 });
    expect(c.roles["product-owner"]).toBeUndefined();
    expect(cellOf(mixed(), MON, "p2").roles).toEqual({ developer: expect.objectContaining({ turns: 1 }) });
  });

  it("counts a session from before turns were recorded as one unrecorded turn of its session's role", () => {
    const c = cellOf(mixed(), "2026-12-07");
    expect(c.roles).toEqual({ "spec-writer": { turns: 1, ms: 0, timeMissing: 1, models: {}, tokensMissing: 1, testMs: 0, testMissing: 1 } });
  });

  it("sums, in every cell, to the hive's spend field by field", () => {
    const v = mixed();
    expect(v.cells.length).toBe(3);
    for (const c of v.cells) expect(sumRoles(c.roles)).toEqual(c.hive.cost);
  });

  it("keeps each check role's own cost equal to its row", () => {
    for (const c of mixed().cells) {
      expect(c.reviewer.cost).toEqual(c.roles.reviewer ?? emptyCost());
      expect(c.tester.cost).toEqual(c.roles.tester ?? emptyCost());
      expect(c.seeder.cost).toEqual(c.roles.seeder ?? emptyCost());
      expect(c.specReview.cost).toEqual(c.roles["spec-reviewer"] ?? emptyCost());
    }
  });

  it("adds a running turn to no role", () => {
    const dev = session({ role: "developer", lane: "build" });
    const writer = session({ role: "spec-writer", lane: "spec" });
    const v = view({
      sessions: [dev, writer],
      turns: [turn(dev), turn(writer, { label: "Spec keeper · batch", endedAt: null, outcome: null, usage: null })],
    });
    expect(Object.keys(cellOf(v).roles)).toEqual(["developer"]);
  });
});

describe("the reviewer", () => {
  it("counts rounds, failed rounds only for its own bugs, bugs and small bugs", () => {
    const v = view({
      events: [
        check({ bugs: [{ where: "a", problem: "b" }, { where: "c", problem: "d" }], smallBugs: [{ where: "e", problem: "f" }] }),
        // The tester's failed bullet is a bug of the round, but not a failed round of the reviewer's.
        check({ bugs: [], tester: tester({ bullets: [bullet("fail")] }) }),
        check({ bugs: [] }),
      ],
    });
    expect(cellOf(v).reviewer).toMatchObject({ rounds: 3, failedRounds: 1, bugs: 2, smallBugs: 1, smallMissing: 0 });
  });

  it("counts a round stored without smallBugs as missing, adding no small bugs", () => {
    const old = check({});
    delete old.data.smallBugs;
    const v = view({ events: [old, check({ smallBugs: [{ where: "x", problem: "y" }] })] });
    expect(cellOf(v).reviewer).toMatchObject({ rounds: 2, smallBugs: 1, smallMissing: 1 });
  });
});

describe("the tester", () => {
  it("counts a round with no tester key, and one with tester null, as before the tester", () => {
    const v = view({ events: [check({}), check({ tester: null })] });
    expect(cellOf(v).tester.before).toBe(2);
    expect(Object.values(cellOf(v).tester.outcomes).every((x) => x === 0)).toBe(true);
  });

  it("counts outcomes per round, and the bullets of the rounds it checked by result", () => {
    const v = view({
      events: [
        check({ tester: tester({ bullets: [bullet("pass", 1), bullet("fail", 2), bullet("cant-verify", 3), bullet("pass", 4)] }) }),
        check({ tester: tester({ outcome: "no-page" }) }),
        check({ tester: tester({ outcome: "no-page" }) }),
        check({ tester: tester({ outcome: "setup-failed" }) }),
        check({ tester: tester({ outcome: "nothing-to-check" }) }),
      ],
    });
    const t = cellOf(v).tester;
    expect(t.outcomes).toEqual({ checked: 1, "no-page": 2, "setup-failed": 1, "app-failed": 0, "didnt-finish": 0, "nothing-to-check": 1 });
    expect(t).toMatchObject({ passed: 2, failed: 1, cantVerify: 1, before: 0 });
  });

  it("doesn't count an app-failed round's bullets as the tester's", () => {
    const v = view({
      events: [check({ bugs: [], tester: tester({ outcome: "app-failed", bullets: [bullet("cant-verify"), bullet("fail", 2)] }) })],
    });
    expect(cellOf(v).tester).toMatchObject({ failed: 0, cantVerify: 0, passed: 0 });
    expect(cellOf(v).tester.outcomes["app-failed"]).toBe(1);
  });
});

describe("Check's spec issues", () => {
  const reported = { where: "Design", problem: "The bullet can't be carried out", guess: "Checked the nearest thing" };

  it("gives an issue matching its card's tester report to the tester, and one matching only another card's to the reviewer", () => {
    const v = view({
      events: [check({ tester: tester({ issues: [reported] }) }, { cardId: "c1" })],
      issues: [issue({ ...reported, cardId: "c1" }), issue({ ...reported, cardId: "c2" }), issue({ cardId: "c1" })],
    });
    expect(cellOf(v).tester.issues).toEqual({ minor: 0, signoff: 0, severe: 0, notJudged: 1 });
    expect(cellOf(v).reviewer.issues).toEqual({ minor: 0, signoff: 0, severe: 0, notJudged: 2 });
  });

  it("splits by the keeper's level, an unjudged issue counting as not judged", () => {
    const v = view({
      issues: [
        issue({ judgment: judged("minor") }),
        issue({ judgment: judged("minor") }),
        issue({ judgment: judged("changes-signoff") }),
        issue({ judgment: judged("severe") }),
        issue({ judgment: null, status: "settled" }),
      ],
    });
    expect(cellOf(v).reviewer.issues).toEqual({ minor: 2, signoff: 1, severe: 1, notJudged: 1 });
  });

  it("puts an issue in the week it was found", () => {
    const v = view({ issues: [issue({ createdAt: "2026-12-01T10:00:00Z" })] });
    expect(cellOf(v, "2026-11-30").reviewer.issues.notJudged).toBe(1);
  });
});

describe("the blind review", () => {
  it("counts its sessions as reviews, and adds the notes' fixes and decisions", () => {
    const a = session({ role: "spec-reviewer", lane: "spec" });
    const b = session({ role: "spec-reviewer", lane: "spec" });
    const v = view({
      sessions: [a, b],
      turns: [turn(a), turn(b)],
      notes: [
        note("The review found 2 fixes and 1 decision. The spec writer is applying them."),
        note("The review found nothing to change. You can sign off."),
        note("The review found nothing to change."),
      ],
    });
    expect(cellOf(v).specReview).toMatchObject({ reviews: 2, fixes: 2, decisions: 1, nothing: 2 });
  });

  it("counts a review with no turn rows too, its cost unrecorded only from before the card's first visit", () => {
    const early = session({ role: "spec-reviewer", lane: "spec", firstVisitAt: "2026-12-16T09:00:00Z" });
    const later = session({ role: "spec-reviewer", lane: "spec" });
    expect(cellOf(view({ sessions: [early] })).specReview).toMatchObject({ reviews: 1, cost: { turns: 1, tokensMissing: 1 } });
    expect(cellOf(view({ sessions: [later] })).specReview).toMatchObject({ reviews: 1, cost: { turns: 0, tokensMissing: 0 } });
  });
});

describe("Found in Try it", () => {
  it("counts a read reading's bug points, and the Send back as read", () => {
    const v = view({ events: [feedback({ reading: { reason: "…", points: [point("bug"), point("bug"), point("spec")] } })] });
    expect(cellOf(v).missed).toEqual({ sendBacks: 1, read: 1, bugs: 2 });
  });

  it("reads an older row's amendment points when its reading wasn't recorded", () => {
    const v = view({
      events: [feedback({ amendment: "a1" })],
      amendments: new Map([["a1", [point("bug"), point("spec")]]]),
    });
    expect(cellOf(v).missed).toEqual({ sendBacks: 1, read: 1, bugs: 1 });
  });

  it("doesn't count a Send back you routed yourself, or an older one with no amendment, as read", () => {
    const v = view({
      events: [
        feedback({ reading: null }),
        feedback({}),
        feedback({ amendment: "gone" }),
        feedback({ reading: null, amendment: "a1" }),
      ],
      amendments: new Map([["a1", [point("bug")]]]),
    });
    expect(cellOf(v).missed).toEqual({ sendBacks: 4, read: 0, bugs: 0 });
  });
});

describe("time in tests", () => {
  it("gives a role's cost the turn's test time, or a missing one when it's null", () => {
    const dev = session({ role: "developer", lane: "build" });
    const v = view({
      sessions: [dev],
      turns: [turn(dev, { testMs: 1200 }), turn(dev, { testMs: null, startedAt: "2026-12-15T09:20:00Z", endedAt: "2026-12-15T09:30:00Z" })],
    });
    expect(cellOf(v).roles.developer).toMatchObject({ turns: 2, testMs: 1200, testMissing: 1 });
    expect(cellOf(v).hive.cost).toMatchObject({ testMs: 1200, testMissing: 1 });
  });

  it("puts Ship's runs in the cell of their project and week, in no role", () => {
    const ship = (at: string, ms: number): StatsEventRow =>
      ({ cardId: "c1", projectId: "p1", type: "ship-tests", at, data: { ms, result: "passed", command: "npm test" } });
    const v = view({ events: [ship("2026-12-15T10:00:00Z", 60_000), ship("2026-12-16T10:00:00Z", 30_000), ship("2026-12-08T10:00:00Z", 5)] });
    expect(cellOf(v).shipTests).toEqual({ runs: 2, ms: 90_000 });
    expect(cellOf(v, "2026-12-07").shipTests).toEqual({ runs: 1, ms: 5 });
    expect(cellOf(v).roles).toEqual({});
    expect(cellOf(v).hive.cost.turns).toBe(0);
  });
});

describe("starts and cells", () => {
  it("gives the local date of each first, or null for none", () => {
    expect(view({}).starts).toEqual({ tokens: null, tester: null, smallBugs: null, seeder: null, tests: null });
    const old = session({ startedAt: "2026-11-20T09:00:00Z" });
    const counted = session({ startedAt: "2026-11-26T23:30:00Z" }); // 27 Nov, 00:30 in Copenhagen
    const seeder = session({ role: "seeder", startedAt: "2026-12-04T08:00:00Z" });
    const noSmall = check({ tester: tester() }, { at: "2026-12-02T09:00:00Z" });
    delete noSmall.data.smallBugs;
    const v = view({
      sessions: [old, counted, seeder],
      turns: [
        turn(old, { usage: null, testMs: null, endedAt: "2026-11-20T09:05:00Z" }),
        turn(counted, { endedAt: "2026-11-26T23:40:00Z" }),
      ],
      events: [check({}, { at: "2026-11-28T09:00:00Z" }), noSmall, check({ tester: tester() }, { at: "2026-12-05T09:00:00Z" })],
    });
    expect(v.starts).toEqual({
      tokens: "2026-11-27", tester: "2026-12-02", smallBugs: "2026-11-28", seeder: "2026-12-04", tests: "2026-11-27",
    });
  });

  it("gives no cells to a project no longer on the hive", () => {
    const gone = session({ projectId: "gone" });
    const v = view({
      sessions: [gone],
      turns: [turn(gone)],
      events: [check({}, { projectId: "gone" }), feedback({}, { projectId: "gone" })],
      issues: [issue({ projectId: "gone" })],
      notes: [note("The review found nothing to change.", { projectId: "gone" })],
    });
    expect(v.cells).toEqual([]);
  });

  it("orders cells newest week first, then by the projects' order", () => {
    const a = session({ projectId: "p2" });
    const b = session({ projectId: "p1" });
    const c = session({ projectId: "p1", startedAt: "2026-12-08T09:00:00Z" });
    const v = view({ sessions: [a, b, c], turns: [turn(a), turn(b), turn(c, { endedAt: "2026-12-08T09:01:00Z" })] });
    expect(v.cells.map((x) => [x.week, x.projectId])).toEqual([[MON, "p1"], [MON, "p2"], ["2026-12-07", "p1"]]);
  });

  it("makes no cell for a session whose turns all fall in another week", () => {
    const s = session({ role: "developer", startedAt: "2026-12-08T09:00:00Z" });
    const v = view({ sessions: [s], turns: [turn(s, { startedAt: "2026-12-15T09:00:00Z", endedAt: "2026-12-15T09:01:00Z" })] });
    expect(v.cells.map((x) => x.week)).toEqual([MON]);
  });
});
