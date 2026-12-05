// The spec keeper's report and its plain words (docs/specs/2026-11-29-readable-spec-keeper-questions.md, The keeper's
// report): the schema asks for them, and a bad set never fails the turn.
import { describe, expect, it } from "vitest";
import { plainWords } from "../testing";
import {
  joinBullets, KEEPER_SCHEMA, NOT_REPORTED, parseKeeperReport, parsePhasesDraftReport, parsePlanReport, parseSeederReport,
  parseSetupReport, parseTesterReport, PHASES_DRAFT_SCHEMA, PLAN_SCHEMA, SEEDER_SCHEMA, SETUP_SCHEMA, TESTER_SCHEMA, unverified,
} from "./reports";

const judgment = (extra: Record<string, unknown> = {}) => ({
  issueId: "i1", verdict: "spec-wrong", level: "changes-signoff", reason: "The table doesn't exist.",
  recommendation: "Keep the file.", repeats: null, ...extra,
});
const report = (...judgments: unknown[]) => ({ status: "done", blockedReason: null, summary: "Judged.", judgments });

describe("KEEPER_SCHEMA", () => {
  it("asks every judgment for plain words: six required strings and nothing else", () => {
    const item = KEEPER_SCHEMA.properties.judgments.items;
    expect(item.required).toContain("plain");
    const plain = item.properties.plain;
    expect(plain.type).toBe("object");
    expect(plain.additionalProperties).toBe(false);
    const fields = ["headline", "spec", "built", "advice", "specChanges", "codeChanges"];
    expect([...plain.required].sort()).toEqual([...fields].sort());
    for (const f of fields) expect(plain.properties[f as keyof typeof plain.properties].type).toBe("string");
  });

  it("tells the keeper what a no-change verdict's specChanges says, and which buttons the two choices are", () => {
    const { specChanges, codeChanges, headline } = KEEPER_SCHEMA.properties.judgments.items.properties.plain.properties;
    expect(specChanges.description).toContain("Keep it as built");
    expect(specChanges.description).toContain("Change the spec");
    expect(specChanges.description).toContain("Nothing changes: the spec and the code stay as they are.");
    expect(codeChanges.description).toContain("Change the code");
    expect(codeChanges.description).toContain("Keep the spec");
    expect(headline.description).toContain("80");
  });
});

describe("parseKeeperReport's plain words", () => {
  it("keeps a valid set as it is", () => {
    const plain = plainWords();
    const parsed = parseKeeperReport(report(judgment({ plain })), ["i1"]);
    expect(parsed).toMatchObject({ status: "done" });
    if (parsed?.status !== "done") throw new Error("not done");
    expect(parsed.judgments[0]!.plain).toEqual(plain);
  });

  it("drops extra fields the model adds", () => {
    const parsed = parseKeeperReport(report(judgment({ plain: { ...plainWords(), extra: "x" } })), ["i1"]);
    if (parsed?.status !== "done") throw new Error("not done");
    expect(parsed.judgments[0]!.plain).toEqual(plainWords());
  });

  const { headline: _h, ...noHeadline } = plainWords();
  const bad: [string, unknown][] = [
    ["missing", undefined],
    ["null", null],
    ["a string", "Font sizes are in a file"],
    ["an array", [plainWords()]],
    ["missing a field", noHeadline],
    ["a non-string field", { ...plainWords(), built: 3 }],
    ["an empty headline", plainWords({ headline: "" })],
    ["a blank headline", plainWords({ headline: "   " })],
  ];
  it.each(bad)("turns plain words that are %s into null, and the judgment still counts", (_, plain) => {
    const j = judgment();
    const parsed = parseKeeperReport(report(plain === undefined ? j : { ...j, plain }), ["i1"]);
    expect(parsed).toMatchObject({ status: "done" });
    if (parsed?.status !== "done") throw new Error("not done");
    expect(parsed.judgments).toEqual([{
      issueId: "i1", verdict: "spec-wrong", level: "changes-signoff", reason: "The table doesn't exist.",
      recommendation: "Keep the file.", repeats: null, plain: null,
    }]);
  });

  it("still refuses a report that misses an issue, plain words or not", () => {
    expect(parseKeeperReport(report(judgment({ plain: plainWords() })), ["i1", "i2"])).toBeNull();
  });
});

describe("parsePhasesDraftReport", () => {
  const done = (phases: unknown) => ({ status: "done", reason: null, phases });

  it("asks for a status, a reason and phases with a title and a text each", () => {
    expect(PHASES_DRAFT_SCHEMA.required).toEqual(["status", "reason", "phases"]);
    expect(PHASES_DRAFT_SCHEMA.properties.phases.items.required).toEqual(["title", "text"]);
  });

  it("accepts a done report with filled phases, trimmed and in order", () => {
    expect(parsePhasesDraftReport(done([{ title: " One ", text: " First. " }, { title: "Two", text: "Second." }]))).toEqual({
      phases: [{ title: "One", text: "First." }, { title: "Two", text: "Second." }],
    });
  });

  it("refuses zero phases and an empty field", () => {
    expect(parsePhasesDraftReport(done([]))).toEqual({ reason: "The draft came back empty." });
    expect(parsePhasesDraftReport(done([{ title: "One", text: "  " }]))).toEqual({ reason: "The draft came back empty." });
    expect(parsePhasesDraftReport(done([{ title: "", text: "Text." }]))).toEqual({ reason: "The draft came back empty." });
  });

  it("keeps a blocked report's reason, with a fallback, and reads no report as none", () => {
    expect(parsePhasesDraftReport({ status: "blocked", reason: " No phases. ", phases: [] })).toEqual({ reason: "No phases." });
    expect(parsePhasesDraftReport({ status: "blocked", reason: null, phases: [] })).toMatchObject({ reason: expect.any(String) });
    expect(parsePhasesDraftReport(undefined)).toEqual({ reason: "No draft came back." });
  });
});

// Check's tester's report (docs/specs/2026-12-02-tester-in-check-for-web-apps.md, The tester's report).
describe("the tester's report", () => {
  const done = (extra: Record<string, unknown> = {}) => ({
    status: "done", blockedReason: null, summary: "Checked.", mockup: "", issues: [], shared: [],
    bullets: [{ n: 1, result: "pass", evidence: "Saw it." }], ...extra,
  });

  it("asks for every bullet by number, with its result and evidence, and is blockable like every report", () => {
    expect([...TESTER_SCHEMA.required].sort()).toEqual(
      ["blockedReason", "bullets", "issues", "mockup", "shared", "status", "summary"]);
    const bullet = TESTER_SCHEMA.properties.bullets.items;
    expect([...bullet.required].sort()).toEqual(["evidence", "n", "result"]);
    expect(bullet.properties.result.enum).toEqual(["pass", "fail", "cant-verify"]);
    expect(TESTER_SCHEMA.properties.status.enum).toEqual(["done", "blocked"]);
  });

  it("reads a done report and a blocked one", () => {
    expect(parseTesterReport(done({ shared: [{ what: "a row in Postgres", undone: true }] }))).toEqual({
      status: "done", summary: "Checked.", mockup: "", issues: [],
      bullets: [{ n: 1, result: "pass", evidence: "Saw it." }], shared: [{ what: "a row in Postgres", undone: true }],
    });
    expect(parseTesterReport({ status: "blocked", blockedReason: "No user to log in with." }))
      .toEqual({ status: "blocked", reason: "No user to log in with." });
  });

  it("refuses a report of the wrong shape", () => {
    expect(parseTesterReport(undefined)).toBeNull();
    expect(parseTesterReport(done({ bullets: [{ n: "1", result: "pass", evidence: "" }] }))).toBeNull();
    expect(parseTesterReport(done({ bullets: [{ n: 1, result: "ok", evidence: "" }] }))).toBeNull();
    expect(parseTesterReport(done({ shared: [{ what: "x" }] }))).toBeNull();
    expect(parseTesterReport(done({ issues: [{ where: "x" }] }))).toBeNull();
  });

  it("joins the results to the bullets by number: an unknown one is dropped, a repeat keeps its first, a missing one can't be verified", () => {
    const joined = joinBullets(["One", "Two", "Three"], [
      { n: 2, result: "fail", evidence: "Broken." },
      { n: 7, result: "pass", evidence: "Not a bullet." },
      { n: 2, result: "pass", evidence: "Second word on it." },
      { n: 1, result: "pass", evidence: "Fine." },
    ]);
    expect(joined).toEqual([
      { n: 1, text: "One", result: "pass", evidence: "Fine." },
      { n: 2, text: "Two", result: "fail", evidence: "Broken." },
      { n: 3, text: "Three", result: "cant-verify", evidence: NOT_REPORTED },
    ]);
    expect(NOT_REPORTED).toBe("The tester didn't report on this bullet.");
  });

  it("marks every bullet can't verify with one reason, for a tester that didn't run", () => {
    expect(unverified(["One", "Two"], "The setup failed.")).toEqual([
      { n: 1, text: "One", result: "cant-verify", evidence: "The setup failed." },
      { n: 2, text: "Two", result: "cant-verify", evidence: "The setup failed." },
    ]);
  });
});

// docs/specs/2026-12-03-test-data-for-try-it.md, The data folder and setup; The report, data and API.
describe("the setup's data", () => {
  const setup = (extra: Record<string, unknown> = {}) => ({
    status: "done", blockedReason: null, installed: "npm ci", test: "npm test", shared: [], notes: "",
    start: [{ what: "web", command: "PORT=5220 npm start", dir: ".", port: 5220, url: "http://localhost:5220", open: true }],
    ...extra,
  });

  it("is required by the schema", () => {
    expect(SETUP_SCHEMA.required).toContain("data");
    expect(SETUP_SCHEMA.properties.data.properties.kind.enum).toEqual(["worktree", "outside", "none"]);
  });

  it("parses when present, with where trimmed", () => {
    const r = parseSetupReport(setup({ data: { kind: "worktree", where: " .hive-data/ " } }));
    expect(r?.status === "done" && r.data).toEqual({ kind: "worktree", where: ".hive-data/" });
    const outside = parseSetupReport(setup({ data: { kind: "outside", where: "Postgres on localhost:5432" } }));
    expect(outside?.status === "done" && outside.data).toEqual({ kind: "outside", where: "Postgres on localhost:5432" });
  });

  it("reads as null when missing or malformed, and the setup still counts", () => {
    for (const data of [undefined, null, "worktree", { kind: "elsewhere", where: "x" }, { kind: "none" }]) {
      const r = parseSetupReport(setup(data === undefined ? {} : { data }));
      expect(r?.status).toBe("done");
      expect(r?.status === "done" && r.data).toBeNull();
    }
  });
});

describe("the seeder's report", () => {
  it("asks for a summary, what it made and where, and can say it's blocked", () => {
    expect(SEEDER_SCHEMA.required).toEqual(["status", "blockedReason", "summary", "made", "where"]);
    expect(SEEDER_SCHEMA.properties.status.enum).toEqual(["done", "blocked"]);
  });

  it("parses a done report", () => {
    expect(parseSeederReport({
      status: "done", blockedReason: null, summary: " A board with cards. ", made: ["12 cards", " ", "A project"],
      where: ".hive-data/",
    })).toEqual({ status: "done", summary: "A board with cards.", made: ["12 cards", "A project"], where: ".hive-data/" });
  });

  it("parses a blocked report with what it made before it stopped", () => {
    expect(parseSeederReport({
      status: "blocked", blockedReason: "The app has no seed command.", summary: "", made: ["A project"], where: ".hive-data/",
    })).toEqual({ status: "blocked", reason: "The app has no seed command.", made: ["A project"], where: ".hive-data/" });
    expect(parseSeederReport({ status: "blocked", blockedReason: null }))
      .toEqual({ status: "blocked", reason: "No reason given.", made: [], where: "" });
  });

  it("is null for a malformed or missing report", () => {
    expect(parseSeederReport(undefined)).toBeNull();
    expect(parseSeederReport({ status: "done", summary: "x", made: "12 cards", where: ".hive-data/" })).toBeNull();
    expect(parseSeederReport({ status: "done", summary: "x", made: [], where: 3 })).toBeNull();
    expect(parseSeederReport({ status: "maybe", summary: "x", made: [], where: "" })).toBeNull();
  });
});

// docs/specs/2026-12-03-planner-says-when-a-card-has-to-wait.md, The planner's report and instructions
describe("the planner's report", () => {
  const empty = { blockedReason: null, steps: [], chunks: [], tests: [] };

  it("asks for its own status, with waiting, and missing and waitsFor, all required", () => {
    expect(PLAN_SCHEMA.properties.status.enum).toEqual(["done", "blocked", "waiting"]);
    expect([...PLAN_SCHEMA.required].sort()).toEqual(
      ["blockedReason", "chunks", "missing", "status", "steps", "tests", "waitsFor"].sort(),
    );
    expect(PLAN_SCHEMA.properties.missing.type).toEqual(["string", "null"]);
    expect(PLAN_SCHEMA.properties.waitsFor.type).toEqual(["string", "null"]);
  });

  it("reads a wait with what's missing and the card that brings it", () => {
    expect(parsePlanReport({ ...empty, status: "waiting", missing: " The lanes editor. ", waitsFor: "c2" })).toEqual({
      status: "waiting", missing: "The lanes editor.", waitsFor: "c2",
    });
    expect(parsePlanReport({ ...empty, status: "waiting", missing: "The lanes editor.", waitsFor: null })).toEqual({
      status: "waiting", missing: "The lanes editor.", waitsFor: null,
    });
  });

  it("reads a waitsFor that isn't a string, or is empty, as null", () => {
    for (const waitsFor of [42, { id: "c2" }, "", "  ", undefined]) {
      expect(parsePlanReport({ ...empty, status: "waiting", missing: "The editor.", waitsFor })).toEqual({
        status: "waiting", missing: "The editor.", waitsFor: null,
      });
    }
  });

  it("reads a wait that doesn't say what's missing as no report", () => {
    for (const missing of [null, "", "   ", 3]) {
      expect(parsePlanReport({ ...empty, status: "waiting", missing, waitsFor: "c2" })).toBeNull();
    }
  });

  // docs/changelog/2026-12-05-amendment-with-nothing-to-build.md: the hive decides what an empty plan means.
  it("reads a done plan with no steps as it is", () => {
    expect(parsePlanReport({ ...empty, status: "done", missing: null, waitsFor: null })).toEqual({
      status: "done", plan: { steps: [], chunks: [], tests: [] },
    });
  });

  it("still reads a blocked plan as before", () => {
    expect(parsePlanReport({ ...empty, status: "blocked", blockedReason: "It contradicts itself.", missing: null, waitsFor: null }))
      .toEqual({ status: "blocked", reason: "It contradicts itself." });
  });
});
