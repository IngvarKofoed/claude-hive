// A project chat's scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md): the folder and
// its instructions, permissions inside it, files per reply, keeping Files current, and deleting.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatItem, HiveEvent } from "@hive/shared";
import { ProjectChats, SCRATCH_RELIST_MS } from "./chats";
import { HiveDb } from "./db";
import { EventHub } from "./events";
import * as git from "./git";
import { Hive } from "./hive";
import { FakeProbe, FakeRunner, makeRepo, settle, type TempRepo } from "./testing";

const role = (name: string) => ({ name, model: "opus", kind: "conversation", instructions: `Be ${name}.` });
const signal = () => new AbortController().signal;

describe("a project chat's scratch folder", () => {
  let db: HiveDb;
  let hub: EventHub;
  let runner: FakeRunner;
  let chats: ProjectChats;
  let hive: Hive;
  let events: HiveEvent[];
  let repo: TempRepo;
  let dataDir: string;
  let projectId: string;

  beforeEach(async () => {
    db = new HiveDb(":memory:");
    hub = new EventHub();
    runner = new FakeRunner();
    events = [];
    hub.subscribe((e) => events.push(e));
    dataDir = realpathSync(mkdtempSync(join(tmpdir(), "hive-data-")));
    chats = new ProjectChats({
      db, hub, runner, role, log: () => {}, dataDir,
      rulebook: () => ({ path: "docs/hive/rulebook.md", blob: "b", groups: [{ role: null, rules: ["Be brief."] }], unread: 0, changed: null }),
    });
    hive = new Hive({ db, hub, git, runner, probe: new FakeProbe(), role, log: () => {}, specFormatDir: "/nonexistent", chats });
    repo = makeRepo();
    await hive.addProject(repo.root);
    projectId = hive.board().projects[0]!.id;
  });
  afterEach(() => {
    vi.useRealTimers();
    repo.cleanup();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  const messages = (chatId: string) =>
    chats.detail(chatId).chat.filter((i): i is Extract<ChatItem, { kind: "message" }> => i.kind === "message");
  const filesEvents = (chatId: string) =>
    events.filter((e) => e.type === "projectChat.files" && e.chatId === chatId).length;

  describe("the folder and its instructions", () => {
    it("gives a chat turn its folder as addDirs, named before the rulebook block", () => {
      const { id } = chats.create(projectId, "Draw a cell.");
      const dir = join(dataDir, "chats", id);
      expect(existsSync(dir)).toBe(true);
      const request = runner.last.request;
      expect(request.addDirs).toEqual([dir]);
      const extra = request.extraInstructions!;
      expect(extra.startsWith(`# Your scratch folder\n${dir}: this chat's own folder. Make, change and delete files here, and only here.`)).toBe(true);
      expect(extra).toContain("You can now make files here, whatever you said earlier.");
      expect(extra.indexOf("# Your scratch folder")).toBeLessThan(extra.indexOf("Be brief."));
    });

    it("gives an existing chat's next turn the folder too, and a draft turn neither", async () => {
      const { id } = chats.create(projectId, "Hi.");
      runner.last.handlers.onTextBlock("Hello.");
      await runner.last.end();
      chats.send(id, "Again.");
      expect(runner.last.request.addDirs).toEqual([chats.scratchDir(id)]);
      expect(runner.last.request.extraInstructions).toContain("# Your scratch folder");
      await runner.last.end();
      chats.draft(id);
      expect(runner.last.request.addDirs).toBeUndefined();
      expect(runner.last.request.extraInstructions ?? "").not.toContain("scratch folder");
    });
  });

  describe("permissions", () => {
    it("allows a file tool inside the folder, and denies one in the checkout, Bash, and a symlink out", async () => {
      const { id } = chats.create(projectId, "Hi.");
      const dir = chats.scratchDir(id);
      const ask = (tool: string, input: Record<string, unknown>) => runner.last.handlers.canUseTool(tool, input, signal());
      await expect(ask("Write", { file_path: join(dir, "cell.svg") })).resolves.toMatchObject({ behavior: "allow" });
      await expect(ask("Edit", { file_path: join(dir, "new", "deep", "a.txt") })).resolves.toMatchObject({ behavior: "allow" });
      await expect(ask("NotebookEdit", { notebook_path: join(dir, "n.ipynb") })).resolves.toMatchObject({ behavior: "allow" });
      const denied = `A project chat writes only in its scratch folder, ${dir}. Run that there, or ask the person.`;
      await expect(ask("Write", { file_path: join(repo.root, "README.md") })).resolves.toEqual({ behavior: "deny", message: denied });
      await expect(ask("Write", { file_path: join(dir, "..", "escape.txt") })).resolves.toMatchObject({ behavior: "deny" });
      await expect(ask("Bash", { command: `touch ${dir}/x` })).resolves.toEqual({ behavior: "deny", message: denied });
      symlinkSync(repo.root, join(dir, "checkout"));
      await expect(ask("Write", { file_path: join(dir, "checkout", "x.txt") })).resolves.toMatchObject({ behavior: "deny" });
    });
  });

  describe("files per reply", () => {
    it("puts the files a turn made or changed on its last reply", async () => {
      const { id } = chats.create(projectId, "Draw.");
      const dir = chats.scratchDir(id);
      writeFileSync(join(dir, "old.txt"), "same");
      await runner.last.end();
      chats.send(id, "Draw a cell.");
      runner.last.handlers.onTextBlock("Drawing it.");
      writeFileSync(join(dir, "cell.svg"), "<svg/>");
      mkdirSync(join(dir, "sub"));
      writeFileSync(join(dir, "sub", "page.html"), "<p>");
      runner.last.handlers.onTextBlock("Done: cell.svg.");
      await runner.last.end();
      const replies = messages(id).filter((m) => m.from === "project-chat");
      expect(replies.at(-1)).toMatchObject({ text: "Done: cell.svg.", files: ["cell.svg", "sub/page.html"] });
      expect(replies.at(-2)!.files).toBeUndefined();
      expect(filesEvents(id)).toBeGreaterThan(0);
    });

    it("adds the hive's message when the turn wrote no reply, and attributes a stopped turn", async () => {
      const { id } = chats.create(projectId, "Draw.");
      writeFileSync(join(chats.scratchDir(id), "a.svg"), "<svg/>");
      writeFileSync(join(chats.scratchDir(id), "b.svg"), "<svg/>");
      void chats.stop(id);
      await runner.last.end({ kind: "ok", interrupted: true } as never);
      expect(messages(id).at(-1)).toMatchObject({ from: "hive", text: "Made or changed 2 files.", files: ["a.svg", "b.svg"] });
    });

    it("never names a deleted file, and strikes a reply's file that's gone since", async () => {
      const { id } = chats.create(projectId, "Draw.");
      const dir = chats.scratchDir(id);
      writeFileSync(join(dir, "gone.txt"), "x");
      await runner.last.end();
      chats.send(id, "Again.");
      rmSync(join(dir, "gone.txt"));
      writeFileSync(join(dir, "keep.svg"), "<svg/>");
      writeFileSync(join(dir, "later.svg"), "<svg/>");
      runner.last.handlers.onTextBlock("Made two.");
      await runner.last.end();
      expect(messages(id).at(-1)!.files).toEqual(["keep.svg", "later.svg"]);
      rmSync(join(dir, "later.svg"));
      expect(messages(id).at(-1)).toMatchObject({ files: ["keep.svg", "later.svg"], filesGone: ["later.svg"] });
    });

    it("attributes nothing on a draft turn", async () => {
      const { id } = chats.create(projectId, "Hi.");
      runner.last.handlers.onTextBlock("Hello.");
      await runner.last.end();
      const before = messages(id).length;
      chats.draft(id);
      writeFileSync(join(chats.scratchDir(id), "sneaky.txt"), "x");
      await runner.last.end({ kind: "ok", report: { status: "done", reason: null, title: "T", text: "X." } });
      expect(messages(id)).toHaveLength(before);
    });

    it("leaves the files off a card's copy of the chat", async () => {
      const { id } = chats.create(projectId, "Draw a cell.");
      writeFileSync(join(chats.scratchDir(id), "cell.svg"), "<svg/>");
      runner.last.handlers.onTextBlock("Drew it.");
      await runner.last.end();
      expect(messages(id).at(-1)!.files).toEqual(["cell.svg"]);
      const card = hive.createCard(projectId, "Cell", "A cell.", id);
      const copy = db.chatFor(card.id, "ideas");
      expect(copy.map((i) => i.kind === "message" && i.text)).toContain("Drew it.");
      expect(JSON.stringify(copy)).not.toContain("cell.svg");
    });
  });

  describe("keeping Files current", () => {
    it("lists the folder at most once a second while the turn runs, and once more at its end", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      const { id } = chats.create(projectId, "Draw.");
      const dir = chats.scratchDir(id);
      const message = () => (runner.last.handlers.onMessage as () => void)();
      writeFileSync(join(dir, "a.txt"), "1");
      message();
      await vi.advanceTimersByTimeAsync(0);
      expect(filesEvents(id)).toBe(1);
      writeFileSync(join(dir, "b.txt"), "1");
      message();
      message();
      await vi.advanceTimersByTimeAsync(SCRATCH_RELIST_MS / 2);
      expect(filesEvents(id)).toBe(1);
      await vi.advanceTimersByTimeAsync(SCRATCH_RELIST_MS);
      expect(filesEvents(id)).toBe(2);
      message(); // nothing changed: no event
      await vi.advanceTimersByTimeAsync(SCRATCH_RELIST_MS * 2);
      expect(filesEvents(id)).toBe(2);
      vi.useRealTimers();
      await runner.last.end();
      expect(filesEvents(id)).toBe(3);
    });

    it("lists the first files and counts the rest, and serves only files inside", async () => {
      const { id } = chats.create(projectId, "Hi.");
      const dir = chats.scratchDir(id);
      writeFileSync(join(dir, "a.svg"), "<svg/>");
      writeFileSync(join(dir, ".env"), "x");
      expect(chats.files(id)).toMatchObject({ files: [{ path: "a.svg", image: true, bytes: 6 }], more: 0, stopped: false });
      expect(chats.scratchFile(id, "a.svg").file).toBe("a.svg");
      expect(() => chats.scratchFile(id, ".env")).toThrow(expect.objectContaining({ status: 404 }));
      expect(() => chats.scratchFile(id, "../x")).toThrow(expect.objectContaining({ status: 404 }));
      expect(chats.list(projectId).chats[0]!.scratchFiles).toBe(1);
      expect(hive.board().chats[0]!.scratchFiles).toBe(1);
    });
  });

  describe("deleting", () => {
    it("removes the folder with the chat, and again after a late write at the turn's end", async () => {
      const { id } = chats.create(projectId, "Draw.");
      const dir = chats.scratchDir(id);
      writeFileSync(join(dir, "a.svg"), "<svg/>");
      const turn = runner.last;
      chats.delete(id);
      expect(existsSync(dir)).toBe(false);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "late.txt"), "x");
      await turn.end();
      await settle();
      expect(existsSync(dir)).toBe(false);
    });

    it("sweeps folders with no chat row at startup, and keeps the rest", async () => {
      const { id } = chats.create(projectId, "Hi.");
      await runner.last.end();
      const stray = join(dataDir, "chats", "no-such-chat");
      mkdirSync(stray, { recursive: true });
      writeFileSync(join(stray, "x"), "x");
      new ProjectChats({ db, hub, runner, role, log: () => {}, dataDir });
      expect(existsSync(stray)).toBe(false);
      expect(existsSync(chats.scratchDir(id))).toBe(true);
    });
  });
});
