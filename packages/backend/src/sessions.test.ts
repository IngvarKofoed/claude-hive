// A card's Sessions page: the list of its sessions and one session's feed (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md),
// driven through a fake runner and fake transcripts on a throwaway repo.
import { writeFileSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionFeed, SessionSummary } from "@hive/shared";
import { createApp } from "./app";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { Notifier, Presence } from "./notifications";
import type { Role, TranscriptMessage } from "./sessions/types";
import {
  FakeMacActivity, FakeProbe, FakeRunner, FakeSender, FakeSounds, FakeTranscripts, type FakeTurn, FakeUsageSource,
  makeRepo, makeSpecFormat, type TempRepo, waitFor,
} from "./testing";
import { UsageService } from "./usage";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const plan = {
  status: "done", blockedReason: null,
  steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
  chunks: [{ name: "core", owns: ["src/fonts.ts"], model: "opus" }],
  tests: ["clamps"],
};
const built = { status: "done", blockedReason: null, summary: "Added fonts.", departures: [], issues: [], decisions: [] };
const bug = { status: "done", blockedReason: null, summary: "Found a bug.", bugs: [{ where: "a.ts:1", problem: "No clamp." }], issues: [] };

let seq = 0;
const message = (type: "user" | "assistant", content: unknown, timestamp?: string): TranscriptMessage => ({
  type, uuid: `m${++seq}`, session_id: "s", parent_tool_use_id: null, parent_agent_id: null,
  message: { role: type, model: "claude-opus-5-5", content }, ...(timestamp ? { timestamp } : {}),
});

describe("a card's sessions", () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let transcripts: FakeTranscripts;
  let hub: EventHub;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "spec-reviewer" ? "one-off" : name === "product-owner" ? "conversation" : "work", instructions: `Be the ${name}.` });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    transcripts = new FakeTranscripts();
    hub = new EventHub();
    format = makeSpecFormat();
    repo = makeRepo();
    hive = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-29", transcripts,
    });
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;

  /** A card in Check, its first round's reviewer running. */
  async function inCheck() {
    await hive.addProject(repo.root);
    const card = hive.createCard(hive.board().projects[0]!.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = runner.last;
    const detail = hive.card(card.id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe spec.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(card.id);
    lastOf("spec-reviewer").handlers.onSessionCreated();
    await lastOf("spec-reviewer").end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
    await hive.signoff(card.id);
    const planner = runner.last;
    planner.handlers.onSessionCreated();
    await planner.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    const reviewer = await developerReports(developer);
    return { id: card.id, worktree: detail.worktreePath!, developer, reviewer };
  }

  async function developerReports(developer: FakeTurn) {
    const reviewers = turnsOf("reviewer").length;
    await developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === reviewers + 1);
    const reviewer = lastOf("reviewer");
    reviewer.handlers.onSessionCreated();
    return reviewer;
  }

  /** Every session of the card gets a transcript titled after its role. */
  function writeTranscripts(id: string) {
    for (const s of db.sessionsFor(id)) {
      transcripts.put(s.id, [message("user", "Go."), message("assistant", [{ type: "text", text: "Done." }])], `The ${s.role}'s work`);
    }
  }

  const name = (s: SessionSummary) => [s.role, s.lane, s.label].filter(Boolean).join(" · ");

  it("lists every session the card ran, oldest first, named by role, lane and round", async () => {
    const { id, reviewer } = await inCheck();
    writeTranscripts(id);
    const list = await hive.sessionList(id);
    expect(list.map(name)).toEqual([
      "product-owner · refine", "setup · refine", "spec-writer · spec", "spec-reviewer · spec · review 1", "planner · plan",
      "developer · build", "reviewer · check · round 1",
    ]);
    expect(list.filter((s) => s.running).map(name)).toEqual(["reviewer · check · round 1"]);
    expect(list.every((s) => s.transcript === "there")).toBe(true);
    expect(list[0]).toMatchObject({ kind: "conversation", title: "The product-owner's work", turns: 1, rides: [] });
    expect(list.at(-1)!.id).toBe(reviewer.request.sessionId);

    // A second round has its own reviewer.
    await reviewer.end({ kind: "ok", report: bug });
    await waitFor(() => turnsOf("developer").length === 2);
    await developerReports(lastOf("developer"));
    expect((await hive.sessionList(id)).map(name).slice(-2)).toEqual(["reviewer · check · round 1", "reviewer · check · round 2"]);
    expect(hive.card(id).sessionCount).toBe(8);
  });

  it("counts the turns that rode in a session", async () => {
    const { id } = await inCheck();
    const writer = db.sessionsFor(id).find((s) => s.role === "spec-writer")!;
    db.insertTurn(writer.id, "hive", "Spec keeper · batch");
    db.insertTurn(writer.id, "you", "Spec keeper · your answers");
    db.insertTurn(writer.id, "hive", "Spec amender · Amendment 1");
    const summary = (await hive.sessionList(id)).find((s) => s.id === writer.id)!;
    expect(summary.turns).toBe(4);
    expect(summary.rides).toEqual([{ who: "spec keeper", count: 2 }, { who: "spec amender", count: 1 }]);
    // A session from before turns were recorded has no count.
    db.db.prepare("DELETE FROM turns WHERE session_id = ?").run(writer.id);
    expect((await hive.sessionList(id)).find((s) => s.id === writer.id)!.turns).toBeNull();
  });

  it("says a transcript was never written, or is gone, in the list and the feed", async () => {
    const { id } = await inCheck();
    writeTranscripts(id);
    // Setup never created its session in the fake: its first turn ended before Claude Code wrote anything.
    const setup = db.sessionsFor(id).find((s) => s.role === "setup")!;
    transcripts.remove(setup.id);
    // Claude Code deleted the planner's transcript.
    const planner = db.sessionsFor(id).find((s) => s.role === "planner")!;
    transcripts.remove(planner.id);

    const list = await hive.sessionList(id);
    expect(list.find((s) => s.id === setup.id)).toMatchObject({ transcript: "never-written", title: null });
    expect(list.find((s) => s.id === planner.id)).toMatchObject({ transcript: "gone", title: null });

    const gone = await hive.sessionFeed(id, planner.id);
    expect(gone).toMatchObject({ entries: [], resumable: false, notResumable: "The transcript is gone." });
    expect(gone.session.transcript).toBe("gone");
    const never = await hive.sessionFeed(id, setup.id);
    expect(never).toMatchObject({ entries: [], resumable: false, notResumable: "The transcript was never written." });
  });

  it("builds the feed from the transcript in the folder the session ran in", async () => {
    const { id, worktree, developer } = await inCheck();
    const devId = developer.request.sessionId;
    const started = db.turnsFor(devId)[0]!.startedAt;
    const later = new Date(Date.parse(started) + 1000).toISOString();
    transcripts.put(devId, [
      message("user", "Build it.", later),
      message("assistant", [{ type: "tool_use", id: "c1", name: "Read", input: { file_path: join(worktree, "app.txt") } }], later),
      message("user", [{ type: "tool_result", tool_use_id: "c1", content: "hello" }], later),
    ], "Build per-printer font size");

    const feed: SessionFeed = await hive.sessionFeed(id, devId);
    expect(transcripts.reads.filter((r) => r.sessionId === devId).every((r) => r.cwd === worktree)).toBe(true);
    expect(feed).toMatchObject({ cwd: worktree, model: "claude-opus-5-5", resumable: true, notResumable: null });
    expect(feed.session).toMatchObject({ role: "developer", title: "Build per-printer font size", running: false, turns: 1 });
    expect(feed.entries.map((e) => e.kind)).toEqual(["turn", "prompt", "tool", "turn-end"]);
    expect(feed.entries[2]).toMatchObject({ name: "Read", arg: "app.txt", status: "done" });
  });

  it("reports asking for the session whose question waits for you, and not for the card's others", async () => {
    const { id, developer } = await inCheck();
    const devId = developer.request.sessionId;
    const reviewerId = db.sessionsFor(id).find((s) => s.role === "reviewer")!.id;
    writeTranscripts(id);
    const asking = async () => ({
      list: Object.fromEntries((await hive.sessionList(id)).map((s) => [s.id, s.asking])),
      dev: (await hive.sessionFeed(id, devId)).session.asking,
      reviewer: (await hive.sessionFeed(id, reviewerId)).session.asking,
    });
    expect((await asking()).dev).toBe(false);

    const answer = developer.handlers.canUseTool(
      "AskUserQuestion",
      { questions: [{ question: "Round up or down?", header: "Rounding", options: [{ label: "Up", description: "" }], multiSelect: false }] },
      new AbortController().signal,
    );
    await waitFor(() => hive.card(id).pending !== null);
    const open = await asking();
    expect(open.dev).toBe(true);
    expect(open.reviewer).toBe(false);
    expect(open.list[devId]).toBe(true);
    expect(Object.entries(open.list).filter(([, v]) => v).map(([k]) => k)).toEqual([devId]);

    hive.answer(hive.card(id).pending!.id, { answers: { "Round up or down?": "Up" } });
    await answer;
    const closed = await asking();
    expect(closed.dev).toBe(false);
    expect(Object.values(closed.list).every((v) => !v)).toBe(true);
  });

  it("credits a session's unrecorded prompts to you only from what you wrote in the card's chat", async () => {
    const { id } = await inCheck();
    const po = db.sessionsFor(id).find((s) => s.role === "product-owner")!;
    // A session from before turns were recorded.
    db.db.prepare("DELETE FROM turns WHERE session_id = ?").run(po.id);
    db.addEvent(id, "chat", { from: "you", text: "Per printer, please.", lane: "refine" }, "e-yours");
    db.addEvent(id, "chat", { from: "hive", text: "The worktree is set up.", lane: "refine" }, "e-hive");
    transcripts.put(po.id, [
      message("user", "A new idea for the project: make the font adjustable."),
      message("user", "Per printer, please."),
      message("user", "The worktree is set up."),
    ]);
    const feed = await hive.sessionFeed(id, po.id);
    expect(feed.entries.flatMap((e) => (e.kind === "prompt" ? [e.from] : []))).toEqual(["hive", "you", "hive"]);
  });

  it("refuses a session of another card, and a card that doesn't exist", async () => {
    const { id } = await inCheck();
    const other = hive.createCard(hive.board().projects[0]!.id, "Other", "Another idea.");
    const devId = db.sessionsFor(id).find((s) => s.role === "developer")!.id;
    await expect(hive.sessionFeed(other.id, devId)).rejects.toMatchObject({ status: 404 });
    await expect(hive.sessionList("nope")).rejects.toMatchObject({ status: 404 });
  });

  describe("over HTTP", () => {
    let server: Server;
    let port: number;
    let notifier: Notifier;

    beforeEach(async () => {
      const chats = new ProjectChats({ db, hub, runner, role });
      const usage = new UsageService({ source: new FakeUsageSource(), hub });
      const presence = new Presence(new FakeMacActivity());
      notifier = new Notifier({
        hive, chats, db, hub, sender: new FakeSender(), sounds: new FakeSounds(), presence, ports: [5173], hivePort: 4317,
        log: () => {},
      });
      const listen = (ports: number[], at: number) => new Promise<Server>((resolve) => {
        const s = createApp(hive, hub, { ports, chats, usage, notifier, presence }).listen(at, "127.0.0.1", () => resolve(s));
      });
      server = await listen([0], 0);
      port = (server.address() as AddressInfo).port;
      server.close();
      server = await listen([port], port);
    });
    afterEach(() => {
      server.close();
      notifier.close();
    });

    const get = (path: string) => new Promise<{ status: number; body: any }>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, path, headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null }));
      });
      req.on("error", reject);
      req.end();
    });

    it("answers the list and a feed, and 404 for another card's session", async () => {
      const { id } = await inCheck();
      writeTranscripts(id);
      const list = await get(`/api/cards/${id}/sessions`);
      expect(list.status).toBe(200);
      expect((list.body as SessionSummary[]).map((s) => s.role)).toContain("reviewer");
      const devId = (list.body as SessionSummary[]).find((s) => s.role === "developer")!.id;
      const feed = await get(`/api/cards/${id}/sessions/${devId}`);
      expect(feed.status).toBe(200);
      expect((feed.body as SessionFeed).session.id).toBe(devId);
      const other = hive.createCard(hive.board().projects[0]!.id, "Other", "Another idea.");
      expect((await get(`/api/cards/${other.id}/sessions/${devId}`)).status).toBe(404);
      expect((await get(`/api/cards/nope/sessions`)).status).toBe(404);
    });
  });
});
