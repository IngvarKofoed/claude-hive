// The rulebook's git on throwaway repos (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, Save).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeRepo, type TempRepo } from "../testing";
import { blobAt, commitFileOnBase, lastChange, readBlob } from "./rulebook";

const PATH = "docs/hive/rulebook.md";

// The temporary folders commitFileOnBase makes in this file, and only these: other test files save through it in
// parallel workers, so the shared tmpdir can hold their folders at any moment. mkdtemp itself is passed through.
const made = vi.hoisted(() => [] as string[]);
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    mkdtemp: async (...args: Parameters<typeof actual.mkdtemp>) => {
      const dir = await actual.mkdtemp(...args);
      made.push(String(dir));
      return dir;
    },
  };
});

describe("the rulebook's git", () => {
  let repo: TempRepo;
  const g = (...args: string[]) => repo.git(...args);
  beforeEach(() => { repo = makeRepo(); });
  afterEach(() => repo.cleanup());

  function withOrigin(): string {
    const base = mkdtempSync(join(tmpdir(), "hive-origin-"));
    const bare = join(base, "origin.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
    g("remote", "add", "origin", bare);
    g("push", "-q", "origin", "main");
    g("fetch", "-q", "origin", "main");
    return base;
  }

  it("adds a file in folders that don't exist, as one commit on the base", async () => {
    const base = g("rev-parse", "main");
    const message = "Update the hive rulebook\n\nChanged on the hive's Projects page: every role, designer.";
    const r = await commitFileOnBase(repo.root, "main", PATH, "- a rule\n", message);
    if (r.kind !== "commit") throw new Error("expected a commit");
    expect(r.base).toBe(base);
    expect(g("rev-parse", `${r.commit}^`)).toBe(base);
    expect(g("diff", "--name-only", base, r.commit)).toBe(PATH);
    expect(g("show", `${r.commit}:${PATH}`)).toBe("- a rule");
    expect(r.blob).toBe(g("rev-parse", `${r.commit}:${PATH}`));
    expect(g("log", "-1", "--format=%B", r.commit)).toBe(message);
  });

  it("changes and removes a file, and says same when nothing changes", async () => {
    const first = await commitFileOnBase(repo.root, "main", PATH, "one\n", "add");
    if (first.kind !== "commit") throw new Error("expected a commit");
    g("update-ref", "refs/heads/main", first.commit);

    const same = await commitFileOnBase(repo.root, "main", PATH, "one\n", "again");
    expect(same).toEqual({ kind: "same", base: first.commit });

    const changed = await commitFileOnBase(repo.root, "main", PATH, "two\n", "change");
    if (changed.kind !== "commit") throw new Error("expected a commit");
    expect(g("diff", "--name-only", first.commit, changed.commit)).toBe(PATH);
    expect(g("show", `${changed.commit}:${PATH}`)).toBe("two");
    expect(changed.blob).toBe(g("rev-parse", `${changed.commit}:${PATH}`));

    const removed = await commitFileOnBase(repo.root, "main", PATH, null, "remove");
    if (removed.kind !== "commit") throw new Error("expected a commit");
    expect(removed.blob).toBeNull();
    expect(g("rev-parse", `${removed.commit}^`)).toBe(first.commit);
    expect(g("diff", "--name-only", first.commit, removed.commit)).toBe(PATH);
    expect(g("ls-tree", "-r", "--name-only", removed.commit)).not.toContain(PATH);

    expect(await commitFileOnBase(repo.root, "main", "never/there.md", null, "nothing")).toEqual({
      kind: "same", base: first.commit,
    });
  });

  it("leaves HEAD, refs, the index and every working file as they were, and removes its temporary index", async () => {
    writeFileSync(join(repo.root, "README.md"), "changed but not staged\n");
    writeFileSync(join(repo.root, "staged.txt"), "staged\n");
    g("add", "staged.txt");
    const snapshot = () => ({
      head: g("rev-parse", "HEAD"), main: g("rev-parse", "refs/heads/main"), cached: g("diff", "--cached"),
      status: g("status", "--porcelain"), readme: readFileSync(join(repo.root, "README.md"), "utf8"),
      refs: g("for-each-ref"),
    });
    const before = snapshot();
    made.length = 0;
    const r = await commitFileOnBase(repo.root, "main", PATH, "- a rule\n", "msg");
    expect(r.kind).toBe("commit");
    expect(snapshot()).toEqual(before);
    expect(existsSync(join(repo.root, PATH))).toBe(false);
    expect(existsSync(join(repo.root, "docs", "hive"))).toBe(false);
    // Its own temporary index folder, and nothing else made in the call, is gone.
    expect(made).toHaveLength(1);
    expect(made[0]).toContain("hive-rulebook-index-");
    expect(existsSync(made[0]!)).toBe(false);
  });

  it("works from a remote-tracking ref", async () => {
    const base = withOrigin();
    try {
      const r = await commitFileOnBase(repo.root, "origin/main", PATH, "x\n", "msg");
      if (r.kind !== "commit") throw new Error("expected a commit");
      expect(r.base).toBe(g("rev-parse", "origin/main"));
      expect(await blobAt(repo.root, "origin/main", PATH)).toBeNull();
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("blobAt: null for a missing file, the blob for a present one, an error for a missing ref", async () => {
    expect(await blobAt(repo.root, "main", PATH)).toBeNull();
    const r = await commitFileOnBase(repo.root, "main", PATH, "hello\n", "add");
    if (r.kind !== "commit") throw new Error("expected a commit");
    g("update-ref", "refs/heads/main", r.commit);
    expect(await blobAt(repo.root, "main", PATH)).toBe(r.blob);
    await expect(blobAt(repo.root, "origin/main", PATH)).rejects.toThrow();
    await expect(commitFileOnBase(repo.root, "origin/main", PATH, "x", "m")).rejects.toThrow();
  });

  it("readBlob returns the exact content", async () => {
    const text = "- flux: one\n  more of the same rule\n- two\n";
    const r = await commitFileOnBase(repo.root, "main", PATH, text, "add");
    if (r.kind !== "commit" || !r.blob) throw new Error("expected a commit");
    expect(await readBlob(repo.root, r.blob)).toBe(text);
  });

  it("lastChange finds the adding commit, then the deleting one", async () => {
    expect(await lastChange(repo.root, "main", PATH)).toBeNull();
    const add = await commitFileOnBase(repo.root, "main", PATH, "a\n", "add");
    if (add.kind !== "commit") throw new Error("expected a commit");
    g("update-ref", "refs/heads/main", add.commit);
    const found = await lastChange(repo.root, "main", PATH);
    expect(found?.commit).toBe(add.commit);
    expect(Number.isNaN(Date.parse(found!.at))).toBe(false);
    expect(found!.at).toMatch(/^\d{4}-\d\d-\d\dT/);

    const del = await commitFileOnBase(repo.root, "main", PATH, null, "remove");
    if (del.kind !== "commit") throw new Error("expected a commit");
    g("update-ref", "refs/heads/main", del.commit);
    expect((await lastChange(repo.root, "main", PATH))?.commit).toBe(del.commit);
  });
});
