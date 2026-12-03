import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { makeRepo, type TempRepo } from "../testing.js";
import { putBack, setAside } from "./localData.js";

let repo: TempRepo;
let tmp: string;
let folder: string;
const w = (rel: string, text: string) => {
  mkdirSync(dirname(join(repo.root, rel)), { recursive: true });
  writeFileSync(join(repo.root, rel), text);
};
const r = (rel: string) => readFileSync(join(repo.root, rel), "utf8");
const has = (rel: string) => {
  try {
    lstatSync(join(repo.root, rel));
    return true;
  } catch {
    return false;
  }
};

beforeEach(() => {
  repo = makeRepo();
  tmp = mkdtempSync(join(tmpdir(), "hive-aside-"));
  folder = join(tmp, "card");
  writeFileSync(join(repo.root, ".gitignore"), "data/\n*.db\nnode_modules/\ndist/\n.env\nuploads/\n.claude/worktrees/\nlink\n");
  writeFileSync(join(repo.root, "tracked.txt"), "t1\n");
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "ignore");
  w("data/dev.db", "original");
  w("uploads/a.png", "A");
});
afterEach(() => {
  repo.cleanup();
  rmSync(tmp, { recursive: true, force: true });
});

describe("local data set aside and put back", () => {
  it("brings a changed file back byte for byte, and a deleted one", async () => {
    w(".env", "SECRET=1");
    await setAside(repo.root, folder);
    w("data/dev.db", "changed");
    rmSync(join(repo.root, ".env"));
    await putBack(repo.root, folder);
    expect(r("data/dev.db")).toBe("original");
    expect(r(".env")).toBe("SECRET=1");
    expect(existsSync(folder)).toBe(false);
  });

  it("removes ignored files that appeared, at the root and inside a listed folder", async () => {
    await setAside(repo.root, folder);
    w("new.db", "x");
    w("uploads/b.png", "B");
    w("data/extra.db", "y");
    await putBack(repo.root, folder);
    expect(has("new.db")).toBe(false);
    expect(has("uploads/b.png")).toBe(false);
    expect(has("data/extra.db")).toBe(false);
    expect(r("uploads/a.png")).toBe("A");
  });

  it("removes only unlisted children of a folder that holds a listed entry", async () => {
    repo.git("rm", "-q", "--cached", ".gitignore");
    writeFileSync(join(repo.root, ".gitignore"), "x/*.db\n");
    repo.git("add", ".gitignore");
    repo.git("commit", "-q", "-m", "ignore x");
    w("x/keep.db", "k");
    await setAside(repo.root, folder);
    w("x/new.db", "n");
    await putBack(repo.root, folder);
    expect(r("x/keep.db")).toBe("k");
    expect(has("x/new.db")).toBe(false);
  });

  it("leaves junk and tracked files alone", async () => {
    w("node_modules/x/index.js", "one");
    w("dist/app.js", "one");
    await setAside(repo.root, folder);
    w("node_modules/x/index.js", "two");
    w("node_modules/y/new.js", "new");
    w("dist/app.js", "two");
    w("dist/other.js", "new");
    w("uploads/node_modules/z.js", "z");
    w("tracked.txt", "t2\n");
    await putBack(repo.root, folder);
    expect(r("node_modules/x/index.js")).toBe("two");
    expect(r("node_modules/y/new.js")).toBe("new");
    expect(r("dist/app.js")).toBe("two");
    expect(r("dist/other.js")).toBe("new");
    expect(r("uploads/node_modules/z.js")).toBe("z");
    expect(r("tracked.txt")).toBe("t2\n");
    expect(existsSync(join(folder, "files", "tracked.txt"))).toBe(false);
  });

  it("puts the data folder back exactly, junk names inside it included", async () => {
    w(".hive-data/.gitignore", "*\n");
    w(".hive-data/hive.db", "original");
    w(".hive-data/demo/README.md", "r");
    await setAside(repo.root, folder);
    w(".hive-data/hive.db", "changed");
    w(".hive-data/demo/.claude/worktrees/card/file", "made by the run");
    w(".hive-data/node_modules/x.js", "x");
    w(".hive-data/run.log", "l");
    await putBack(repo.root, folder);
    expect(r(".hive-data/hive.db")).toBe("original");
    expect(r(".hive-data/demo/README.md")).toBe("r");
    expect(r(".hive-data/.gitignore")).toBe("*\n");
    expect(has(".hive-data/demo/.claude")).toBe(false);
    expect(has(".hive-data/node_modules")).toBe(false);
    expect(has(".hive-data/run.log")).toBe(false);
  });

  it("sets the data folder aside whole when junk is already inside it", async () => {
    w(".hive-data/.gitignore", "*\n");
    w(".hive-data/hive.db", "original");
    w(".hive-data/demo/.claude/worktrees/old/file", "o");
    await setAside(repo.root, folder);
    const { entries } = JSON.parse(readFileSync(join(folder, "entries.json"), "utf8")) as { entries: string[] };
    expect(entries.filter((e) => e.startsWith(".hive-data"))).toEqual([".hive-data/"]);
    rmSync(join(repo.root, ".hive-data/demo/.claude/worktrees/old"), { recursive: true });
    w(".hive-data/demo/.claude/worktrees/new/file", "n");
    await putBack(repo.root, folder);
    expect(r(".hive-data/demo/.claude/worktrees/old/file")).toBe("o");
    expect(has(".hive-data/demo/.claude/worktrees/new")).toBe(false);
    expect(r(".hive-data/hive.db")).toBe("original");
  });

  it("puts the data folder back when the run deleted it, its .gitignore included", async () => {
    w(".hive-data/.gitignore", "*\n");
    w(".hive-data/hive.db", "original");
    await setAside(repo.root, folder);
    rmSync(join(repo.root, ".hive-data"), { recursive: true });
    await putBack(repo.root, folder);
    expect(r(".hive-data/hive.db")).toBe("original");
    expect(r(".hive-data/.gitignore")).toBe("*\n");
  });

  it("never touches .git or .claude/worktrees", async () => {
    w(".claude/worktrees/other/file", "o");
    await setAside(repo.root, folder);
    expect(existsSync(join(folder, "files", ".claude"))).toBe(false);
    w(".claude/worktrees/other/file2", "o2");
    await putBack(repo.root, folder);
    expect(r(".claude/worktrees/other/file")).toBe("o");
    expect(r(".claude/worktrees/other/file2")).toBe("o2");
    expect(existsSync(join(repo.root, ".git", "HEAD"))).toBe(true);
  });

  it("recreates a symlink that leads outside as a symlink", async () => {
    const outside = join(tmp, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "secret.txt"), "s");
    symlinkSync(outside, join(repo.root, "link"));
    await setAside(repo.root, folder);
    expect(lstatSync(join(folder, "files", "link")).isSymbolicLink()).toBe(true);
    rmSync(join(repo.root, "link"));
    await putBack(repo.root, folder);
    expect(lstatSync(join(repo.root, "link")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(repo.root, "link"))).toBe(outside);
    expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("s");
  });

  it("only deletes the folder without entries.json", async () => {
    mkdirSync(join(folder, "files"), { recursive: true });
    writeFileSync(join(folder, "files", "junk"), "j");
    w("new.db", "x");
    w("data/dev.db", "changed");
    await putBack(repo.root, folder);
    expect(existsSync(folder)).toBe(false);
    expect(r("new.db")).toBe("x");
    expect(r("data/dev.db")).toBe("changed");
  });

  it("replaces an earlier copy", async () => {
    w("old.db", "old");
    await setAside(repo.root, folder);
    expect(existsSync(join(folder, "files", "old.db"))).toBe(true);
    rmSync(join(repo.root, "old.db"));
    await setAside(repo.root, folder);
    expect(existsSync(join(folder, "files", "old.db"))).toBe(false);
    expect(existsSync(join(folder, "files", "data", "dev.db"))).toBe(true);
  });

  it("stops when aborted and writes no entries.json", async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(setAside(repo.root, folder, ctl.signal)).rejects.toThrow(/stopped/);
    expect(existsSync(join(folder, "entries.json"))).toBe(false);
  });

  it("writes entries.json even when empty", async () => {
    rmSync(join(repo.root, "data"), { recursive: true });
    rmSync(join(repo.root, "uploads"), { recursive: true });
    await setAside(repo.root, folder);
    expect(JSON.parse(readFileSync(join(folder, "entries.json"), "utf8"))).toEqual({ entries: [] });
  });
});
