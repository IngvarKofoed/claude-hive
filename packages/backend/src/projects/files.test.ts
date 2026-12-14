import { describe, expect, it } from "vitest";
import { prepareFiles, ProjectFiles, searchFiles } from "./files";

const files = (...paths: string[]) => prepareFiles(paths.map((path) => ({ path, folder: path.endsWith("/") })));
const paths = (r: { entries: { path: string }[] }) => r.entries.map((e) => e.path);

describe("searchFiles", () => {
  it("ranks an exact name, a prefix, a name match, a path match and a subsequence in that order", () => {
    const list = files("zz/abc/q.txt", "a-b-c.txt", "xabcx.txt", "abcd.txt", "abc.md");
    expect(paths(searchFiles(list, "abc", 15))).toEqual(["zz/abc/", "abc.md", "abcd.txt", "xabcx.txt", "zz/abc/q.txt", "a-b-c.txt"]);
    const hits = searchFiles(list, "abc", 15).entries.map((e) => e.hit);
    expect(hits).toEqual([[0, 3], [0, 3], [0, 3], [1, 4], null, null]);
  });

  it("breaks ties by shorter name, shallower path, shorter path, then path", () => {
    const list = files("b/xab", "xab", "a/xab", "ab12", "abz");
    expect(paths(searchFiles(list, "ab", 15))).toEqual(["abz", "ab12", "xab", "a/xab", "b/xab"]);
    expect(paths(searchFiles(files("m/n/ab1", "m/ab2", "ab3x", "ab3"), "ab", 15))).toEqual(["ab3", "m/ab2", "m/n/ab1", "ab3x"]);
    expect(paths(searchFiles(files("dd/ab1", "cc/ab1"), "ab", 15))).toEqual(["cc/ab1", "dd/ab1"]);
  });

  it("puts docs/CONCEPT.md first for conc, with its hit", () => {
    const list = files("docs/CONCEPT.md", "docs/architecture/concepts.md", "README.md");
    const r = searchFiles(list, "conc", 15);
    expect(r.entries[0]).toEqual({ path: "docs/CONCEPT.md", folder: false, hit: [0, 4] });
  });

  it("narrows to a folder at any depth, the folder itself excluded", () => {
    const list = files("docs/CONCEPT.md", "docs/a/contact.md", "src/concept.ts", "docs/x.md");
    expect(paths(searchFiles(list, "docs/con", 15))).toEqual(["docs/CONCEPT.md", "docs/a/contact.md"]);
    expect(paths(searchFiles(list, "DOCS/x", 15))).toEqual(["docs/x.md"]);
  });

  it("lists a folder's direct children, folders first, with natural order and no hit", () => {
    const list = files("docs/b.md", "docs/a10.md", "docs/a2.md", "docs/sub/deep.md", "docs/Zed/");
    const r = searchFiles(list, "docs/", 15);
    expect(paths(r)).toEqual(["docs/sub/", "docs/Zed/", "docs/a2.md", "docs/a10.md", "docs/b.md"]);
    expect(r.entries.every((e) => e.hit === null)).toBe(true);
  });

  it("lists the top folder for an empty query", () => {
    const list = files("z.txt", "docs/a.md", "a.txt", ".env.example");
    expect(paths(searchFiles(list, "", 15))).toEqual(["docs/", ".env.example", "a.txt", "z.txt"]);
  });

  it("limits the answer and counts the rest", () => {
    const list = files(...Array.from({ length: 20 }, (_, i) => `f${i}.txt`));
    const r = searchFiles(list, "f", 15);
    expect(r.entries).toHaveLength(15);
    expect(r.more).toBe(5);
    expect(searchFiles(list, "", 15).more).toBe(5);
  });

  it("matches without regard to case", () => {
    expect(paths(searchFiles(files("README.md"), "readme", 15))).toEqual(["README.md"]);
    expect(paths(searchFiles(files("readme.md"), "README", 15))).toEqual(["readme.md"]);
  });

  it("derives folders from files and keeps a submodule's folder", () => {
    const list = prepareFiles([{ path: "a/b/c.txt", folder: false }, { path: "sub/", folder: true }]);
    expect(searchFiles(list, "", 15).entries).toEqual([
      { path: "a/", folder: true, hit: null },
      { path: "sub/", folder: true, hit: null },
    ]);
    expect(paths(searchFiles(list, "a/", 15))).toEqual(["a/b/"]);
  });

  it("never matches outside the list for ../x or /etc", () => {
    const list = files("x", "etc/passwd", "a/x");
    expect(searchFiles(list, "../x", 15)).toEqual({ entries: [], more: 0 });
    expect(searchFiles(list, "/etc", 15)).toEqual({ entries: [], more: 0 });
    expect(searchFiles(list, "/", 15)).toEqual({ entries: [], more: 0 });
  });
});

describe("ProjectFiles", () => {
  function setup() {
    const calls = { list: [] as string[], tree: [] as string[], base: 0 };
    let clock = 1000;
    let fail = false;
    let release: (() => void) | null = null;
    let hold = false;
    const git = {
      async listFiles(dir: string) {
        calls.list.push(dir);
        if (hold) {
          hold = false;
          await new Promise<void>((r) => (release = r));
        }
        if (fail) throw new Error("boom");
        return [{ path: "a.txt", folder: false }];
      },
      async listTreeFiles(root: string, ref: string) {
        calls.tree.push(`${root}@${ref}`);
        return [{ path: "m.txt", folder: false }];
      },
      async knownBase() {
        calls.base++;
        return "origin/main" as const;
      },
    };
    return {
      calls,
      files: new ProjectFiles(git, () => clock),
      tick: (ms: number) => (clock += ms),
      failing: (v: boolean) => (fail = v),
      hold: () => (hold = true),
      release: () => release?.(),
    };
  }

  it("shares one git run between concurrent callers, and keeps the list for 10 s", async () => {
    const s = setup();
    s.hold();
    const both = Promise.all([s.files.worktree("/w"), s.files.worktree("/w")]);
    await new Promise((r) => setTimeout(r, 10));
    s.release();
    const [a, b] = await both;
    expect(a).toBe(b);
    expect(s.calls.list).toEqual(["/w"]);
    s.tick(9_999);
    await s.files.worktree("/w");
    expect(s.calls.list).toHaveLength(1);
    s.tick(1);
    await s.files.worktree("/w");
    expect(s.calls.list).toHaveLength(2);
  });

  it("keys a worktree by its folder", async () => {
    const s = setup();
    await s.files.worktree("/w1");
    await s.files.worktree("/w2");
    expect(s.calls.list).toEqual(["/w1", "/w2"]);
  });

  it("doesn't keep a failure", async () => {
    const s = setup();
    s.failing(true);
    await expect(s.files.worktree("/w")).rejects.toThrow("boom");
    s.failing(false);
    const list = await s.files.worktree("/w");
    expect(paths(searchFiles(list, "", 15))).toEqual(["a.txt"]);
    expect(s.calls.list).toHaveLength(2);
  });

  it("lists the base through knownBase", async () => {
    const s = setup();
    const list = await s.files.base("/repo");
    expect(paths(searchFiles(list, "", 15))).toEqual(["m.txt"]);
    expect(s.calls.tree).toEqual(["/repo@origin/main"]);
    await s.files.base("/repo");
    expect(s.calls.base).toBe(1);
  });
});
