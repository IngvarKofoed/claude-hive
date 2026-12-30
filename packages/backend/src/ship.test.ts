// The Ship lane (docs/specs/2026-11-27-ship-lane.md), driven through a fake runner on a throwaway repo with a bare repo as
// its origin.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinImages, type SetupReport } from "@hive/shared";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive, resetWhen } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import type { Role, TurnOutcome, TurnUsage } from "./sessions/types";
import type { Schedule } from "./usage/limitHold";
import { COMMIT_SCHEMA } from "./spec/reports";
import {
  FakeProbe, FakeRunner, FakeTranscripts, type FakeTurn, makeRepo, makeSpecFormat, settle, TINY_PNG, waitFor, type TempRepo,
} from "./testing";

const brief = {
  title: "Printer font size", problem: "Labels are too small.", whoItsFor: "People with low vision",
  whatDoneLooksLike: ["Each printer has a size"], outOfScope: [], openPoints: [],
};
const plan = {
  status: "done", blockedReason: null,
  steps: [{ title: "Add the setting", detail: "A size per printer.", chunk: "core", check: "unit test" }],
  chunks: [{ name: "core", owns: ["fonts.txt"], model: "opus" }],
  tests: ["clamps"],
};
const built = { status: "done", blockedReason: null, summary: "Added fonts.", departures: [], issues: [], decisions: [] };
const clean = { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] };
const message = { status: "done", blockedReason: null, subject: "Printers get their own font size", body: "Each printer keeps a size of its own." };

const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

// Each landing fetches, squashes, tests and pushes with real git, which outruns vitest's default 5 seconds on a busy
// machine, such as when Ship runs this suite on a squash (the same limit as queue.test.ts).
describe("Ship lane", { timeout: 30_000 }, () => {
  let db: HiveDb;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let bare: string;
  let other: string;
  let transcripts: FakeTranscripts;
  let hub: EventHub;
  let apps: ReturnType<typeof fakeApps>;
  let ports: ReturnType<typeof fakePorts>;

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: ["spec-reviewer", "committer"].includes(name) ? "one-off" : "work", instructions: `Be the ${name}.` });
  const newHive = () =>
    new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-27", ports: (ports = fakePorts()), apps: (apps = fakeApps()), transcripts,
    });

  beforeEach(() => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    transcripts = new FakeTranscripts();
    hub = new EventHub();
    format = makeSpecFormat();
    repo = makeRepo();
    const base = mkdtempSync(join(tmpdir(), "hive-origin-"));
    bare = join(base, "origin.git");
    other = join(base, "other");
    sh(base, "init", "-q", "--bare", "-b", "main", bare);
    repo.git("remote", "add", "origin", bare);
    repo.git("push", "-q", "origin", "main");
    hive = newHive();
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    format.cleanup();
    rmSync(join(bare, ".."), { recursive: true, force: true });
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const shipChat = (id: string) =>
    db.chatFor(id, "ship").map((c) => (c.kind === "message" ? c.text : `ERROR ${c.message} [${c.actions.join(",")}]`));

  /** Someone else pushes to origin/main. */
  function pushFromElsewhere(file: string, content: string) {
    if (!existsSync(other)) sh(join(bare, ".."), "clone", "-q", bare, other);
    sh(other, "pull", "-q", "origin", "main");
    writeFileSync(join(other, file), content);
    sh(other, "add", "-A");
    sh(other, "commit", "-q", "-m", `elsewhere: ${file}`);
    sh(other, "push", "-q", "origin", "main");
  }

  /** A card built (fonts.txt), checked and accepted: in Ship. With `accept: false` it stays in Try it. */
  async function inShip(opts: { test?: string; accept?: boolean } = {}) {
    await hive.addProject(repo.root);
    const project = hive.board().projects[0]!;
    const card = hive.createCard(project.id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = runner.last;
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    await hive.good(card.id, { skipMockup: true });
    const writer = runner.last;
    const worktree = hive.card(card.id).worktreePath!;
    writeFileSync(join(worktree, hive.card(card.id).spec!.path),
      "# Printer font size\n\n## Outcome\n\n**What you get:**\n\n- **Sizes:** each printer has its own.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(card.id);
    await runner.last.end({ kind: "ok", report: { status: "done", blockedReason: null, summary: "", findings: [] } });
    await hive.signoff(card.id);
    await runner.last.end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    writeFileSync(join(worktree, "fonts.txt"), "12 pt\n");
    await developer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === 1);
    await lastOf("reviewer").end({ kind: "ok", report: clean });
    await waitFor(() => hive.card(card.id).lane === "tryit");
    db.updateCard(card.id, { setup: { ...hive.card(card.id).setup!, test: opts.test ?? "echo tests ok" } });
    if (opts.accept !== false) await hive.accept(card.id);
    return { id: card.id, worktree, branch: hive.card(card.id).branch!, developer };
  }

  /** Press Land on main and answer the committer. */
  async function land(id: string, body: { discard?: boolean; commit?: boolean; prepare?: boolean } = {}, report: object = message, usage?: TurnUsage) {
    const committers = turnsOf("committer").length;
    await hive.land(id, body);
    await waitFor(() => turnsOf("committer").length === committers + 1);
    const committer = lastOf("committer");
    await committer.end({ kind: "ok", report, ...(usage ? { usage } : {}) });
    return committer;
  }

  // docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md: the committer sends no turn.ended.
  it("records what the committer used in Ship's round, and tells the Tokens page", async () => {
    const { id } = await inShip();
    const updates: string[] = [];
    hub.subscribe((e) => {
      if (e.type === "tokens.updated") updates.push(e.cardId);
    });
    const usage: TurnUsage = {
      own: { "claude-sonnet-5-5": { input: 12, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 300, output: 40 } }, subagents: [],
    };
    const committer = await land(id, {}, message, usage);
    await waitFor(() => hive.card(id).lane === "done");
    expect(updates).toContain(id);
    const ship = hive.cardTokens(id).lanes.find((l) => l.lane === "ship")!;
    expect(ship.rounds).toHaveLength(1);
    expect(ship.rounds[0]!.rows).toEqual([expect.objectContaining({
      role: "committer", sessionId: committer.request.sessionId, turns: 1, running: 0, models: usage.own,
    })]);
  });

  // docs/specs/2026-12-30-pasted-images-reach-sessions-as-files-th.md, Storing: the card's assets are on main by now.
  it("drops the originals of the card's images once it lands, and keeps the pictures", async () => {
    const { id } = await inShip();
    const original = Buffer.concat([TINY_PNG, Buffer.alloc(5_000_000)]);
    const image = hive.images.add(TINY_PNG, { original });
    hive.images.claim(joinImages("", [image.id]), { kind: "card", id });
    const before = hive.images.readPath(image.id)!;
    expect(before).toMatchObject({ original: true });
    await land(id);
    await waitFor(() => hive.card(id).lane === "done");
    expect(existsSync(before.path)).toBe(false);
    expect(hive.images.read(image.id)).toEqual({ mediaType: "image/png", bytes: TINY_PNG });
    expect(db.getImage(image.id)).toMatchObject({ original: null, shrunk: true });
    expect(hive.images.readPath(image.id)).toMatchObject({ original: false, shrunk: true, bytes: TINY_PNG.length });
  });

  it("squashes, tests and pushes one commit, brings your checkout's main along, and cleans up", async () => {
    const { id, worktree, branch } = await inShip();
    const committer = await land(id);
    await waitFor(() => hive.card(id).lane === "done");

    expect(committer.request.outputFormat).toBe(COMMIT_SCHEMA);
    // Kept on disk, so the card's Sessions page has its feed (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md).
    expect(committer.request.persist).toBeUndefined();
    expect(committer.request.message).toContain("fonts.txt");
    const pushed = sh(bare, "log", "-1", "--format=%B", "main");
    expect(pushed).toContain("Printers get their own font size\n\nEach printer keeps a size of its own.");
    expect(pushed).toContain(`Hive-Card: ${id}`);
    expect(pushed).toMatch(/Spec: docs\/specs\/.*\.md/);
    expect(sh(bare, "rev-list", "--count", "main")).toBe("2"); // one commit on top, no merges
    expect(sh(bare, "show", "main:fonts.txt")).toBe("12 pt");

    const card = hive.card(id);
    expect(card.landed).toMatchObject({ base: "origin/main", remote: true, checkout: "updated", subject: "Printers get their own font size" });
    expect(card.port).toBeNull();
    expect(existsSync(worktree)).toBe(false);
    expect(repo.git("branch", "--list", branch)).toBe("");
    expect(readFileSync(join(repo.root, "fonts.txt"), "utf8")).toBe("12 pt\n");
    expect(shipChat(id)).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Squashed onto origin\/main as [0-9a-f]{7}\.$/),
      "Running the tests on it: echo tests ok",
      "The tests passed.",
      expect.stringMatching(/^Pushed to origin\/main as/),
      expect.stringMatching(/^Landed on origin\/main as/),
    ]));
  });

  // docs/specs/2026-12-03-park-send-a-card-back-to-ideas.md, Delete and removal: no branch is left behind.
  it("removes every branch a Park kept as it lands, and notes one it can't remove", async () => {
    const { id, branch } = await inShip();
    // Two earlier starts, parked on branches of their own: one plain, one checked out elsewhere, which git won't delete.
    repo.git("branch", "hive/font-old");
    const busy = join(bare, "..", "busy");
    repo.git("worktree", "add", "-q", "-b", "hive/font-busy", busy, "main");
    const earlier = new Date(Date.now() - 60_000).toISOString();
    for (const old of ["hive/font-old", "hive/font-busy"]) {
      db.addEvent(id, "park", { lane: "build", branch: old, specPath: null, mockup: null }, `park-${old}`, earlier);
    }

    await land(id);
    await waitFor(() => hive.card(id).lane === "done");

    expect(repo.git("branch", "--list", branch)).toBe("");
    expect(repo.git("branch", "--list", "hive/font-old")).toBe("");
    expect(repo.git("branch", "--list", "hive/font-busy")).toContain("hive/font-busy");
    expect(shipChat(id)).toContainEqual(expect.stringMatching(/^The branch hive\/font-busy, kept by a Park, couldn't be removed: /));
    // The landing itself still finished.
    expect(shipChat(id)).toContainEqual(expect.stringMatching(/^Landed on origin\/main as/));
  });

  // docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Ready, on Home.
  it("turns the ideas that wait for the card ready when it lands: their wait restarts, and the page is told", async () => {
    const { id } = await inShip();
    const projectId = hive.card(id).projectId;
    const next = hive.createCard(projectId, "Phase 2", "Builds on the font.", null, undefined, id).id;
    db.db.prepare("UPDATE cards SET waiting_since = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(next);
    expect(hive.forYou().items.map((i) => i.card.id)).not.toContain(next);
    const updated: string[] = [];
    hub.subscribe((e) => {
      if (e.type === "card.updated") updated.push(e.card.id);
    });
    await land(id);
    await waitFor(() => hive.card(id).lane === "done");
    expect(db.getCard(next)!.waitingSince > "2026-01-01T00:00:00.000Z").toBe(true);
    expect(updated).toContain(next);
    expect(hive.forYou().items.find((i) => i.card.id === next)).toMatchObject({
      kind: "ready", text: "“Printer font size” is on main. Start it when you're ready.",
    });
  });

  it("reads a landed card's spec from the commit it landed as, and keeps every lane's rounds", async () => {
    const { id } = await inShip();
    await land(id);
    await waitFor(() => hive.card(id).lane === "done");
    expect(hive.card(id).worktreePath).toBeNull();

    // A read that fails isn't kept: once the commit can be read, the next fetch has the spec.
    const landed = hive.card(id).landed!;
    db.updateCard(id, { landed: { ...landed, commit: "0".repeat(40) } });
    expect((await hive.cardForPage(id)).spec).toBeNull();
    db.updateCard(id, { landed });
    const card = await hive.cardForPage(id);
    expect(card.spec).toMatchObject({ path: expect.stringMatching(/^docs\/specs\/.*\.md$/), review: "fresh" });
    expect(card.spec!.text).toContain("- **Sizes:** each printer has its own.");

    expect(card.history.plans).toEqual([expect.objectContaining({ tests: plan.tests, chunks: plan.chunks })]);
    expect(card.history.builds).toEqual([
      { summary: built.summary, departures: built.departures, issues: built.issues, decisions: built.decisions },
    ]);
    expect(card.history.checks).toEqual([{
      round: 1, summary: clean.summary, bugs: [], smallBugs: [], issues: [], tester: expect.objectContaining({ outcome: "no-page" }),
    }]);
    expect(card.history.tryit).toEqual([{ kind: "accepted" }]);

    // A restarted hive reads it from git again.
    hive.close();
    hive = newHive();
    expect((await hive.cardForPage(id)).spec?.text).toContain("each printer has its own");
  });

  it("leaves your dirty checkout alone, and says its main is behind", async () => {
    const { id } = await inShip();
    writeFileSync(join(repo.root, "app.txt"), "your edit\n");
    await land(id);
    await waitFor(() => hive.card(id).lane === "done");
    expect(readFileSync(join(repo.root, "app.txt"), "utf8")).toBe("your edit\n");
    expect(hive.card(id).landed!.checkout).toMatch(/^behind origin\/main: it has main checked out with uncommitted changes/);
    expect(repo.git("rev-parse", "main")).not.toBe(sh(bare, "rev-parse", "main"));
  });

  it("refuses uncommitted work in the worktree unless you discard it, and keeps git-ignored files", async () => {
    const { id, worktree } = await inShip();
    writeFileSync(join(worktree, "scratch.txt"), "left from trying\n");
    expect((await hive.shipPlan(id)).uncommitted).toEqual(["?? scratch.txt"]);
    await expect(hive.land(id, {})).rejects.toMatchObject({
      status: 409,
      message: "The card's worktree has uncommitted work that wouldn't land. Commit them and land or Discard them and land, " +
        "or send the card back.",
    });
    await land(id, { discard: true });
    await waitFor(() => hive.card(id).lane === "done");
    expect(sh(bare, "ls-tree", "--name-only", "main")).not.toContain("scratch.txt");
  });

  // docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md
  it("commits uncommitted work on Commit them and land with no line offering it, and lands it", async () => {
    const { id, worktree } = await inShip();
    writeFileSync(join(worktree, "scratch.uid"), "uid://2\n");
    expect((await hive.shipPlan(id)).offers).toBeUndefined();
    await land(id, { commit: true });
    await waitFor(() => hive.card(id).lane === "done");
    expect(sh(bare, "show", "main:scratch.uid")).toBe("uid://2");
    expect(shipChat(id)).toContain("Committed the uncommitted files in the card's worktree to the card's branch.");
  });

  it("lands as Land on main on Commit them and land with nothing uncommitted", async () => {
    const { id } = await inShip();
    await land(id, { commit: true });
    await waitFor(() => hive.card(id).lane === "done");
    expect(sh(bare, "show", "main:fonts.txt")).toBe("12 pt");
    expect(shipChat(id)).not.toContain("Committed the uncommitted files in the card's worktree to the card's branch.");
  });

  it("refuses while your local main has commits origin lacks", async () => {
    const { id } = await inShip();
    writeFileSync(join(repo.root, "local.txt"), "mine\n");
    repo.git("add", "local.txt");
    repo.git("commit", "-q", "-m", "local only");
    expect((await hive.shipPlan(id)).unpushed).toBe(1);
    await expect(hive.land(id, {})).rejects.toThrow(/Push them first/);
  });

  it("sends a conflict back to Build, and the card comes straight back to Ship after Check", async () => {
    const { id, worktree } = await inShip();
    pushFromElsewhere("fonts.txt", "10 pt\n");
    await hive.land(id, {});
    await waitFor(() => hive.card(id).lane === "build");
    const card = hive.card(id);
    expect(card.feedback).toMatch(/^Landing on main stopped on conflicts with origin\/main in fonts\.txt/);
    expect(turnsOf("committer")).toHaveLength(0);

    await waitFor(() => turnsOf("developer").length === 2);
    const fixer = lastOf("developer");
    expect(fixer.request.message).toMatch(/^Landing the card on main stopped:/);
    expect(fixer.request.message).toContain("Bringing in origin/main: the merge of origin/main stopped on conflicts in fonts.txt");
    // The developer resolves the merge.
    writeFileSync(join(worktree, "fonts.txt"), "12 pt\n");
    sh(worktree, "add", "fonts.txt");
    sh(worktree, "commit", "-q", "--no-edit");
    await fixer.end({ kind: "ok", report: built });
    await waitFor(() => turnsOf("reviewer").length === 2);
    await lastOf("reviewer").end({ kind: "ok", report: clean });
    await waitFor(() => hive.card(id).lane === "ship");
    expect(hive.card(id).feedback).toBeNull();

    await land(id);
    await waitFor(() => hive.card(id).lane === "done");
    expect(sh(bare, "show", "main:fonts.txt")).toBe("12 pt");
  });

  // docs/specs/2026-12-25-measure-how-much-time-tests-take.md, Ship's run: every run on the squash is a ship-tests event.
  const shipTests = (id: string) => db.eventsOf(id, ["ship-tests"]).map((e) => e.data as { ms: number; result: string; command: string });

  it("hands each card turn the setup's test command, and stores the test time the turn's outcome brings", async () => {
    const { id, developer } = await inShip({ test: "echo tests ok" });
    // The setup found no test command when the developer started: present, so the turn is timed, and null.
    expect(developer.request.testCommand).toBeNull();
    const committers = turnsOf("committer").length;
    await hive.land(id, {});
    await waitFor(() => turnsOf("committer").length === committers + 1);
    const committer = lastOf("committer");
    expect(committer.request.testCommand).toBe("echo tests ok");
    await committer.end({ kind: "ok", report: message, testMs: 4321 });
    await waitFor(() => db.statsTurns().some((t) => t.sessionId === committer.request.sessionId && t.endedAt !== null));
    expect(db.statsTurns().find((t) => t.sessionId === committer.request.sessionId)!.testMs).toBe(4321);
    const dev = db.statsTurns().filter((t) => t.sessionId === developer.request.sessionId);
    expect(dev.length).toBeGreaterThan(0);
    // The fake developer's outcome brought no test time: not recorded.
    expect(dev.every((t) => t.testMs === null)).toBe(true);
    await waitFor(() => hive.card(id).lane === "done");
  });

  it("records a passing run of the tests on the squash, with its time", async () => {
    const passed = await inShip({ test: "sleep 0.05; echo ok" });
    await land(passed.id);
    await waitFor(() => hive.card(passed.id).lane === "done");
    expect(shipTests(passed.id)).toEqual([{ ms: expect.any(Number), result: "passed", command: "sleep 0.05; echo ok" }]);
    expect(shipTests(passed.id)[0]!.ms).toBeGreaterThanOrEqual(40);
  });

  it("records a run of the tests that failed on the squash", async () => {
    const failed = await inShip({ test: "exit 3" });
    await land(failed.id);
    await waitFor(() => hive.card(failed.id).state === "needs-you" && shipChat(failed.id).some((l) => l.startsWith("ERROR")));
    expect(shipTests(failed.id)).toEqual([expect.objectContaining({ result: "failed", command: "exit 3" })]);
  });

  it("records a run of the tests cut short by a time limit", async () => {
    const cut = await inShip({ test: "timeout() { return 124; }; timeout 0.2 sleep 5" });
    await land(cut.id);
    await waitFor(() => hive.card(cut.id).state === "needs-you" && shipChat(cut.id).some((l) => l.startsWith("ERROR")));
    expect(shipTests(cut.id)).toEqual([expect.objectContaining({ result: "cut-short" })]);
    expect(shipTests(cut.id)[0]!.ms).toBeGreaterThanOrEqual(0);
  });

  it("records a second run when main moved on and the squash ran again", async () => {
    sh(join(bare, ".."), "clone", "-q", bare, other);
    const mark = join(other, "..", "moved-once");
    const moveMain = `cd ${other} && git pull -q origin main && echo x > moved.txt && git add -A && ` +
      `git -c user.name=t -c user.email=t@t commit -qm moved && git push -q origin main`;
    const test = `[ -e ${mark} ] || { touch ${mark}; (${moveMain}); }; echo ok`;
    const { id } = await inShip({ test });
    runner.holdSetup = true;
    await land(id);
    // Main has a commit the setup never saw, so the setup runs again before the second run.
    await waitFor(() => runner.setupTurns.length === 2);
    await runner.setupTurns[1]!.end({
      kind: "ok", report: { status: "done", blockedReason: null, installed: "", start: [], test, shared: [], notes: "" },
    });
    await waitFor(() => hive.card(id).lane === "done");
    expect(shipChat(id)).toContain("Main moved on meanwhile. Squashing again.");
    expect(shipTests(id).map((e) => e.result)).toEqual(["passed", "passed"]);
  });

  it("says when the test command's own time limit ran out, not an ERROR line from earlier in the run", async () => {
    // A stand-in for coreutils' `timeout`, which macOS doesn't have.
    const { id } = await inShip({ test: "timeout() { return 124; }; echo 'ERROR: an expected one'; seq 100; timeout 0.2 sleep 5" });
    await land(id);
    await waitFor(() => hive.card(id).state === "needs-you" && shipChat(id).some((l) => l.startsWith("ERROR")));
    const line = shipChat(id).at(-1)!;
    expect(line).toMatch(/^ERROR The tests didn't finish on the squash\. The time limit in the test command itself ran out \(exit code 124\)\./);
    expect(line).not.toContain("an expected one");
    expect(line).toMatch(/\n100 \[prepare-and-land,retry,back-to-build\]$/);
  });

  // docs/changelog/2026-12-24-prepare-again-in-ship.md
  describe("preparing the worktree again before the tests", () => {
    const setupReport = (test: string) => ({
      status: "done", blockedReason: null, installed: "", start: [], test, shared: [], notes: "",
    });
    const stopped = (id: string) => waitFor(() => hive.card(id).state === "needs-you" && shipChat(id).some((l) => l.startsWith("ERROR")));

    /** Main alone gets a CLAUDE.md, and Land on main reaches the setup it brings on. */
    async function preparing(test?: string) {
      const s = await inShip({ test });
      writeFileSync(join(repo.root, "CLAUDE.md"), "timeout 900\n");
      repo.git("add", "CLAUDE.md");
      repo.git("commit", "-q", "-m", "longer timeout");
      repo.git("push", "-q", "origin", "main");
      runner.holdSetup = true;
      await land(s.id);
      await waitFor(() => runner.setupTurns.length === 2);
      return { ...s, setup: runner.setupTurns[1]! };
    }

    it("runs the setup on what lands when main changed a CLAUDE.md, then tests with its command", async () => {
      const { id, worktree, setup } = await preparing("exit 9");
      expect(hive.card(id)).toMatchObject({ lane: "ship", state: "working" });
      expect(existsSync(join(worktree, "CLAUDE.md"))).toBe(true);
      await setup.end({ kind: "ok", report: setupReport("echo new command") });
      await waitFor(() => hive.card(id).lane === "done");
      expect(shipChat(id)).toContainEqual(expect.stringContaining("Running the tests on it: echo new command"));
    });

    // docs/changelog/2026-12-24-ship-prepares-when-main-moved.md
    it("runs the setup again when main has commits the setup never saw, telling it the code changed", async () => {
      const { id, worktree } = await inShip({ test: "exit 9" });
      pushFromElsewhere("crew.txt", "a new class\n");
      runner.holdSetup = true;
      await land(id);
      await waitFor(() => runner.setupTurns.length === 2);
      const setup = runner.setupTurns[1]!;
      expect(shipChat(id)).toContainEqual("Main has commits the worktree's setup never saw, so the setup runs again before the tests.");
      expect(existsSync(join(worktree, "crew.txt"))).toBe(true);
      expect(setup.request.message).toContain("This worktree was set up before, and its code has changed since");
      expect(runner.setupTurns[0]!.request.message).not.toContain("was set up before");
      await setup.end({ kind: "ok", report: setupReport("echo new command") });
      await waitFor(() => hive.card(id).lane === "done");
      expect(shipChat(id)).toContainEqual(expect.stringContaining("Running the tests on it: echo new command"));
    });

    it("doesn't run it again on a second landing while main stands still, nor for a setup from before it recorded its commit", async () => {
      const first = await inShip({ test: "exit 3" });
      pushFromElsewhere("crew.txt", "a new class\n");
      runner.holdSetup = true;
      await land(first.id);
      await waitFor(() => runner.setupTurns.length === 2);
      await runner.setupTurns[1]!.end({ kind: "ok", report: setupReport("exit 3") });
      await stopped(first.id);
      await land(first.id);
      await waitFor(() => shipChat(first.id).filter((l) => l.startsWith("ERROR")).length === 2);
      expect(runner.setupTurns).toHaveLength(2);

      await waitFor(() => hive.card(first.id).state === "needs-you");
      const { head: _head, ...before } = hive.card(first.id).setup!;
      db.updateCard(first.id, { setup: { ...before, test: "echo ok" } });
      pushFromElsewhere("more.txt", "more\n");
      await land(first.id);
      await waitFor(() => hive.card(first.id).lane === "done");
      expect(runner.setupTurns).toHaveLength(2);
    });

    it("offers Prepare again & land on a test run that failed on its own", async () => {
      const { id } = await inShip({ test: "exit 3" });
      await land(id);
      await stopped(id);
      expect((await hive.shipPlan(id)).offers).toEqual(["prepare-and-land"]);
      runner.holdSetup = true;
      await land(id, { prepare: true });
      await waitFor(() => runner.setupTurns.length === 2);
      await runner.setupTurns[1]!.end({ kind: "ok", report: setupReport("echo ok") });
      await waitFor(() => hive.card(id).lane === "done");
    });

    it("tests with the earlier setup when that one doesn't finish", async () => {
      const { id, setup } = await preparing("echo old command");
      await setup.end({ kind: "ok" });
      await waitFor(() => hive.card(id).lane === "done");
      expect(shipChat(id)).toContainEqual(expect.stringContaining("Running the tests on it: echo old command"));
    });

    it("stops on files the setup left, and commits them to the branch and lands on Commit them and land", async () => {
      const { id, worktree, branch, setup } = await preparing();
      writeFileSync(join(worktree, "fonts.uid"), "uid://1\n");
      await setup.end({ kind: "ok", report: setupReport("echo ok") });
      await stopped(id);
      expect(shipChat(id).at(-1)).toMatch(/\?\? fonts\.uid \[commit-and-land,discard-and-land\]$/);
      expect((await hive.shipPlan(id)).offers).toEqual(["commit-and-land"]);
      expect(sh(worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe(branch);
      await expect(hive.land(id, {})).rejects.toThrow(/uncommitted work/);
      await expect(hive.land(id, { commit: true, discard: true })).rejects.toThrow(/not both/);
      await land(id, { commit: true });
      await waitFor(() => hive.card(id).lane === "done");
      expect(sh(bare, "show", "main:fonts.uid")).toBe("uid://1");
      expect(shipChat(id)).toContain("Committed the uncommitted files in the card's worktree to the card's branch.");
      expect(runner.setupTurns).toHaveLength(2);
    });

    it("lands without them on Discard them and land", async () => {
      const { id, worktree, setup } = await preparing();
      writeFileSync(join(worktree, "junk.log"), "x\n");
      await setup.end({ kind: "ok", report: setupReport("echo ok") });
      await stopped(id);
      await land(id, { discard: true });
      await waitFor(() => hive.card(id).lane === "done");
      expect(() => sh(bare, "show", "main:junk.log")).toThrow();
    });

    it("runs again on Prepare again & land, stops when it doesn't finish, and is refused off its line", async () => {
      const { id } = await inShip({ test: "exit 137" });
      await expect(hive.land(id, { prepare: true })).rejects.toThrow(/isn't on offer/);
      await land(id);
      await stopped(id);
      expect(shipChat(id).at(-1)).toMatch(/killed, probably for running out of memory/);
      runner.holdSetup = true;
      await land(id, { prepare: true });
      await waitFor(() => runner.setupTurns.length === 2);
      await expect(hive.land(id, {})).rejects.toThrow(/landing/);
      await runner.setupTurns[1]!.end({ kind: "ok" });
      await waitFor(() => shipChat(id).at(-1)!.includes("couldn't be prepared again"));
      expect(shipChat(id).at(-1)).toMatch(/\[prepare-and-land,retry,back-to-build\]$/);
      await waitFor(() => hive.card(id).state === "needs-you");
      await land(id, { prepare: true });
      await waitFor(() => runner.setupTurns.length === 3);
      await runner.setupTurns[2]!.end({ kind: "ok", report: setupReport("echo ok") });
      await waitFor(() => hive.card(id).lane === "done");
    });

    // docs/changelog/2026-12-24-prepare-again-discards-files.md
    it("discards what the cut-short tests left and prepares again in one press, but only when told to", async () => {
      const { id, worktree } = await inShip({ test: "echo x > left.log; exit 137" });
      await land(id);
      await stopped(id);
      expect((await hive.shipPlan(id)).uncommitted).toEqual(["?? left.log"]);
      await expect(hive.land(id, { prepare: true })).rejects.toThrow(/uncommitted work/);
      expect(existsSync(join(worktree, "left.log"))).toBe(true);
      runner.holdSetup = true;
      await land(id, { discard: true, prepare: true });
      await waitFor(() => runner.setupTurns.length === 2);
      expect(existsSync(join(worktree, "left.log"))).toBe(false);
      await runner.setupTurns[1]!.end({ kind: "ok", report: setupReport("echo ok") });
      await waitFor(() => hive.card(id).lane === "done");
    });

    it("waits for the plan's limit when the setup hits it, with the project's lock free", async () => {
      const { id, setup } = await preparing();
      await setup.end({
        kind: "error", message: "limit",
        apiError: { kind: "limit", error: "rate_limit", text: "limit", limit: { type: "five_hour", resetsAt: new Date(Date.now() + 3_600_000).toISOString() } },
      });
      await waitFor(() => hive.card(id).waiting !== null);
      expect(hive.card(id)).toMatchObject({ lane: "ship", state: "working", landing: false });
      // The landing runs the setup again itself: a retry of the setup's own would run beside it.
      expect(db.sessionsFor(id).filter((s) => s.retryOnLift)).toEqual([]);
      hive.retryAll();
      await waitFor(() => turnsOf("committer").length === 2);
      await lastOf("committer").end({ kind: "ok", report: message });
      await waitFor(() => runner.setupTurns.length === 3);
      await runner.setupTurns[2]!.end({ kind: "ok", report: setupReport("echo ok") });
      await waitFor(() => hive.card(id).lane === "done");
    });

    it("lands with the earlier setup once you discard what a re-run that didn't finish left", async () => {
      const { id, worktree, setup } = await preparing("echo old command");
      writeFileSync(join(worktree, "half.log"), "x\n");
      await setup.end({ kind: "ok" });
      await stopped(id);
      expect(shipChat(id).at(-1)).toMatch(/half\.log \[commit-and-land,discard-and-land\]$/);
      await land(id, { discard: true });
      await waitFor(() => hive.card(id).lane === "done");
      expect(runner.setupTurns).toHaveLength(2);
      expect(shipChat(id)).toContainEqual(expect.stringContaining("Running the tests on it: echo old command"));
    });

    it("offers what a setup you asked for left when it didn't finish", async () => {
      const { id, worktree } = await inShip({ test: "exit 137" });
      await land(id);
      await stopped(id);
      runner.holdSetup = true;
      await land(id, { prepare: true });
      await waitFor(() => runner.setupTurns.length === 2);
      writeFileSync(join(worktree, "half.log"), "x\n");
      await runner.setupTurns[1]!.end({ kind: "ok" });
      await waitFor(() => shipChat(id).at(-1)!.includes("couldn't be prepared again"));
      expect(shipChat(id).at(-1)).toMatch(/half\.log \[commit-and-land,discard-and-land\]$/);
    });

    it("asks about the files at once when the setup hits the plan's limit, instead of failing once it lifts", async () => {
      const { id, worktree, setup } = await preparing();
      writeFileSync(join(worktree, "half.log"), "x\n");
      await setup.end({
        kind: "error", message: "limit",
        apiError: { kind: "limit", error: "rate_limit", text: "limit", limit: { type: "five_hour", resetsAt: new Date(Date.now() + 3_600_000).toISOString() } },
      });
      await stopped(id);
      expect(shipChat(id).at(-1)).toMatch(/half\.log \[commit-and-land,discard-and-land\]$/);
      expect(hive.card(id).waiting).toBeNull();
      expect(db.sessionsFor(id).filter((s) => s.retryOnLift)).toEqual([]);
    });

    it("keeps a card in Ship while its worktree can't leave the landing's commit, so Build never commits off its branch", async () => {
      const { id, worktree, setup } = await preparing();
      // Main's CLAUDE.md isn't on the branch, so git won't switch away from an edit to it.
      writeFileSync(join(worktree, "CLAUDE.md"), "edited by the setup\n");
      await setup.end({ kind: "ok", report: setupReport("echo ok") });
      await stopped(id);
      expect(sh(worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe("HEAD");
      await expect(hive.backToTryIt(id)).rejects.toThrow(/couldn't go back to the card's branch/);
      expect(hive.card(id).lane).toBe("ship");
      await expect(hive.land(id, { commit: true })).rejects.toThrow(/Discard them and land instead/);
      await land(id, { discard: true });
      await waitFor(() => hive.card(id).lane === "done");
    });

    it("stops what the setup left on the card's ports before the tests run", async () => {
      const { id, worktree, setup } = await preparing("exit 9");
      const before = ports.stopped.length;
      await setup.end({ kind: "ok", interrupted: true });
      await stopped(id);
      expect(ports.stopped.slice(before)).toEqual([expect.objectContaining({ worktree })]);
    });

    it("runs the setup again after a restart cut its landing off, since the rest of it read the card's branch", async () => {
      const { id } = await preparing();
      hive.close();
      runner.holdSetup = true;
      hive = newHive();
      hive.recoverAfterRestart();
      await waitFor(() => shipChat(id).some((l) => l.includes("Landing was cut off")));
      await waitFor(() => runner.setupTurns.length === 3);
      await runner.setupTurns[2]!.end({ kind: "ok", report: setupReport("echo from the branch") });
      await waitFor(() => hive.card(id).setup?.status === "done");
      await land(id);
      await waitFor(() => runner.setupTurns.length === 4);
      await runner.setupTurns[3]!.end({ kind: "ok", report: setupReport("echo new command") });
      await waitFor(() => hive.card(id).lane === "done");
      expect(shipChat(id)).toContainEqual(expect.stringContaining("Running the tests on it: echo new command"));
    });

    it("refuses to land while a setup runs, so nothing lands untested", async () => {
      const { id } = await inShip();
      runner.holdSetup = true;
      hive.setupAgain(id);
      await expect(hive.land(id, {})).rejects.toThrow(/being set up/);
    });
  });

  it("stops on a failing test with Prepare again & land, Retry and Back to Build, putting the worktree back on its branch", async () => {
    const { id, worktree, branch } = await inShip({ test: "echo boom; exit 3" });
    await land(id);
    await waitFor(() => hive.card(id).state === "needs-you" && shipChat(id).some((l) => l.startsWith("ERROR")));
    expect(shipChat(id).at(-1)).toMatch(/^ERROR The tests failed on the squash\. It exited with 3\.\n\nboom \[prepare-and-land,retry,back-to-build\]$/);
    expect(sh(worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe(branch);
    expect(hive.card(id).lane).toBe("ship");
    expect(sh(bare, "rev-list", "--count", "main")).toBe("1");

    await hive.backToBuild(id);
    expect(hive.card(id)).toMatchObject({ lane: "build", feedback: expect.stringMatching(/^The tests failed on the squash/) });
  });

  // docs/changelog/2026-12-08-ship-shows-the-failing-test.md
  it("shows a long run's failure, not only its last lines, and hands the same to the developer", async () => {
    const test = "echo ' FAIL  src/a.test.ts > breaks'; echo 'AssertionError: expected 1 to be 2'; "
      + "i=0; while [ $i -lt 60 ]; do echo \" ✓ src/later$i.test.ts\"; i=$((i+1)); done; exit 1";
    const { id } = await inShip({ test });
    await land(id);
    await waitFor(() => hive.card(id).state === "needs-you" && shipChat(id).some((l) => l.startsWith("ERROR")));
    const line = shipChat(id).at(-1)!;
    expect(line).toContain(" FAIL  src/a.test.ts > breaks\nAssertionError: expected 1 to be 2");
    expect(line).toMatch(/… \d+ lines left out …/);
    expect(line).toContain(" ✓ src/later59.test.ts");

    await hive.backToBuild(id);
    expect(hive.card(id).feedback).toContain(" FAIL  src/a.test.ts > breaks");
  });

  it("writes the message from the card when the committer fails", async () => {
    const { id } = await inShip();
    await land(id, {}, { status: "blocked", blockedReason: "x", subject: "", body: "" });
    await waitFor(() => hive.card(id).lane === "done");
    const pushed = sh(bare, "log", "-1", "--format=%B", "main");
    expect(pushed).toMatch(/^Printer font size\n\nSizes: each printer has its own\.\n\nSpec: /);
    expect(shipChat(id).some((l) => l.startsWith("The commit message was written from the card"))).toBe(true);
  });

  it("without a remote, moves your local main when it's safe, and refuses while your checkout is dirty", async () => {
    repo.git("remote", "remove", "origin");
    const { id } = await inShip();
    writeFileSync(join(repo.root, "app.txt"), "your edit\n");
    await expect(hive.land(id, {})).rejects.toThrow(/Commit or stash them/);
    expect((await hive.shipPlan(id)).checkoutBlocks).toBe(true);
    repo.git("checkout", "-q", "--", "app.txt");
    await land(id);
    await waitFor(() => hive.card(id).lane === "done");
    expect(hive.card(id).landed).toMatchObject({ base: "main", remote: false, checkout: "updated" });
    expect(repo.git("log", "-1", "--format=%s")).toBe("Printers get their own font size");
  });

  it("after a restart, finishes a landing that reached main, and undoes one that didn't", async () => {
    const { id, worktree } = await inShip();
    db.updateCard(id, { landing: { base: "origin/main", commit: repo.git("rev-parse", "main"), pushed: false } });
    const restarted = newHive();
    restarted.recoverAfterRestart();
    await waitFor(() => restarted.card(id).lane === "done");
    expect(existsSync(worktree)).toBe(false);
    restarted.close();
  });

  it("undoes a cut-off landing whose commit never reached main", async () => {
    const { id, worktree, branch } = await inShip();
    const stray = sh(worktree, "commit-tree", sh(worktree, "rev-parse", "HEAD^{tree}"), "-p", "HEAD", "-m", "stray");
    sh(worktree, "checkout", "-q", "--detach", stray);
    db.updateCard(id, { landing: { base: "origin/main", commit: stray, pushed: false } });
    const restarted = newHive();
    restarted.recoverAfterRestart();
    await waitFor(() => restarted.card(id).chat.at(-1)?.kind === "error");
    expect(restarted.card(id).chat.at(-1)).toMatchObject({ message: "Landing was cut off. Nothing reached main.", actions: ["retry"] });
    expect(sh(worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe(branch);
    expect(db.getCard(id)!.landing).toBeNull();
    restarted.close();
  });

  // ---------- Accept & land on main (docs/specs/2026-12-08-accept-land-on-main-in-try-it.md) ----------

  describe("Accept & land on main", () => {
    const forYouIds = () => hive.forYou().items.map((i) => i.card.id);
    const accepts = (id: string) => db.eventsOf(id, ["accept"]);
    const NOTE = "Accepted in Try it with Accept & land on main.";

    /** Asserts that pressing Accept & land on main is refused with `words`, and that nothing moved. */
    async function refusedInTryIt(id: string, words: string | RegExp) {
      const stops = apps.stopped.length;
      const pressed = hive.accept(id, { land: true });
      await expect(pressed).rejects.toMatchObject({ status: 409 });
      await expect(pressed).rejects.toThrow(words);
      expect(hive.card(id)).toMatchObject({ lane: "tryit", state: "needs-you", appStopped: false });
      expect(accepts(id)).toEqual([]);
      expect(shipChat(id)).toEqual([]);
      // The app was never touched: its link still opens it.
      expect(apps.stopped.length).toBe(stops);
      expect(apps.stopped).not.toContain(id);
      expect(turnsOf("committer")).toHaveLength(0);
    }

    it("accepts and lands in one press, and the card is never a Ship entry on Home", async () => {
      const { id } = await inShip({ accept: false });
      // Every card event, and Home as it reads at each one: never Ship waiting for you.
      const seen: { lane: string; state: string; listed: boolean }[] = [];
      hub.subscribe((e) => {
        if (e.type === "card.updated" && e.card.id === id) {
          seen.push({ lane: e.card.lane, state: e.card.state, listed: forYouIds().includes(id) });
        }
      });

      const summary = await hive.accept(id, { land: true });
      expect(summary).toMatchObject({ lane: "ship", state: "working" });
      expect(forYouIds()).not.toContain(id);
      expect(accepts(id)).toHaveLength(1);
      await waitFor(() => turnsOf("committer").length === 1);
      expect(hive.card(id)).toMatchObject({ lane: "ship", state: "working", landing: true, queuePlace: null });
      expect(forYouIds()).not.toContain(id);

      await lastOf("committer").end({ kind: "ok", report: message });
      await waitFor(() => hive.card(id).lane === "done");
      expect(forYouIds()).not.toContain(id);
      expect(sh(bare, "show", "main:fonts.txt")).toBe("12 pt");
      expect(sh(bare, "log", "-1", "--format=%B", "main")).toContain(`Hive-Card: ${id}`);
      expect(seen.filter((s) => s.lane === "ship").every((s) => s.state === "working" && !s.listed)).toBe(true);
      expect(seen.some((s) => s.listed && s.lane !== "tryit")).toBe(false);

      // Ship's chat says why it's landing, then Land on main's own lines.
      const chat = shipChat(id);
      expect(chat[0]).toBe(NOTE);
      expect(chat).toEqual(expect.arrayContaining([
        expect.stringMatching(/^Squashed onto origin\/main as [0-9a-f]{7}\.$/),
        "The tests passed.",
        expect.stringMatching(/^Landed on origin\/main as/),
      ]));
      // History reads it as an accept, as it reads plain Accept.
      expect((await hive.cardForPage(id)).history.tryit).toEqual([{ kind: "accepted" }]);
    });

    it("is refused at the press while your local main has commits origin lacks, and nothing moves", async () => {
      const { id } = await inShip({ accept: false });
      writeFileSync(join(repo.root, "local.txt"), "mine\n");
      repo.git("add", "local.txt");
      repo.git("commit", "-q", "-m", "local only");
      await refusedInTryIt(id, "Your local main has 1 commit that isn't on origin. Push them first, then press Accept & land on main.");
    });

    it("is refused at the press for uncommitted work in the worktree, with words for Try it", async () => {
      const { id, worktree } = await inShip({ accept: false });
      writeFileSync(join(worktree, "scratch.txt"), "left from trying\n");
      await refusedInTryIt(id,
        "The card's worktree has uncommitted work that wouldn't land. Press Accept & land on main again to commit them or discard them, or send the card back.");
    });

    it("with discard, throws the uncommitted work away once the app stops, and lands in the same press", async () => {
      const { id, worktree } = await inShip({ accept: false });
      writeFileSync(join(worktree, "after.png"), "a screenshot\n");
      // An app that writes a file as it stops: the discard comes after, so that goes too.
      const clear = apps.clear.bind(apps);
      apps.clear = async (cardId) => {
        await clear(cardId);
        writeFileSync(join(worktree, "shutdown.log"), "bye\n");
      };
      const summary = await hive.accept(id, { land: true, discard: true });
      expect(summary).toMatchObject({ lane: "ship", state: "working" });
      expect(existsSync(join(worktree, "after.png"))).toBe(false);
      expect(existsSync(join(worktree, "shutdown.log"))).toBe(false);
      expect(shipChat(id).slice(0, 2)).toEqual([NOTE, "Discarded the uncommitted work in the card's worktree."]);
      await waitFor(() => turnsOf("committer").length === 1);
      await lastOf("committer").end({ kind: "ok", report: message });
      await waitFor(() => hive.card(id).lane === "done");
      expect(sh(bare, "show", "main:fonts.txt")).toBe("12 pt");
    });

    // docs/specs/2026-12-27-commit-them-and-land-for-any-uncommitted.md
    it("with commit, commits new and edited files once the app stops, and lands them in one squash commit", async () => {
      const { id, worktree } = await inShip({ accept: false });
      writeFileSync(join(worktree, "pump.gd.uid"), "uid://pump\n");
      writeFileSync(join(worktree, "fonts.txt"), "14 pt\n");
      const clear = apps.clear.bind(apps);
      apps.clear = async (cardId) => {
        await clear(cardId);
        writeFileSync(join(worktree, "shutdown.log"), "bye\n");
      };
      const before = sh(bare, "rev-parse", "main");
      const summary = await hive.accept(id, { land: true, commit: true });
      expect(summary).toMatchObject({ lane: "ship", state: "working" });
      expect(sh(worktree, "status", "--porcelain")).toBe("");
      expect(shipChat(id).slice(0, 2)).toEqual([
        NOTE, "Committed the uncommitted files in the card's worktree to the card's branch.",
      ]);
      await waitFor(() => turnsOf("committer").length === 1);
      await lastOf("committer").end({ kind: "ok", report: message });
      await waitFor(() => hive.card(id).lane === "done");
      expect(sh(bare, "rev-list", "--count", `${before}..main`)).toBe("1");
      expect(sh(bare, "show", "main:pump.gd.uid")).toBe("uid://pump");
      expect(sh(bare, "show", "main:fonts.txt")).toBe("14 pt");
      // Everything present at the press went, the file the app wrote as it stopped too.
      expect(sh(bare, "show", "main:shutdown.log")).toBe("bye");
      expect(repo.git("status", "--porcelain")).not.toMatch(/pump\.gd\.uid/);
    });

    it("with commit, commits nothing when another check refuses", async () => {
      const { id, worktree } = await inShip({ accept: false });
      writeFileSync(join(worktree, "pump.gd.uid"), "uid://pump\n");
      writeFileSync(join(repo.root, "local.txt"), "mine\n");
      repo.git("add", "local.txt");
      repo.git("commit", "-q", "-m", "local only");
      await expect(hive.accept(id, { land: true, commit: true })).rejects.toMatchObject({ status: 409 });
      expect(sh(worktree, "status", "--porcelain")).toBe("?? pump.gd.uid");
      expect(hive.card(id)).toMatchObject({ lane: "tryit", appStopped: false });
    });

    it("with discard, discards nothing when another check refuses", async () => {
      const { id, worktree } = await inShip({ accept: false });
      writeFileSync(join(worktree, "after.png"), "a screenshot\n");
      writeFileSync(join(repo.root, "local.txt"), "mine\n");
      repo.git("add", "local.txt");
      repo.git("commit", "-q", "-m", "local only");
      await expect(hive.accept(id, { land: true, discard: true })).rejects.toMatchObject({
        status: 409, message: "Your local main has 1 commit that isn't on origin. Push them first, then press Accept & land on main.",
      });
      expect(existsSync(join(worktree, "after.png"))).toBe(true);
      expect(hive.card(id)).toMatchObject({ lane: "tryit", state: "needs-you", appStopped: false });
      expect(apps.stopped).not.toContain(id);
    });

    it.each([
      [{ discard: true }, "discard comes only with land."],
      [{ land: false, discard: true }, "discard comes only with land."],
      [{ land: true, discard: "yes" }, "discard must be true or false."],
      [{ commit: true }, "commit comes only with land."],
      [{ land: false, commit: true }, "commit comes only with land."],
      [{ land: true, commit: true, discard: true }, "Discard the files or commit them, not both."],
      [{ land: true, commit: "yes" }, "commit must be true or false."],
    ])("refuses %j with 400", async (body, words) => {
      const { id, worktree } = await inShip({ accept: false });
      writeFileSync(join(worktree, "after.png"), "a screenshot\n");
      await expect(hive.accept(id, body as never)).rejects.toMatchObject({ status: 400, message: words });
      expect(hive.card(id).lane).toBe("tryit");
      expect(existsSync(join(worktree, "after.png"))).toBe(true);
    });

    it("is refused at the press without a remote while your checkout is dirty", async () => {
      repo.git("remote", "remove", "origin");
      const { id } = await inShip({ accept: false });
      writeFileSync(join(repo.root, "app.txt"), "your edit\n");
      await refusedInTryIt(id,
        "Your checkout has main checked out with uncommitted changes, and without a remote main can only move through it. " +
        "Commit or stash them, then press Accept & land on main again.");
      // Once it's clean, the same press lands.
      repo.git("checkout", "-q", "--", "app.txt");
      await hive.accept(id, { land: true });
      await waitFor(() => turnsOf("committer").length === 1);
      await lastOf("committer").end({ kind: "ok", report: message });
      await waitFor(() => hive.card(id).lane === "done");
      expect(hive.card(id).landed).toMatchObject({ base: "main", remote: false });
    });

    it("refuses a land that isn't true or false with 400", async () => {
      const { id } = await inShip({ accept: false });
      await expect(hive.accept(id, { land: "yes" } as never)).rejects.toMatchObject({ status: 400, message: "land must be true or false." });
      expect(hive.card(id).lane).toBe("tryit");
    });

    it.each([{}, { land: false }])("leaves plain Accept as it was, with %j: Ship, waiting for Land on main", async (body) => {
      const { id } = await inShip({ accept: false });
      const summary = await hive.accept(id, body);
      expect(summary).toMatchObject({ lane: "ship", state: "needs-you", queuePlace: null });
      await settle();
      expect(turnsOf("committer")).toHaveLength(0);
      expect(shipChat(id)).not.toContain(NOTE);
      expect(hive.forYou().items.find((i) => i.card.id === id)).toMatchObject({ kind: "land" });
    });

    it("runs Accept's own refusals before the git checks", async () => {
      const { id } = await inShip({ accept: false });
      db.updateCard(id, { sendBack: { text: "The label overlaps." } });
      writeFileSync(join(repo.root, "local.txt"), "mine\n");
      repo.git("add", "local.txt");
      repo.git("commit", "-q", "-m", "local only");
      await expect(hive.accept(id, { land: true })).rejects.toMatchObject({
        status: 409, message: "Send your feedback, or edit it away first.",
      });
      expect(hive.card(id).lane).toBe("tryit");
    });

    it("plans the landing for a card in Try it, and still refuses one in Build", async () => {
      const { id } = await inShip({ accept: false });
      expect(await hive.shipPlan(id)).toMatchObject({
        base: "origin/main", uncommitted: [], unpushed: 0, tests: "echo tests ok", checkoutBlocks: false, wouldQueue: null,
      });
      const other = hive.createCard(hive.card(id).projectId, "Other", "Something else.");
      db.updateCard(other.id, { lane: "build", state: "working" });
      await expect(hive.shipPlan(other.id)).rejects.toMatchObject({
        status: 409, message: "Only a card in Try it or Ship has a landing to plan.",
      });
    });

    it("after a conflict, brings the card back to Ship to wait for Land on main", async () => {
      const { id, worktree } = await inShip({ accept: false });
      pushFromElsewhere("fonts.txt", "10 pt\n");
      await hive.accept(id, { land: true });
      await waitFor(() => hive.card(id).lane === "build");
      expect(turnsOf("committer")).toHaveLength(0);
      await waitFor(() => turnsOf("developer").length === 2);
      writeFileSync(join(worktree, "fonts.txt"), "12 pt\n");
      sh(worktree, "add", "fonts.txt");
      sh(worktree, "commit", "-q", "--no-edit");
      await lastOf("developer").end({ kind: "ok", report: built });
      await waitFor(() => turnsOf("reviewer").length === 2);
      await lastOf("reviewer").end({ kind: "ok", report: clean });
      await waitFor(() => hive.card(id).lane === "ship" && hive.card(id).state === "needs-you");
      await settle();
      // The code changed since you tried it, so the second landing is your press.
      expect(turnsOf("committer")).toHaveLength(0);
      expect(hive.forYou().items.find((i) => i.card.id === id)).toMatchObject({ kind: "land" });
      await land(id);
      await waitFor(() => hive.card(id).lane === "done");
      expect(sh(bare, "show", "main:fonts.txt")).toBe("12 pt");
    });
  });

  // ---------- the committer's session (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md) ----------

  it("keeps the committer as a session of the card, with its turn ended by its report", async () => {
    const { id, worktree } = await inShip();
    await hive.land(id, {});
    await waitFor(() => turnsOf("committer").length === 1);
    const committer = lastOf("committer");
    const row = db.sessionsFor(id).find((s) => s.role === "committer")!;
    expect(row).toMatchObject({ lane: "ship", kind: "one-off", turnRunning: true, existsYet: false, cwd: worktree });
    expect(committer.request.sessionId).toBe(row.id);
    expect(db.turnsFor(row.id)).toMatchObject([{ n: 1, origin: "hive", label: null, outcome: null }]);
    committer.handlers.onSessionCreated();
    await committer.end({ kind: "ok", report: message });
    await waitFor(() => hive.card(id).lane === "done");
    expect(db.getSession(row.id)).toMatchObject({ turnRunning: false, existsYet: true });
    expect(db.turnsFor(row.id)).toMatchObject([{ outcome: "report: done" }]);
    expect(hive.card(id).sessionCount).toBe(db.sessionsFor(id).length);

    // On the Done card, the committer is listed with its feed, and can't be resumed: its worktree is gone.
    transcripts.put(row.id, [{
      type: "assistant", uuid: "m1", session_id: row.id, parent_tool_use_id: null, parent_agent_id: null,
      message: { role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "text", text: "Printers get their own font size" }] },
    }], "Commit message: font size");
    expect((await hive.sessionList(id)).at(-1)).toMatchObject({ id: row.id, role: "committer", lane: "ship", transcript: "there" });
    const feed = await hive.sessionFeed(id, row.id);
    expect(feed).toMatchObject({
      cwd: worktree, resumable: false,
      notResumable: "The worktree is gone, and Claude Code files a session under the folder it ran in.",
    });
    expect(feed.entries.map((e) => e.kind)).toEqual(["text"]);
  });

  it("clears a committer cut off by a restart without a line of its own, and keeps the landing's cut-off line", async () => {
    const { id } = await inShip();
    await hive.land(id, {});
    await waitFor(() => turnsOf("committer").length === 1);
    const row = db.sessionsFor(id).find((s) => s.role === "committer")!;
    expect(db.getCard(id)!.state).toBe("working");

    const restarted = newHive();
    restarted.recoverAfterRestart();
    await waitFor(() => restarted.card(id).chat.at(-1)?.kind === "error");
    expect(db.getSession(row.id)!.turnRunning).toBe(false);
    expect(db.turnsFor(row.id)).toMatchObject([{ outcome: "cut off" }]);
    const errors = restarted.card(id).chat.filter((c) => c.kind === "error");
    expect(errors).toMatchObject([{ message: "Landing was cut off. Nothing reached main.", actions: ["retry"] }]);
    expect(turnsOf("committer")).toHaveLength(1); // never resumed
    restarted.close();
  });
});

// docs/specs/2026-11-30-turns-that-hit-the-plan-s-usage-limit.md, Ship's committer. Cards go straight into Ship on a
// branch of their own, as in queue.test.ts; the hive's own waits run on a captured timer, fired by hand.
describe("Ship's committer and Claude's API", { timeout: 30_000 }, () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let hive: Hive;
  let repo: TempRepo;
  let format: ReturnType<typeof makeSpecFormat>;
  let base: string;
  let bare: string;
  let projectId: string;
  let n = 0;
  let timers: { ms: number; fn: () => void; done: boolean }[];
  const RESET = new Date(Date.now() + 72 * 60_000).toISOString();
  const LIMIT_TEXT = "You've hit your 5-hour limit · resets 3:50pm (Europe/Copenhagen)";

  const role = (name: string): Role =>
    ({ name, model: "opus", kind: name === "committer" ? "one-off" : "work", instructions: `Be the ${name}.` });
  const timer: Schedule = (ms, fn) => {
    const t = { ms, fn, done: false };
    timers.push(t);
    return () => (t.done = true);
  };
  const fire = (ms: number) => {
    const t = timers.find((x) => !x.done && x.ms === ms);
    if (!t) throw new Error(`No ${ms} ms timer is pending`);
    t.done = true;
    t.fn();
  };
  const setup: SetupReport = {
    status: "done", reason: null, copied: [], leftOut: [], installed: "", start: [], test: "", shared: [], notes: "", data: null,
  };
  const report = (subject: string) => ({ status: "done", blockedReason: null, subject, body: "" });
  const limitHit: TurnOutcome = {
    kind: "error", message: LIMIT_TEXT,
    apiError: { kind: "limit", error: "rate_limit", text: LIMIT_TEXT, limit: { type: "five_hour", resetsAt: RESET } },
  };
  const overloaded: TurnOutcome = {
    kind: "error", message: "API Error: Overloaded", apiError: { kind: "passing", error: "overloaded", text: "API Error: Overloaded" },
  };

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    repo.git("config", "maintenance.auto", "false");
    repo.git("config", "gc.auto", "0");
    base = mkdtempSync(join(tmpdir(), "hive-limit-ship-"));
    bare = join(base, "origin.git");
    sh(base, "init", "-q", "--bare", "-b", "main", bare);
    repo.git("remote", "add", "origin", bare);
    repo.git("push", "-q", "origin", "main");
    timers = [];
    hive = new Hive({
      db, hub: (hub = new EventHub()), git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-30", ports: fakePorts(), apps: fakeApps(), timer,
    });
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    vi.useRealTimers();
    hive.close();
    repo.cleanup();
    format.cleanup();
    rmSync(base, { recursive: true, force: true });
    db.close();
  });

  const committers = () => runner.turns.filter((t) => t.request.role.name === "committer");
  const shipChat = (id: string) =>
    db.chatFor(id, "ship").map((c) => (c.kind === "message" ? c.text : `ERROR ${c.message} [${c.actions.join(",")}]`));
  const originLog = () => sh(bare, "log", "--format=%s", "main").split("\n");

  function inShipQuick(file: string): { id: string } {
    const card = hive.createCard(projectId, `Change ${file}`, `Write ${file}.`);
    const branch = `hive/l${++n}`;
    const worktree = join(base, `l${n}`);
    repo.git("worktree", "add", "-q", "-b", branch, worktree, "main");
    writeFileSync(join(worktree, file), `${file}\n`);
    sh(worktree, "add", "-A");
    sh(worktree, "commit", "-q", "-m", `write ${file}`);
    db.updateCard(card.id, { lane: "ship", state: "needs-you", worktreePath: worktree, branch, setup });
    return { id: card.id };
  }

  it("waits in Ship when the committer hits the limit, lets the next card wait too, and lands both with their own messages", async () => {
    const a = inShipQuick("a.txt");
    const b = inShipQuick("b.txt");
    await hive.land(a.id, {});
    await waitFor(() => committers().length === 1);
    await hive.land(b.id, {});
    await committers()[0]!.end(limitHit);
    await waitFor(() => db.getCard(b.id)!.waiting !== null);

    expect(originLog()).toEqual(["init"]); // nothing reached main
    expect(hive.card(a.id)).toMatchObject({ lane: "ship", state: "working", landing: false, waiting: { kind: "limit", name: "5-hour limit" } });
    expect(db.getCard(a.id)).toMatchObject({ landing: null, waiting: { kind: "limit", what: "landing", started: true } });
    expect(shipChat(a.id).at(-1)).toBe(
      `The committer hit the 5-hour limit, so nothing has reached main. Landing carries on by itself ${resetWhen(RESET)}, or as soon as the limit lifts.`);
    expect(shipChat(a.id).some((l) => l.startsWith("The commit message was written from the card"))).toBe(false);
    // The lock went to the next card, whose turn came while the limit held: it waits without its committer.
    expect(committers()).toHaveLength(1);
    expect(db.getCard(b.id)).toMatchObject({ state: "working", queueTicket: null, waiting: { kind: "limit", what: "landing", started: false } });
    expect(shipChat(b.id).at(-1)).toBe(
      `The 5-hour limit holds, so the committer doesn't start yet. Landing carries on by itself ${resetWhen(RESET)}, or as soon as the limit lifts.`);
    expect(hive.limitWaiting()).toBe(2);
    expect(hive.forYou().items).toEqual([]);

    hive.retryAll();
    expect(shipChat(a.id)).toContain("You pressed Retry all. Landing carries on.");
    await waitFor(() => committers().length === 2);
    // The card that waited longest presses first.
    expect(db.getSession(committers()[1]!.request.sessionId)!.cardId).toBe(a.id);
    await committers()[1]!.end({ kind: "ok", report: report("Land A") });
    await waitFor(() => committers().length === 3);
    await committers()[2]!.end({ kind: "ok", report: report("Land B") });
    await waitFor(() => hive.card(b.id).lane === "done");
    expect(originLog()).toEqual(["Land B", "Land A", "init"]);
    expect([...shipChat(a.id), ...shipChat(b.id)].some((l) => l.startsWith("The commit message was written from the card"))).toBe(false);
  });

  it("stops a landing that waits for the limit when you press Stop, with Retry", async () => {
    const a = inShipQuick("a.txt");
    await hive.land(a.id, {});
    await waitFor(() => committers().length === 1);
    await committers()[0]!.end(limitHit);
    await waitFor(() => db.getCard(a.id)!.waiting !== null);
    await hive.stop(a.id);
    expect(shipChat(a.id).at(-1)).toBe("ERROR Landing was stopped while it waited for the 5-hour limit. Nothing reached main. [retry]");
    expect(hive.card(a.id)).toMatchObject({ state: "needs-you", waiting: null });
  });

  it("tries an overloaded committer again inside the landing, then stops with Retry and no fallback", async () => {
    const a = inShipQuick("a.txt");
    const activity: { text: string | null; wait?: true }[] = [];
    hub.subscribe((e) => {
      if (e.type === "chat.activity" && e.cardId === a.id) activity.push({ text: e.text, ...(e.wait ? { wait: true } : {}) });
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now());
    await hive.land(a.id, {});
    const waits = [30_000, 120_000, 300_000];
    for (let i = 0; i < 4; i++) {
      await waitFor(() => committers().length === i + 1);
      await committers()[i]!.end(overloaded);
      if (i === 3) break;
      await waitFor(() => timers.some((t) => !t.done && t.ms === waits[i]));
      // The landing keeps the project's lock meanwhile, and the card reads ▶ working.
      expect(hive.card(a.id)).toMatchObject({ state: "working", landing: true, waiting: null });
      vi.setSystemTime(Date.now() + waits[i]!);
      fire(waits[i]!);
    }
    await waitFor(() => hive.card(a.id).state === "needs-you");
    const chat = shipChat(a.id);
    expect(chat).toEqual(expect.arrayContaining([
      "Claude's API is overloaded. Trying the committer again in 30 s, retry 1 of 3.",
      "Still overloaded. Trying again in 2 min, retry 2 of 3.",
      "Still overloaded. Trying again in 5 min, retry 3 of 3.",
    ]));
    expect(chat.at(-1)).toBe(
      "ERROR Landing didn't finish: the committer failed 4 times in 8 min, Claude's API is overloaded. Nothing reached main. [retry]");
    expect(chat.some((l) => l.startsWith("The commit message was written from the card"))).toBe(false);
    // The retry line is flagged as a wait; the null that clears it is not.
    expect(activity.slice(0, 2)).toEqual([{ text: "Trying the committer again in 30 s", wait: true }, { text: null }]);
    expect(originLog()).toEqual(["init"]);
  });

  it("stops on a committer's other API failure, and still falls back for no report and the time limit", async () => {
    const a = inShipQuick("a.txt");
    await hive.land(a.id, {});
    await waitFor(() => committers().length === 1);
    await committers()[0]!.end({
      kind: "error", message: "Not logged in · Please run /login",
      apiError: { kind: "other", error: "authentication_failed", text: "Not logged in · Please run /login" },
    });
    await waitFor(() => hive.card(a.id).state === "needs-you");
    expect(shipChat(a.id).at(-1)).toBe(
      "ERROR Landing didn't finish: the committer failed: Not logged in · Please run /login. Nothing reached main. [retry]");
    expect(originLog()).toEqual(["init"]);

    // No report: the message from the card, as before.
    await hive.retry(a.id);
    await waitFor(() => committers().length === 2);
    await committers()[1]!.end({ kind: "ok", report: undefined });
    await waitFor(() => hive.card(a.id).lane === "done");
    expect(shipChat(a.id).some((l) => l.startsWith("The commit message was written from the card: the session returned no message."))).toBe(true);

    // The time limit: the committer's turn is stopped, and the card's message lands.
    const b = inShipQuick("b.txt");
    await hive.land(b.id, {});
    await waitFor(() => committers().length === 3);
    await committers()[2]!.end({ kind: "ok", interrupted: true });
    await waitFor(() => hive.card(b.id).lane === "done");
    expect(shipChat(b.id).some((l) => l === "The commit message was written from the card: the session took longer than 3 minutes.")).toBe(true);
  });
});
