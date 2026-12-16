// The Rulebooks cache and Save, on throwaway repos with a bare origin
// (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, The cache and Save).
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RULEBOOK_PATH, type HiveEvent, type RulebookSaveResult } from "@hive/shared";
import type { ProjectRow } from "../db";
import { EventHub } from "../events";
import * as git from "../git";
import { HttpError } from "../hive";
import { makeRepo, type TempRepo } from "../testing";
import { parseRulebook, writeRulebook } from "./format";
import { Rulebooks } from "./index";

const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();

const ORDER = ["product-owner", "designer", "spec-writer", "planner", "developer"];
const DESIGNER_RULE = "Put test data in every mockup, so each screen opens in the state I need to judge";

describe("Rulebooks", { timeout: 30_000 }, () => {
  let repo: TempRepo;
  let originDir: string;
  let bare: string;
  let other: string;
  let project: ProjectRow;
  let events: HiveEvent[];
  let logs: string[];
  let rulebooks: Rulebooks;

  function make(withOrigin: boolean) {
    repo = makeRepo();
    originDir = mkdtempSync(join(tmpdir(), "hive-rulebook-origin-"));
    bare = join(originDir, "origin.git");
    other = join(originDir, "other");
    if (withOrigin) {
      sh(originDir, "init", "-q", "--bare", "-b", "main", bare);
      repo.git("remote", "add", "origin", bare);
      repo.git("push", "-q", "origin", "main");
      repo.git("fetch", "-q", "origin");
    }
    project = { id: "p1", name: "flux", path: repo.root, trustWarning: false, color: "blue", notify: true, notifyPhone: true, icon: null };
    const hub = new EventHub();
    events = [];
    logs = [];
    hub.subscribe((e) => events.push(e));
    rulebooks = new Rulebooks({
      db: {
        getProject: (id: string) => (id === project.id ? project : undefined),
        listProjects: () => [project],
      },
      hub,
      git,
      roleOrder: () => ORDER,
      log: (m) => logs.push(m),
    });
  }

  afterEach(() => {
    rulebooks.stop();
    repo.cleanup();
    rmSync(originDir, { recursive: true, force: true });
  });

  /** Someone else pushes to origin/main from a clone. */
  function pushFromElsewhere(file: string, content: string) {
    if (!existsSync(other)) sh(originDir, "clone", "-q", bare, other);
    sh(other, "pull", "-q", "origin", "main");
    execFileSync("mkdir", ["-p", join(other, file, "..")]);
    writeFileSync(join(other, file), content);
    sh(other, "add", "-A");
    sh(other, "commit", "-q", "-m", `elsewhere: ${file}`);
    sh(other, "push", "-q", "origin", "main");
    return sh(other, "rev-parse", "HEAD");
  }

  const originMain = () => sh(bare, "rev-parse", "refs/heads/main");
  const designerBody = (seen: string | null = null) => ({ groups: [{ role: "designer", rules: [DESIGNER_RULE] }], seen });
  const updates = () => events.filter((e) => e.type === "rulebook.updated");

  async function saveExpectingError(body: unknown): Promise<HttpError> {
    try {
      await rulebooks.save("p1", body);
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      return error as HttpError;
    }
    throw new Error("Save didn't fail");
  }

  describe("with an origin", () => {
    beforeEach(() => make(true));

    it("puts one commit on origin/main that changes only the rulebook, leaving uncommitted changes as they were", async () => {
      const before = originMain();
      writeFileSync(join(repo.root, "app.txt"), "my uncommitted change\n");
      writeFileSync(join(repo.root, "staged.txt"), "staged\n");
      repo.git("add", "staged.txt");
      const status = repo.git("status", "--porcelain");
      const staged = repo.git("diff", "--cached");

      const result = await rulebooks.save("p1", designerBody());

      expect(result.kind).toBe("saved");
      const saved = result as Extract<RulebookSaveResult, { kind: "saved" }>;
      expect(saved.pushed).toBe(true);
      expect(originMain()).toBe(saved.commit);
      expect(sh(bare, "rev-list", "--count", `${before}..main`)).toBe("1");
      expect(sh(bare, "rev-parse", "main^")).toBe(before);
      expect(sh(bare, "diff", "--name-only", before, "main")).toBe(RULEBOOK_PATH);
      expect(sh(bare, "show", `main:${RULEBOOK_PATH}`) + "\n").toBe(writeRulebook(designerBody().groups, ORDER));
      // The checkout: its uncommitted and staged changes stay, and its main doesn't move under them.
      expect(readFileSync(join(repo.root, "app.txt"), "utf8")).toBe("my uncommitted change\n");
      expect(repo.git("status", "--porcelain")).toBe(status);
      expect(repo.git("diff", "--cached")).toBe(staged);
      expect(repo.git("rev-parse", "main")).toBe(before);
      expect(saved.checkout).toBe("it has main checked out with uncommitted changes");
      // The answer and the cache hold the new rulebook.
      expect(saved.rulebook).toMatchObject({
        path: RULEBOOK_PATH, blob: sh(bare, "rev-parse", `main:${RULEBOOK_PATH}`),
        groups: [{ role: "designer", rules: [DESIGNER_RULE] }], unread: 0, changed: { commit: saved.commit },
      });
      expect(rulebooks.get("p1")).toEqual(saved.rulebook);
      expect(updates()).toEqual([{ type: "rulebook.updated", projectId: "p1" }]);
    });

    it("moves your checkout's main when main is checked out clean", async () => {
      const result = (await rulebooks.save("p1", designerBody())) as Extract<RulebookSaveResult, { kind: "saved" }>;
      expect(result.checkout).toBe("updated");
      expect(repo.git("rev-parse", "main")).toBe(result.commit);
      expect(existsSync(join(repo.root, RULEBOOK_PATH))).toBe(true);
    });

    it("saves while local main is ahead of origin, never pushing the local commit, and says why main stays", async () => {
      writeFileSync(join(repo.root, "local.txt"), "local only\n");
      repo.git("add", "-A");
      repo.git("commit", "-q", "-m", "local only");
      const local = repo.git("rev-parse", "main");
      const result = (await rulebooks.save("p1", designerBody())) as Extract<RulebookSaveResult, { kind: "saved" }>;
      expect(result.kind).toBe("saved");
      expect(() => sh(bare, "cat-file", "-e", `${local}^{commit}`)).toThrow();
      expect(sh(bare, "log", "--format=%s", "main")).not.toContain("local only");
      expect(repo.git("rev-parse", "main")).toBe(local);
      expect(result.checkout).toBe("it has commits that aren't in the saved one, so it can't be moved forward");
    });

    it("refuses a rulebook that changed on main since Edit, then Save over it replaces it", async () => {
      await rulebooks.save("p1", designerBody());
      const seen = (await rulebooks.read("p1")).blob;
      const hand = pushFromElsewhere(RULEBOOK_PATH, "# Rulebook\n\n## planner\n\n- Plan small.\n");
      const handAt = sh(other, "log", "-1", "--format=%cI");
      const before = originMain();

      const body = { groups: [{ role: "designer", rules: [DESIGNER_RULE, "Show the empty state too."] }], seen };
      const moved = await rulebooks.save("p1", body);
      expect(moved).toEqual({ kind: "moved", commit: hand, at: handAt });
      expect(originMain()).toBe(before);

      const over = (await rulebooks.save("p1", { ...body, over: true })) as Extract<RulebookSaveResult, { kind: "saved" }>;
      expect(over.kind).toBe("saved");
      expect(sh(bare, "rev-parse", "main^")).toBe(hand);
      const onMain = parseRulebook(sh(bare, "show", `main:${RULEBOOK_PATH}`));
      expect(onMain.groups).toEqual([{ role: "designer", rules: [DESIGNER_RULE, "Show the empty state too."] }]);
    });

    it("rebuilds on a main that moved on other files, without asking", async () => {
      await rulebooks.save("p1", designerBody());
      const seen = rulebooks.get("p1")!.blob;
      pushFromElsewhere("other.txt", "someone else's work\n");
      const result = await rulebooks.save("p1", { groups: [{ role: null, rules: ["Ask first."] }], seen });
      expect(result.kind).toBe("saved");
      expect(sh(bare, "show", "main:other.txt")).toBe("someone else's work");
    });

    it("removes the file from main in one commit when no rule is left", async () => {
      const first = (await rulebooks.save("p1", designerBody())) as Extract<RulebookSaveResult, { kind: "saved" }>;
      const result = (await rulebooks.save("p1", {
        groups: [{ role: "designer", rules: ["  "] }], seen: first.rulebook.blob,
      })) as Extract<RulebookSaveResult, { kind: "saved" }>;
      expect(result.kind).toBe("saved");
      expect(sh(bare, "rev-parse", "main^")).toBe(first.commit);
      expect(sh(bare, "diff", "--name-status", first.commit, "main")).toBe(`D\t${RULEBOOK_PATH}`);
      expect(result.rulebook).toMatchObject({ blob: null, groups: [] });
      expect(rulebooks.get("p1")).toBeNull();
    });

    it("answers same, with no commit, when main already has what was sent", async () => {
      const first = (await rulebooks.save("p1", designerBody())) as Extract<RulebookSaveResult, { kind: "saved" }>;
      const head = originMain();
      const result = await rulebooks.save("p1", designerBody(first.rulebook.blob));
      expect(result).toMatchObject({ kind: "same", rulebook: { blob: first.rulebook.blob } });
      expect(originMain()).toBe(head);
    });

    it("names the changed groups in the commit message", async () => {
      await rulebooks.save("p1", { groups: [{ role: null, rules: ["Ask first."] }, { role: "planner", rules: ["P."] }], seen: null });
      const seen = rulebooks.get("p1")!.blob;
      await rulebooks.save("p1", {
        groups: [{ role: null, rules: ["Ask first.", "Keep it small."] }, { role: "planner", rules: ["P."] }, { role: "designer", rules: ["D."] }],
        seen,
      });
      expect(sh(bare, "log", "-1", "--format=%B", "main").trim()).toBe(
        "Update the hive rulebook\n\nChanged on the hive's Projects page: every role, designer.",
      );
    });

    it("refuses a second Save while one runs", async () => {
      const first = rulebooks.save("p1", designerBody());
      const second = await saveExpectingError(designerBody());
      expect(second.status).toBe(409);
      expect(second.message).toBe("A Save of this rulebook is already under way.");
      expect((await first).kind).toBe("saved");
    });

    it("answers 409 with git's reason when the push fails, and nothing reaches main", async () => {
      const hook = join(bare, "hooks", "pre-receive");
      writeFileSync(hook, "#!/bin/sh\necho 'main is protected' >&2\nexit 1\n");
      chmodSync(hook, 0o755);
      const before = originMain();
      const error = await saveExpectingError(designerBody());
      expect(error.status).toBe(409);
      expect(error.message).toMatch(/main is protected|pre-receive hook declined/);
      expect(originMain()).toBe(before);
      expect(repo.git("rev-parse", "main")).toBe(before);
    });

    it("answers 409 when origin can't be fetched", async () => {
      repo.git("remote", "set-url", "origin", join(originDir, "missing.git"));
      const error = await saveExpectingError(designerBody());
      expect(error.status).toBe(409);
      expect(error.message).toMatch(/^Couldn't fetch origin: /);
    });

    it("answers 400 for a malformed body", async () => {
      for (const body of [null, {}, { groups: "x", seen: null }, { groups: [{ role: 3, rules: [] }], seen: null },
        { groups: [{ role: null, rules: [1] }], seen: null }, { groups: [], seen: 5 }, { groups: [], seen: null, over: false }]) {
        expect((await saveExpectingError(body)).status).toBe(400);
      }
    });

    it("refresh reads origin/main as last fetched and never fetches; a new blob tells the page once", async () => {
      expect(rulebooks.get("p1")).toBeNull(); // before any refresh
      await rulebooks.refresh("p1");
      expect(rulebooks.get("p1")).toBeNull(); // no file
      expect(updates()).toEqual([]);

      const hand = pushFromElsewhere(RULEBOOK_PATH, "## Every role\n\n- Ask first.\n\nA note.\n");
      await rulebooks.refresh("p1");
      expect(rulebooks.get("p1")).toBeNull(); // not fetched yet

      repo.git("fetch", "-q", "origin");
      await rulebooks.refresh("p1");
      expect(rulebooks.get("p1")).toMatchObject({
        groups: [{ role: null, rules: ["Ask first."] }], unread: 1, changed: { commit: hand },
      });
      expect(updates()).toHaveLength(1);
      await rulebooks.refresh("p1");
      expect(updates()).toHaveLength(1);
    });

    it("keeps the last value when git fails, and logs it once", async () => {
      await rulebooks.save("p1", designerBody());
      const held = rulebooks.get("p1");
      project = { ...project, path: join(originDir, "gone") };
      await rulebooks.refresh("p1");
      await rulebooks.refresh("p1");
      expect(rulebooks.get("p1")).toEqual(held);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatch(/^Couldn't read the rulebook of flux: /);
    });

    it("forgets a removed project", async () => {
      await rulebooks.save("p1", designerBody());
      rulebooks.forget("p1");
      expect(rulebooks.get("p1")).toBeNull();
    });

    it("read answers an empty rulebook for a project with no file, and 404 for an unknown project", async () => {
      expect(await rulebooks.read("p1")).toEqual({ path: RULEBOOK_PATH, blob: null, groups: [], unread: 0, changed: null });
      await expect(rulebooks.read("nope")).rejects.toMatchObject({ status: 404 });
    });
  });

  describe("without a remote", () => {
    beforeEach(() => make(false));

    it("refuses while main is checked out with uncommitted changes, and main doesn't move", async () => {
      const before = repo.git("rev-parse", "main");
      writeFileSync(join(repo.root, "app.txt"), "my uncommitted change\n");
      const error = await saveExpectingError(designerBody());
      expect(error.status).toBe(409);
      expect(error.message).toBe(
        "Your checkout has main checked out with uncommitted changes, and without a remote main can only move there. " +
          "Commit or stash them, then Save again.",
      );
      expect(repo.git("rev-parse", "main")).toBe(before);
    });

    it("moves local main to the new commit when main is checked out clean", async () => {
      const before = repo.git("rev-parse", "main");
      const result = (await rulebooks.save("p1", designerBody())) as Extract<RulebookSaveResult, { kind: "saved" }>;
      expect(result).toMatchObject({ kind: "saved", pushed: false, checkout: "updated" });
      expect(repo.git("rev-parse", "main")).toBe(result.commit);
      expect(repo.git("rev-parse", "main^")).toBe(before);
      expect(repo.git("diff", "--name-only", before, "main")).toBe(RULEBOOK_PATH);
    });

    it("refresh reads local main", async () => {
      writeFileSync(join(repo.root, "app.txt"), "hello\n");
      execFileSync("mkdir", ["-p", join(repo.root, "docs", "hive")]);
      writeFileSync(join(repo.root, RULEBOOK_PATH), "## designer\n\n- D.\n");
      repo.git("add", "-A");
      repo.git("commit", "-q", "-m", "rulebook by hand");
      await rulebooks.refresh("p1");
      expect(rulebooks.get("p1")?.groups).toEqual([{ role: "designer", rules: ["D."] }]);
    });
  });
});
