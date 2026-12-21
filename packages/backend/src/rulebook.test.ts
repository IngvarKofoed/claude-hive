// A project's rulebook reaching its sessions (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, What a
// session gets): a real Rulebooks on a throwaway repo with a bare origin, and the fake runner's requests.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RULEBOOK_PATH, type RulebookGroup, type SendBackPoint } from "@hive/shared";
import { ProjectChats } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { fakeApps } from "./preview/apps";
import { fakePorts } from "./preview/ports";
import { Rulebooks } from "./rulebook";
import type { Role, TurnRequest } from "./sessions/types";
import { FakeProbe, FakeRunner, keeperReport, makeRepo, makeSpecFormat, waitFor, type TempRepo } from "./testing";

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
const issue = { where: "Design, Storage", problem: "The spec names a settings table that doesn't exist.", guess: "prefs.json" };
const built = (issues: object[] = []) =>
  ({ status: "done", blockedReason: null, summary: "Added fonts.", departures: [], issues, decisions: [] });
const passing = { status: "done", blockedReason: null, summary: "Looks right.", bugs: [], issues: [] };
const noFindings = { status: "done", blockedReason: null, summary: "", findings: [] };
const message = { status: "done", blockedReason: null, subject: "Printers get their own font size", body: "Each printer keeps a size." };
const limit: SendBackPoint = { what: "The limit should be 32, not 24", kind: "spec", why: "The spec says 24." };
const reading = { status: "done", blockedReason: null, reason: "One point changes the spec.", points: [limit] };

const DESIGNER_RULE = "Put test data in every mockup, so each screen opens in the state I need to judge";
const EVERY_RULE = "Ask before adding a new library.";
const BLOCK_HEAD = "# This project's rulebook";
const RIDER_HEAD = "This project's rulebook adds these rules for this job:";
const FORMAT_MD = "# What a spec contains\nWrite a spec.\n";
const ORDER = ["product-owner", "setup", "designer", "spec-writer", "spec-reviewer", "planner", "developer", "reviewer", "committer"];

const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();

describe("the project rulebook in sessions", { timeout: 60_000 }, () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let rulebooks: Rulebooks;
  let hive: Hive;
  let chats: ProjectChats;
  let repo: TempRepo;
  let originDir: string;
  let format: ReturnType<typeof makeSpecFormat>;
  let projectId: string;
  const others: TempRepo[] = [];

  const role = (name: string): Role => ({
    name, model: "opus", kind: ["spec-reviewer", "committer"].includes(name) ? "one-off" : "work",
    instructions: `Be the ${name}.`,
  });

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    runner = new FakeRunner();
    format = makeSpecFormat();
    repo = makeRepo();
    originDir = mkdtempSync(join(tmpdir(), "hive-rulebook-origin-"));
    const bare = join(originDir, "origin.git");
    sh(originDir, "init", "-q", "--bare", "-b", "main", bare);
    repo.git("remote", "add", "origin", bare);
    repo.git("push", "-q", "origin", "main");
    repo.git("fetch", "-q", "origin");
    rulebooks = new Rulebooks({ db, hub, git, roleOrder: () => ORDER, log: () => {} });
    chats = new ProjectChats({ db, hub, runner, role, log: () => {}, rulebook: (id) => rulebooks.get(id) });
    hive = new Hive({
      db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: format.dir,
      today: () => "2026-11-30", ports: fakePorts(), apps: fakeApps(), rulebooks, chats,
    });
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    hive.close();
    repo.cleanup();
    others.splice(0).forEach((r) => r.cleanup());
    rmSync(originDir, { recursive: true, force: true });
    format.cleanup();
    db.close();
  });

  const turnsOf = (roleName: string) => runner.turns.filter((t) => t.request.role.name === roleName);
  const lastOf = (roleName: string) => turnsOf(roleName).at(-1)!;
  const firstRequest = (roleName: string): TurnRequest =>
    roleName === "setup" ? runner.setupTurns[0]!.request : turnsOf(roleName)[0]!.request;

  async function save(groups: RulebookGroup[], id = projectId) {
    const result = await rulebooks.save(id, { groups, seen: rulebooks.get(id)?.blob ?? null });
    expect(result.kind).toBe("saved");
  }

  /** A card in Refine, its product owner's first turn ended with a brief. */
  async function inRefine(id = projectId) {
    const card = hive.createCard(id, "Font", "Make the printer font adjustable.");
    await hive.moveCard(card.id, "refine");
    await waitFor(() => hive.card(card.id).setup?.status === "done");
    const po = lastOf("product-owner");
    await po.request.hiveTools!.writeBrief!(brief);
    po.handlers.onSessionCreated();
    await po.end();
    return card.id;
  }

  /** From Refine through Spec, Plan, Build and Check to Try it; the developer reports `issues`, judged no-change. */
  async function toTryIt(id: string, issues: object[] = []) {
    await hive.good(id, { skipMockup: true });
    const writer = lastOf("spec-writer");
    const detail = hive.card(id);
    writeFileSync(join(detail.worktreePath!, detail.spec!.path), "# Printer font size\n\nThe limit is 24.\n");
    writer.handlers.onSessionCreated();
    await writer.end();
    hive.review(id);
    await lastOf("spec-reviewer").end({ kind: "ok", report: noFindings });
    await hive.signoff(id);
    await lastOf("planner").end({ kind: "ok", report: plan });
    await waitFor(() => turnsOf("developer").length === 1);
    const developer = lastOf("developer");
    developer.handlers.onSessionCreated();
    writeFileSync(join(detail.worktreePath!, "fonts.txt"), "12 pt\n");
    await developer.end({ kind: "ok", report: built(issues) });
    await waitFor(() => turnsOf("reviewer").length === 1);
    const writerTurns = turnsOf("spec-writer").length;
    await lastOf("reviewer").end({ kind: "ok", report: passing });
    let keeperMessage: string | null = null;
    if (issues.length) {
      await waitFor(() => turnsOf("spec-writer").length === writerTurns + 1);
      const keeper = lastOf("spec-writer");
      keeperMessage = keeper.request.message;
      await keeper.end({ kind: "ok", report: keeperReport(keeper.request.message) });
    }
    await waitFor(() => hive.card(id).lane === "tryit");
    return { keeperMessage };
  }

  /** Send back with a spec point: the pick's message, then the amendment's. */
  async function sendBack(id: string) {
    await hive.feedback(id, { text: "The limit should be 32, not 24." });
    const reader = lastOf("spec-writer");
    const before = turnsOf("spec-writer").length;
    await reader.end({ kind: "ok", report: reading });
    await waitFor(() => turnsOf("spec-writer").length > before);
    return { pick: reader.request.message, amendment: lastOf("spec-writer").request.message };
  }

  /** Accept and land: the committer's request. */
  async function land(id: string) {
    db.updateCard(id, { setup: { ...hive.card(id).setup!, test: "echo tests ok" } });
    await hive.accept(id);
    await hive.land(id, {});
    await waitFor(() => turnsOf("committer").length === 1);
    const committer = lastOf("committer");
    await committer.end({ kind: "ok", report: message });
    await waitFor(() => hive.card(id).lane === "done");
    return committer.request;
  }

  /** A project chat's first turn, then its idea draft's message. */
  async function chatAndDraft() {
    const { id } = chats.create(projectId, "How does a card move from Build to Check? I'm curious.");
    const turn = runner.last;
    turn.handlers.onSessionCreated();
    turn.handlers.onTextBlock("Through board/moves.ts.");
    await turn.end();
    chats.draft(id);
    return { chat: turn.request, draft: runner.last.request.message };
  }

  it("gives a designer rule to the designer of a card that was already in Refine, and to no other role or project", async () => {
    const cardId = await inRefine();
    const second = makeRepo();
    others.push(second);
    await hive.addProject(second.root);
    const secondId = hive.board().projects.find((p) => p.id !== projectId)!.id;
    const secondCard = await inRefine(secondId);

    await save([{ role: "designer", rules: [DESIGNER_RULE] }]);
    // The product owner talks on after the Save: still no rules for it.
    hive.sendMessage(cardId, "One more thing.");
    await lastOf("product-owner").end();
    await hive.good(cardId);
    await waitFor(() => turnsOf("designer").length === 1);
    const designer = lastOf("designer").request;
    expect(designer.extraInstructions).toBe(
      [
        BLOCK_HEAD,
        "",
        "The person's own rules for this project, from docs/hive/rulebook.md on main. Follow them.",
        "Where one disagrees with your instructions above about how to do the work, the rule wins.",
        "No rule changes which files you may change, the report you end with, or that you ask",
        "questions only with AskUserQuestion: there, your instructions above win.",
        "When you hand work to a subagent, put the rules that bear on its work in its brief:",
        "subagents don't get this block.",
        "",
        `- ${DESIGNER_RULE}`,
      ].join("\n"),
    );
    // The product owner on the same card, before and after the Save, knows nothing of it.
    expect(turnsOf("product-owner").length).toBe(3); // this card's two turns and the second project's one
    for (const turn of turnsOf("product-owner")) expect(turn.request.extraInstructions).toBeUndefined();

    // A designer in another project gets no block.
    await hive.good(secondCard);
    await waitFor(() => turnsOf("designer").length === 2);
    expect(lastOf("designer").request.extraInstructions).toBeUndefined();
  });

  it("gives every-role rules to every session of the project, and a role's own rules only to that role", async () => {
    await save([
      { role: null, rules: [EVERY_RULE] },
      { role: "designer", rules: [DESIGNER_RULE] },
      { role: "planner", rules: ["Plan in small steps."] },
    ]);
    const mockupCard = await inRefine();
    await hive.good(mockupCard);
    await waitFor(() => turnsOf("designer").length === 1);
    const cardId = await inRefine();
    await toTryIt(cardId);
    const committer = await land(cardId);
    const { chat } = await chatAndDraft();

    const requests: [string, TurnRequest][] = [
      ...["setup", "product-owner", "designer", "spec-writer", "spec-reviewer", "planner", "developer", "reviewer"]
        .map((name): [string, TurnRequest] => [name, firstRequest(name)]),
      ["committer", committer],
      ["project-chat", chat],
    ];
    for (const [name, request] of requests) {
      const extra = request.extraInstructions ?? "";
      expect(extra, name).toContain(`${BLOCK_HEAD}\n`);
      expect(extra.endsWith(
        `- ${EVERY_RULE}${name === "designer" ? `\n- ${DESIGNER_RULE}` : name === "planner" ? "\n- Plan in small steps." : ""}`,
      ), name).toBe(true);
    }
    // The spec format comes first, the rules after it.
    expect(firstRequest("spec-writer").extraInstructions!.startsWith(`${FORMAT_MD}\n\n${BLOCK_HEAD}\n`)).toBe(true);
    expect(firstRequest("planner").extraInstructions!.startsWith(`${FORMAT_MD}\n\n${BLOCK_HEAD}\n`)).toBe(true);
  });

  it("leaves every request and rider message as before when the project has no rulebook", async () => {
    const mockupCard = await inRefine();
    await hive.good(mockupCard);
    await waitFor(() => turnsOf("designer").length === 1);
    const cardId = await inRefine();
    const { keeperMessage } = await toTryIt(cardId, [issue]);
    const { pick, amendment } = await sendBack(cardId);
    const { chat, draft } = await chatAndDraft();

    for (const name of ["setup", "product-owner", "designer", "spec-reviewer", "developer", "reviewer"]) {
      expect(firstRequest(name).extraInstructions, name).toBeUndefined();
    }
    expect(firstRequest("spec-writer").extraInstructions).toBe(FORMAT_MD);
    expect(firstRequest("planner").extraInstructions).toBe(FORMAT_MD);
    // A chat turn's only extra instructions name its scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md).
    expect(chat.extraInstructions).toMatch(/^# Your scratch folder\n[^\n]+: this chat's own folder\. Make, change and delete files here, and only here\.\nYou can now make files here, whatever you said earlier\.$/);
    expect(keeperMessage!.startsWith("Be the spec-keeper.\n\nCheck passed. Judge these spec issues:\n")).toBe(true);
    expect(pick.startsWith("Be the feedback-reader.\n\nThe person tried the card's build in Try it")).toBe(true);
    expect(amendment.startsWith("Be the spec-amender.\n\nThis is Amendment 1 to the signed-off spec")).toBe(true);
    expect(draft.startsWith("Be the idea-draft.\n\nIdeas already made from this chat:\n")).toBe(true);
    for (const text of [keeperMessage!, pick, amendment, draft]) expect(text).not.toContain("rulebook");
  });

  it("puts a rider role's own rules right after its instructions, and never repeats every role's", async () => {
    await save([
      { role: null, rules: [EVERY_RULE] },
      { role: "spec-keeper", rules: ["Judge strictly."] },
      { role: "feedback-reader", rules: ["Read generously."] },
      { role: "spec-amender", rules: ["Change as little as you can."] },
      { role: "idea-draft", rules: ["Titles under six words."] },
    ]);
    const cardId = await inRefine();
    const { keeperMessage } = await toTryIt(cardId, [issue]);
    const { pick, amendment } = await sendBack(cardId);
    const { draft } = await chatAndDraft();

    const rider = (rule: string) =>
      `${RIDER_HEAD}\n\n- ${rule}\n\nNo rule changes which files you may change, the report you end with, or how you may ` +
      "ask questions: there, your instructions above win.\n\n";
    expect(keeperMessage!.startsWith(`Be the spec-keeper.\n\n${rider("Judge strictly.")}Check passed.`)).toBe(true);
    expect(pick.startsWith(`Be the feedback-reader.\n\n${rider("Read generously.")}The person tried`)).toBe(true);
    expect(amendment.startsWith(`Be the spec-amender.\n\n${rider("Change as little as you can.")}This is Amendment 1`)).toBe(true);
    expect(draft.startsWith(`Be the idea-draft.\n\n${rider("Titles under six words.")}Ideas already made`)).toBe(true);
    for (const text of [keeperMessage!, pick, amendment, draft]) expect(text).not.toContain(EVERY_RULE);
    // The rider roles' rules ride only in their messages, never in a session's system prompt.
    for (const turn of [...runner.turns, ...runner.setupTurns]) {
      expect(turn.request.extraInstructions ?? "").not.toContain("Judge strictly.");
    }
  });

  it("reads a project's rulebook when it's added, and forgets it when it's removed", async () => {
    const third = makeRepo();
    others.push(third);
    mkdirSync(join(third.root, "docs", "hive"), { recursive: true });
    writeFileSync(join(third.root, RULEBOOK_PATH), "## Every role\n\n- Be kind.\n");
    third.git("add", "-A");
    third.git("commit", "-q", "-m", "A rulebook by hand");
    await hive.addProject(third.root);
    const id = hive.board().projects.find((p) => p.id !== projectId)!.id;
    await waitFor(() => rulebooks.get(id) !== null);
    expect(rulebooks.get(id)!.groups).toEqual([{ role: null, rules: ["Be kind."] }]);
    expect(readFileSync(join(third.root, RULEBOOK_PATH), "utf8")).toContain("Be kind.");

    await hive.removeProject(id);
    expect(rulebooks.get(id)).toBeNull();
  });
});
