import { describe, expect, it } from "vitest";
import type { ChatItem, Lane, MockupInfo, SpecIssue, VisitEntry } from "@hive/shared";
import type { SessionRow, TurnRow, VisitRow } from "../db";
import { feedbackReading } from "./feedbackReading";
import { specReadsNeeded, visitHistory, type HistoryEvent, type VisitHistoryInput } from "./visits";

// Times are minutes on 30 Nov 2026, so a test reads as a timeline.
const t = (minute: number) => new Date(Date.UTC(2026, 10, 30, 8, 0) + minute * 60_000).toISOString();

let visitIds = 0;
function visit(lane: Lane, n: number, from: number, to: number | null, amendmentId: string | null = null): VisitRow {
  return {
    id: `v${++visitIds}-${lane}-${n}`, cardId: "c1", lane, n, enteredAt: t(from), leftAt: to === null ? null : t(to),
    amendmentId, outcome: null,
  };
}

function session(id: string, lane: Lane, role: string, at: number, label: string | null = null): SessionRow {
  return {
    id, cardId: "c1", lane, role, kind: "work", startedAt: t(at), turnRunning: false, existsYet: true,
    lastMessage: null, cwd: null, label, retryOnLift: null, backNote: null,
  };
}

function turn(sessionId: string, n: number, at: number, visitId: string | null, label: string | null = null): TurnRow {
  return {
    id: `${sessionId}-t${n}`, sessionId, n, startedAt: t(at), endedAt: t(at + 1), origin: "hive", label,
    outcome: "ended", visitId, usage: null,
  };
}

let chatIds = 0;
const say = (at: number, text: string, from: "hive" | "planner" | "developer" | "reviewer" | "you" = "hive"): ChatItem =>
  ({ kind: "message", id: `m${++chatIds}`, at: t(at), from, text });
const fail = (at: number, message: string): ChatItem =>
  ({ kind: "error", id: `e${++chatIds}`, at: t(at), message, actions: ["retry", "back-to-spec"] });
const event = (type: string, at: number, data: any): HistoryEvent => ({ type, at: t(at), data });

const plan = { steps: [], chunks: [], tests: [] };
const build = (summary: string) => ({ summary, departures: [], files: [], issues: [], decisions: [] });
const check = (round: number, bugs: { where: string; problem: string }[]) => ({ round, summary: `round ${round}`, bugs, issues: [] });
const landed = { commit: "abc1234def", subject: "Export CSV", base: "origin/main", remote: true, checkout: "updated" };

function input(over: Partial<Omit<VisitHistoryInput, "card">> & { card?: Partial<VisitHistoryInput["card"]> } = {}): VisitHistoryInput {
  return {
    mockup: null,
    hasWorktree: true,
    visits: [],
    sessions: [],
    turns: [],
    amendments: [],
    issues: [],
    chats: {},
    events: [],
    ...over,
    card: {
      lane: "build", ideaTitle: "Export CSV", ideaText: "Two sentences.", brief: null,
      specPath: "docs/specs/2026-11-30-export-csv.md", landed: null, buildFiles: null, ...over.card,
    },
  };
}

const byLane = (visits: VisitEntry[], lane: Lane, n: number | null = 1) => visits.find((v) => v.lane === lane && v.n === n)!;

describe("visitHistory: matching rows to visits", () => {
  it("puts a row in the latest visit to its lane that entered at or before it", () => {
    const visits = [
      visit("ideas", 1, 0, 10), visit("refine", 1, 10, 20), visit("spec", 1, 20, 30), visit("plan", 1, 30, 40),
      visit("build", 1, 40, null),
    ];
    const { visits: out } = visitHistory(input({
      card: { lane: "build" },
      visits,
      // The project chat's copy keeps the chat's own older times; sign-off's note is written after the move to Plan.
      chats: {
        ideas: [say(-30, "From the chat")],
        spec: [say(25, "Spec written"), say(30, "Signed off by itself: the review asked you nothing.")],
        plan: [say(39, "Planning")],
      },
      // The plan's row is written after the card moves to Build.
      events: [event("plan", 40, plan), event("setup", 5, { status: "done" })],
    }));
    expect(out.map((v) => v.lane)).toEqual(["ideas", "refine", "spec", "plan", "build"]);
    expect(byLane(out, "ideas").chat.map((c) => c.kind === "message" && c.text)).toEqual(["From the chat"]);
    expect(byLane(out, "spec").chat).toHaveLength(2);
    expect(byLane(out, "plan").artifact).toEqual({ lane: "plan", plans: [plan] });
    expect(byLane(out, "build").artifact).toBeNull();
    // Setup rows belong to no visit.
    expect(out.flatMap((v) => v.chat)).toHaveLength(4);
  });

  it("sends judged rows by kind: blocking to Build, the rest to Check, send-back to Try it", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("build", 1, 10, 20), visit("check", 1, 20, 30), visit("tryit", 1, 30, null)];
    const issues: SpecIssue[] = [
      { id: "i1", foundIn: "build", where: "Design", problem: "No column", guess: "Added one", status: "open", judgment: null, answer: null },
      { id: "i2", foundIn: "check", where: "Outcome", problem: "Order", guess: "Oldest first", status: "open", judgment: null, answer: null },
    ];
    const judgment = (issueId: string) => ({ issueId, verdict: "spec-wrong", level: "minor", reason: "Fine as built", recommendation: "", repeats: null, plain: null });
    const { visits: out } = visitHistory(input({
      card: { lane: "tryit" },
      visits,
      issues,
      events: [
        event("judged", 15, { kind: "blocking", judgments: [judgment("i1")] }),
        event("judged", 25, { kind: "batch", judgments: [judgment("i2")] }),
        event("judged", 26, { kind: "as-built", judgments: [] }),
        event("judged", 27, { kind: "answers", judgments: [] }),
        event("judged", 35, { kind: "send-back", judgments: [] }),
      ],
    }));
    expect(byLane(out, "build").artifact).toEqual({
      lane: "build", rounds: [], files: null,
      blocking: [{ issueId: "i1", where: "Design", problem: "No column", verdict: "spec-wrong", level: "minor", reason: "Fine as built" }],
    });
    expect(byLane(out, "check").artifact).toMatchObject({ lane: "check", rounds: [], judged: [{ issueId: "i2", where: "Outcome", problem: "Order" }] });
    // A send-back reading is Try it's, but Try it shows only your feedback and acceptance.
    expect(byLane(out, "tryit").artifact).toBeNull();
  });

  it("gives each visit the sessions whose turns started in it, split by ride, with their turn numbers", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("spec", 1, 5, 20), visit("plan", 1, 20, 30), visit("check", 1, 30, null)];
    const [, spec, , checkV] = visits;
    const { visits: out } = visitHistory(input({
      card: { lane: "check" },
      visits,
      sessions: [session("writer", "spec", "spec-writer", 5), session("reviewer", "check", "reviewer", 30, "round 1")],
      turns: [
        turn("writer", 1, 6, spec!.id), turn("writer", 2, 10, spec!.id, "Review findings"),
        turn("reviewer", 1, 31, checkV!.id),
        turn("writer", 3, 35, checkV!.id, "Spec keeper · batch"), turn("writer", 4, 36, checkV!.id, "Spec keeper · batch · resumed after a restart"),
      ],
    }));
    expect(byLane(out, "spec").sessions).toEqual([
      { sessionId: "writer", role: "spec-writer", lane: "spec", sessionLabel: null, ride: null, firstTurn: 1, lastTurn: 2 },
    ]);
    expect(byLane(out, "check").sessions).toEqual([
      { sessionId: "reviewer", role: "reviewer", lane: "check", sessionLabel: "round 1", ride: null, firstTurn: 1, lastTurn: 1 },
      { sessionId: "writer", role: "spec-writer", lane: "spec", sessionLabel: null, ride: "Spec keeper · batch", firstTurn: 3, lastTurn: 4 },
    ]);
    expect(byLane(out, "plan").sessions).toEqual([]);
    expect(out.map((v) => v.current)).toEqual([false, false, false, true]);
  });
});

describe("visitHistory: older cards", () => {
  it("lists unrecorded entries for the lanes before a backfilled first visit, then the visit since recording", () => {
    const checkV = visit("check", 1, 100, 120);
    const { visits: out } = visitHistory(input({
      card: { lane: "build" },
      visits: [checkV, visit("build", 1, 120, null)],
    }));
    expect(out.map((v) => [v.lane, v.id, v.times.kind])).toEqual([
      ["ideas", "before-ideas", "unrecorded"],
      ["refine", "before-refine", "unrecorded"],
      ["spec", "before-spec", "unrecorded"],
      ["plan", "before-plan", "unrecorded"],
      ["build", "before-build", "unrecorded"],
      ["check", checkV.id, "since-recording"],
      ["build", expect.any(String), "recorded"],
    ]);
    expect(out[0]!.artifact).toEqual({ lane: "ideas", title: "Export CSV", text: "Two sentences." });
    expect(out.slice(0, 5).every((v) => v.n === null && v.amendment === null && v.cause === null)).toBe(true);
    // Check → Build is a send-back between visits with times.
    expect(out[6]!.cause).toMatchObject({ from: "check", kind: "other" });
  });

  it("keeps Mockup among the unrecorded lanes when the card has a mockup", () => {
    const mockup: MockupInfo = { folder: "docs/mockups/x", current: null, kept: true, files: ["index.html"] };
    const { visits: out } = visitHistory(input({ mockup, visits: [visit("spec", 1, 100, null)], card: { lane: "spec" } }));
    expect(out.map((v) => v.lane)).toEqual(["ideas", "refine", "mockup", "spec"]);
    expect(out[2]!.artifact).toEqual({ lane: "mockup", mockup, hasWorktree: true });
  });

  it("puts rows older than the backfill in the unrecorded entries, except in the backfilled lane", () => {
    const checkV = visit("check", 1, 100, 120);
    const buildV = visit("build", 1, 120, null);
    const { visits: out } = visitHistory(input({
      card: { lane: "build" },
      visits: [checkV, buildV],
      chats: {
        build: [say(10, "Built before recording"), say(121, "Building again")],
        check: [say(50, "Round 1 before recording"), say(110, "Round 2")],
        // A later lane with rows no visit claims gets an unrecorded entry too.
        tryit: [say(60, "Stray Try it line")],
      },
      events: [event("build", 11, build("first build")), event("check", 51, check(1, []))],
    }));
    const before = (lane: Lane) => out.find((v) => v.id === `before-${lane}`)!;
    expect(before("build").chat.map((c) => c.kind === "message" && c.text)).toEqual(["Built before recording"]);
    expect(before("build").artifact).toMatchObject({ lane: "build", rounds: [{ summary: "first build" }] });
    expect(out.find((v) => v.id === checkV.id)!.chat).toHaveLength(2);
    expect(out.find((v) => v.id === buildV.id)!.chat).toHaveLength(1);
    expect(out.map((v) => v.id)).toEqual([
      "before-ideas", "before-refine", "before-spec", "before-plan", "before-build", "before-tryit", checkV.id, buildV.id,
    ]);
  });

  it("lists a card with no visits in board order, its current lane last and current", () => {
    const { visits: out } = visitHistory(input({ card: { lane: "done", landed }, events: [event("landed", 300, landed)] }));
    expect(out.map((v) => v.lane)).toEqual(["ideas", "refine", "spec", "plan", "build", "check", "tryit", "ship", "done"]);
    expect(out.map((v) => v.current)).toEqual([false, false, false, false, false, false, false, false, true]);
    expect(out.every((v) => v.times.kind === "unrecorded")).toBe(true);
    expect(out.at(-1)!.artifact).toEqual({ lane: "done", landed: { ...landed, at: t(300) } });
  });

  it("gives an unrecorded entry its lane's turns with no visit, and sessions from before turns were recorded", () => {
    const planV = visit("plan", 1, 100, null);
    const { visits: out } = visitHistory(input({
      card: { lane: "plan" },
      visits: [planV],
      sessions: [
        session("po", "refine", "product-owner", 1),
        session("writer", "spec", "spec-writer", 20),
        session("reviewer", "spec", "spec-reviewer", 30, "review 1"),
        session("planner", "plan", "planner", 90),
      ],
      turns: [
        turn("writer", 1, 21, null), turn("writer", 2, 25, null),
        turn("planner", 1, 91, null), turn("planner", 2, 101, planV.id),
      ],
    }));
    const before = (lane: Lane) => out.find((v) => v.id === `before-${lane}`)!;
    expect(before("refine").sessions).toEqual([
      { sessionId: "po", role: "product-owner", lane: "refine", sessionLabel: null, ride: null, firstTurn: null, lastTurn: null },
    ]);
    expect(before("spec").sessions.map((s) => [s.sessionId, s.firstTurn, s.lastTurn])).toEqual([["reviewer", null, null], ["writer", 1, 2]]);
    // The backfilled lane's turns from before recording go to the backfilled visit.
    expect(out.find((v) => v.id === planV.id)!.sessions.map((s) => [s.sessionId, s.firstTurn, s.lastTurn])).toEqual([["planner", 1, 2]]);
  });
});

describe("visitHistory: what sent a visit back", () => {
  it("gives no cause on a forward move", () => {
    const { visits: out } = visitHistory(input({
      card: { lane: "check" },
      visits: [visit("ideas", 1, 0, 5), visit("plan", 1, 5, 10), visit("build", 1, 10, 20), visit("check", 1, 20, null)],
    }));
    expect(out.every((v) => v.cause === null)).toBe(true);
  });

  it("reads bugs from the earlier Check's last round", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("build", 1, 10, 20), visit("check", 1, 20, 30), visit("build", 2, 30, null)];
    const bugs = [{ where: "src/a.ts:3", problem: "Off by one" }];
    const { visits: out } = visitHistory(input({ visits, events: [event("check", 29, check(1, bugs))] }));
    expect(byLane(out, "build", 2).cause).toEqual({
      from: "check", kind: "bugs", short: "From Check: 1 bug", detail: { round: 1, bugs },
    });
  });

  it("reads a passed round followed by keeper fixes as 'other', with the earlier visit's last chat line", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("check", 1, 20, 30), visit("build", 1, 30, null)];
    const line = say(29, "The spec keeper judged 2 issues: 1 code fix.");
    const { visits: out } = visitHistory(input({
      visits, chats: { check: [say(25, "Round 1 passed"), line] }, events: [event("check", 24, check(1, []))],
    }));
    expect(byLane(out, "build").cause).toEqual({ from: "check", kind: "other", short: "From Check", detail: { line } });
  });

  it("reads Back to Spec from a blocked plan as 'other', with the planner's error line", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("spec", 1, 5, 10), visit("plan", 1, 10, 20), visit("spec", 2, 20, null)];
    const error = fail(19, "The planner is blocked: the spec doesn't say where settings live.");
    const { visits: out } = visitHistory(input({ card: { lane: "spec" }, visits, chats: { plan: [error] } }));
    expect(byLane(out, "spec", 2).cause).toEqual({ from: "plan", kind: "other", short: "From Plan", detail: { line: error } });
  });

  it("reads your Try it feedback, with the amendment it opened", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("tryit", 1, 10, 20), visit("spec", 2, 20, null, "a1")];
    const amendment = { id: "a1", n: 1, words: "Make it 32", points: [{ what: "32", kind: "spec" as const, why: "limit" }], summary: null, signedOff: null, reviewed: false, takenOver: false };
    const { visits: out } = visitHistory(input({
      card: { lane: "spec" }, visits, amendments: [amendment], events: [event("feedback", 15, { text: "Make it 32", amendment: "a1" })],
    }));
    const { id: _id, ...info } = amendment;
    expect(byLane(out, "spec", 2)).toMatchObject({
      amendment: 1,
      cause: { from: "tryit", kind: "feedback", short: "From Try it: your feedback", detail: { words: "Make it 32", amendment: info } },
    });
  });

  it("reads a feedback row with a reading as one without, and the reader calls old rows not recorded", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("tryit", 1, 10, 20), visit("spec", 2, 20, null, "a1")];
    const amendment = { id: "a1", n: 1, words: "Make it 32", points: [{ what: "32", kind: "spec" as const, why: "limit" }], summary: null, signedOff: null, reviewed: false, takenOver: false };
    const plain = { text: "Make it 32", amendment: "a1" };
    const withReading = { ...plain, reading: { reason: "A change.", points: amendment.points } };
    const run = (data: Record<string, unknown>) =>
      visitHistory(input({ card: { lane: "spec" }, visits, amendments: [amendment], events: [event("feedback", 15, data)] })).visits;
    expect(run(withReading)).toEqual(run(plain));
    expect(feedbackReading({ text: "Make it bigger." })).toEqual({ kind: "not-recorded" });
    expect(feedbackReading(plain)).toEqual({ kind: "not-recorded" });
    expect(feedbackReading(withReading)).toMatchObject({ kind: "read" });
  });

  it("counts Ship → Try it as a send-back", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("tryit", 1, 10, 20), visit("ship", 1, 20, 30), visit("tryit", 2, 30, null)];
    const line = say(29, "Back to Try it.");
    const { visits: out } = visitHistory(input({ card: { lane: "tryit" }, visits, chats: { ship: [line] } }));
    expect(byLane(out, "tryit", 2).cause).toEqual({ from: "ship", kind: "other", short: "From Ship", detail: { line } });
  });

  it("never gives or gets a cause from an unrecorded entry", () => {
    const { visits: out } = visitHistory(input({
      card: { lane: "refine" },
      // Backfilled in Spec, then the card went... a later Refine visit stays the first with a cause.
      visits: [visit("spec", 1, 100, 110), visit("refine", 1, 110, null)],
      chats: { check: [say(5, "An old Check round")] },
    }));
    expect(out.filter((v) => v.times.kind === "unrecorded").every((v) => v.cause === null)).toBe(true);
    expect(byLane(out, "refine", 1).cause).toMatchObject({ from: "spec", kind: "other" });
  });
});

describe("visitHistory: what each visit produced", () => {
  it("shows Refine's last brief, or the card's brief when it has no brief rows", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("refine", 1, 5, null)];
    const brief = (title: string) => ({ title, problem: "", whoItsFor: "", whatDoneLooksLike: [], outOfScope: [], openPoints: [] });
    const withRows = visitHistory(input({
      card: { lane: "refine", brief: brief("card") }, visits, events: [event("brief", 6, brief("first")), event("brief", 7, brief("second"))],
    }));
    expect(byLane(withRows.visits, "refine").artifact).toEqual({ lane: "refine", brief: brief("second") });
    const withoutRows = visitHistory(input({ card: { lane: "refine", brief: brief("card") }, visits }));
    expect(byLane(withoutRows.visits, "refine").artifact).toEqual({ lane: "refine", brief: brief("card") });
  });

  it("gives the files changed only to the card's newest build round", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("build", 1, 10, 20), visit("check", 1, 20, 30), visit("build", 2, 30, 40), visit("check", 2, 40, null)];
    const files = [{ path: "src/a.ts", added: 3, removed: 1 }];
    const { visits: out } = visitHistory(input({
      card: { lane: "check", buildFiles: files }, visits,
      events: [event("build", 19, build("one")), event("check", 29, check(1, [{ where: "a", problem: "b" }])), event("build", 39, build("two"))],
    }));
    expect(byLane(out, "build", 1).artifact).toMatchObject({ rounds: [{ summary: "one" }], files: null });
    expect(byLane(out, "build", 2).artifact).toMatchObject({ rounds: [{ summary: "two" }], files });
    expect(byLane(out, "check", 1).artifact).toMatchObject({ rounds: [{ round: 1 }] });
    expect(byLane(out, "check", 2).artifact).toBeNull();
  });

  it("shows Try it's feedback with its amendment, and the acceptance", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("tryit", 1, 10, 20), visit("build", 2, 20, 30), visit("tryit", 2, 30, 40), visit("ship", 1, 40, null)];
    const amendment = { id: "a1", n: 1, words: "32", points: [], summary: "Limit 32", signedOff: "auto" as const, reviewed: false, takenOver: false };
    const { visits: out } = visitHistory(input({
      card: { lane: "ship" }, visits, amendments: [amendment],
      events: [event("feedback", 15, { text: "It crashes" }), event("feedback", 16, { text: "32", amendment: "a1" }), event("accept", 39, {})],
    }));
    const { id: _id, ...info } = amendment;
    expect(byLane(out, "tryit", 1).artifact).toEqual({
      lane: "tryit", feedback: [{ text: "It crashes", amendment: null }, { text: "32", amendment: info }], accepted: false,
    });
    expect(byLane(out, "tryit", 2).artifact).toEqual({ lane: "tryit", feedback: [], accepted: true });
  });

  it("gives Ship and Done the landed commit with its time", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("ship", 1, 10, 20), visit("done", 1, 20, null)];
    const { visits: out } = visitHistory(input({
      card: { lane: "done", landed }, visits, events: [event("landed", 20, landed)],
    }));
    expect(byLane(out, "ship").artifact).toEqual({ lane: "ship", landed: { ...landed, at: t(20) } });
    expect(byLane(out, "done").artifact).toEqual({ lane: "done", landed: { ...landed, at: t(20) } });
  });

  it("shows a Spec visit's copy, or what git read, or that it's gone; the open visit shows nothing yet", () => {
    const visits = [visit("ideas", 1, 0, 5), visit("spec", 1, 5, 10), visit("plan", 1, 10, 12), visit("spec", 2, 12, 20), visit("plan", 2, 20, 22), visit("spec", 3, 22, null)];
    const base = input({
      card: { lane: "spec" }, visits, events: [event("spec", 10, { path: "docs/specs/x.md", text: "signed" })],
    });
    expect(specReadsNeeded(base)).toEqual([{
      entryId: visits[3]!.id, before: t(20), branch: null, path: "docs/specs/2026-11-30-export-csv.md",
    }]);
    const read = visitHistory(base, new Map([[visits[3]!.id, { commit: "9c41e0b77", at: "2026-11-30T08:19:00+00:00", text: "from git" }]]));
    expect(byLane(read.visits, "spec", 1).artifact).toEqual({
      lane: "spec", spec: { source: "copy", path: "docs/specs/x.md", text: "signed", at: t(10), commit: null },
    });
    expect(byLane(read.visits, "spec", 2).artifact).toEqual({
      lane: "spec", spec: { source: "git", path: "docs/specs/2026-11-30-export-csv.md", text: "from git", at: "2026-11-30T08:19:00+00:00", commit: "9c41e0b77" },
    });
    expect(byLane(read.visits, "spec", 3).artifact).toBeNull();
    const gone = visitHistory(base);
    expect(byLane(gone.visits, "spec", 2).artifact).toEqual({
      lane: "spec", spec: { source: "gone", path: "docs/specs/2026-11-30-export-csv.md", text: null, at: null, commit: null },
    });
  });

  it("says a landed card's Spec with no copy is gone, even with a git read from before it landed", () => {
    const planV = visit("plan", 1, 100, 200);
    const doneV = visit("done", 1, 200, null);
    const read = new Map([["before-spec", { commit: "9c41e0b77", at: "2026-11-28T16:12:00+01:00", text: "from git" }]]);
    const { visits: out } = visitHistory(input({ card: { lane: "done", landed }, visits: [planV, doneV] }), read);
    expect(out.find((v) => v.id === "before-spec")!.artifact).toEqual({
      lane: "spec", spec: { source: "gone", path: "docs/specs/2026-11-30-export-csv.md", text: null, at: null, commit: null },
    });
  });

  it("reads an unrecorded Spec entry at the first recorded visit's start", () => {
    const planV = visit("plan", 1, 100, null);
    expect(specReadsNeeded(input({ card: { lane: "plan", branch: "hive/x" }, visits: [planV] }))).toEqual([{
      entryId: "before-spec", before: t(100), branch: "hive/x", path: "docs/specs/2026-11-30-export-csv.md",
    }]);
    expect(specReadsNeeded(input({ card: { lane: "plan", specPath: null }, visits: [planV] }))).toEqual([]);
  });
});

// docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, History
describe("visitHistory: a card's earlier start, before a Park", () => {
  const parkedMockup: MockupInfo = {
    folder: "docs/mockups/export-csv-c1", current: { kind: "pages", page: "docs/mockups/export-csv-c1/index.html" }, kept: null,
    files: ["index.html"],
  };
  const park = (at: number, data: Partial<{ lane: Lane; branch: string; specPath: string | null; mockup: MockupInfo | null }> = {}) => ({
    at: t(at),
    data: { lane: "plan" as Lane, branch: "hive/export-csv-c1", specPath: "docs/specs/2026-11-30-export-csv.md", mockup: null, ...data },
  });
  // Started, through Mockup and Spec into Plan, parked at 40, then started again at 50.
  const earlier = () => [
    visit("ideas", 1, 0, 10), visit("refine", 1, 10, 15), visit("mockup", 1, 15, 20), visit("spec", 1, 20, 30),
    visit("plan", 1, 30, 40), visit("ideas", 2, 40, 50), visit("refine", 2, 50, null),
  ];

  it("asks to read an earlier Spec visit from its Park's branch and path, even with no spec of its own now", () => {
    const visits = earlier();
    const base = input({ card: { lane: "refine", specPath: null, branch: "hive/export-csv-c1-2" }, visits, parks: [park(40)] });
    expect(specReadsNeeded(base)).toEqual([{
      entryId: visits[3]!.id, before: t(30), branch: "hive/export-csv-c1", path: "docs/specs/2026-11-30-export-csv.md",
    }]);
    const read = new Map([[visits[3]!.id, { commit: "9c41e0b77", at: t(29), text: "from the old branch" }]]);
    const { visits: out } = visitHistory(base, read);
    expect(byLane(out, "spec").artifact).toEqual({
      lane: "spec",
      spec: { source: "git", path: "docs/specs/2026-11-30-export-csv.md", text: "from the old branch", at: t(29), commit: "9c41e0b77" },
    });
  });

  it("shows an earlier Mockup visit with its Park's mockup, and no worktree", () => {
    const visits = earlier();
    const now: MockupInfo = { ...parkedMockup, folder: "docs/mockups/export-csv-c1-2", files: [] };
    const { visits: out } = visitHistory(input({
      card: { lane: "refine", specPath: null }, visits, mockup: now, hasWorktree: true, parks: [park(40, { mockup: parkedMockup })],
    }));
    expect(byLane(out, "mockup").artifact).toEqual({ lane: "mockup", mockup: parkedMockup, hasWorktree: false });
  });

  it("leaves the visits after the last Park reading the card's own fields", () => {
    const visits = [...earlier().slice(0, 6), visit("refine", 2, 50, 55), visit("spec", 2, 55, 60), visit("plan", 2, 60, null)];
    const base = input({ card: { lane: "plan", branch: "hive/export-csv-c1-2" }, visits, parks: [park(40)] });
    const reads = specReadsNeeded(base);
    expect(reads.map((r) => [r.entryId, r.branch])).toEqual([
      [visits[3]!.id, "hive/export-csv-c1"],
      [visits[7]!.id, "hive/export-csv-c1-2"],
    ]);
    const brief = { title: "Now", problem: "p", whoItsFor: "w", whatDoneLooksLike: [], outOfScope: [], openPoints: [] };
    const { visits: out } = visitHistory(input({ card: { lane: "plan", brief }, visits, parks: [park(40)] }));
    // The earlier Refine doesn't borrow the current start's brief.
    expect(byLane(out, "refine", 1).artifact).toBeNull();
    expect(byLane(out, "refine", 2).artifact).toEqual({ lane: "refine", brief });
  });

  it("says an earlier start's unsigned draft is gone once the card lands, and keeps every signed-off copy", () => {
    // The landing took every branch the card had, its Parks' too.
    const visits = [...earlier().slice(0, 6), visit("refine", 2, 50, 55), visit("spec", 2, 55, 60), visit("done", 1, 60, null)];
    const read = new Map([
      [visits[3]!.id, { commit: "9c41e0b77", at: t(29), text: "from the old branch" }],
      [visits[7]!.id, { commit: "abc", at: t(59), text: "read before it landed" }],
    ]);
    const unsigned = visitHistory(input({ card: { lane: "done", landed }, visits, parks: [park(40)] }), read);
    expect(byLane(unsigned.visits, "spec", 1).artifact).toMatchObject({ spec: { source: "gone", text: null } });
    expect(byLane(unsigned.visits, "spec", 2).artifact).toMatchObject({ spec: { source: "gone", text: null } });

    const signed = visitHistory(input({
      card: { lane: "done", landed }, visits, parks: [park(40)],
      events: [event("spec", 30, { path: "docs/specs/2026-11-30-export-csv.md", text: "signed off" })],
    }), read);
    expect(byLane(signed.visits, "spec", 1).artifact).toMatchObject({ spec: { source: "copy", text: "signed off" } });
  });

  it("gives the Ideas visit after a Park the Park line as its cause", () => {
    const visits = earlier();
    const { visits: out } = visitHistory(input({
      card: { lane: "refine", specPath: null }, visits, parks: [park(40)],
      chats: { plan: [say(35, "Planning"), say(40, "Parked. The work is kept on hive/export-csv-c1.")] },
    }));
    expect(byLane(out, "ideas", 2).cause).toMatchObject({
      from: "plan", kind: "other", detail: { line: expect.objectContaining({ text: "Parked. The work is kept on hive/export-csv-c1." }) },
    });
  });
});
