import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { appendFile, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

const run = promisify(execFile);

/** A git failure whose message is safe to show the user (git's reason, trimmed). */
export class GitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitError";
  }
}

const WORKTREES_LINE = ".claude/worktrees/";

interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

async function git(cwd: string, args: string[]): Promise<GitResult> {
  try {
    const { stdout, stderr } = await run("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 });
    return { ok: true, stdout, stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message: string; code?: string };
    if (e.code === "ENOENT") throw new GitError("git is not installed or not on PATH");
    return { ok: false, stdout: e.stdout ?? "", stderr: (e.stderr || e.message).trim() };
  }
}

function reason(stderr: string): string {
  return stderr.replace(/^(fatal|error): /gm, "").trim() || "git failed";
}

/**
 * What git makes of a folder (docs/specs/2026-11-28-folder-autocomplete-and-git-init-when-ad.md): null outside any
 * repo; `insideGitDir` inside a `.git` folder or a bare repo; otherwise the work tree's top, the repo's main checkout
 * (a linked worktree's or a subfolder's repo, never a worktree's folder), whether it's a linked worktree, and whether
 * HEAD has a commit. Every path is real.
 *
 * A linked worktree of a bare repo, of a `--separate-git-dir` repo or of a submodule has no `<checkout>/.git` to find
 * its checkout from, and git itself names the common git dir as its main worktree. Then `mainCheckout` is that
 * folder, and `mainIsWorkTree` is false: it's git's own data, not a folder to add.
 */
export type RepoAt =
  | { insideGitDir: true }
  | {
    insideGitDir: false; top: string; mainCheckout: string; mainIsWorkTree: boolean; linked: boolean; hasCommits: boolean;
  };

/** Ask git what `dir`, an existing folder, is part of. */
export async function repoAt(dir: string): Promise<RepoAt | null> {
  // The first call also works inside git's own data, where --show-toplevel fails, so it settles that case.
  const r = await git(dir, ["rev-parse", "--is-inside-git-dir", "--is-bare-repository", "--git-dir", "--git-common-dir"]);
  if (!r.ok) return null;
  const [insideGitDir, bare, gitDirLine, commonDirLine] = r.stdout.split("\n").map((l) => l.trim());
  if (insideGitDir === "true" || bare === "true") return { insideGitDir: true };
  if (!gitDirLine || !commonDirLine) return null;
  // git prints these relative to `dir` (".git", "../.git") or absolute.
  const gitDir = await realpath(resolve(dir, gitDirLine));
  const commonDir = await realpath(resolve(dir, commonDirLine));
  const t = await git(dir, ["rev-parse", "--show-toplevel"]);
  const topLine = t.stdout.trim();
  if (!t.ok || !topLine) return null;
  const top = await realpath(topLine);
  const hasCommits = (await git(dir, ["rev-parse", "-q", "--verify", "HEAD"])).ok;
  const linked = gitDir !== commonDir;
  let main = { mainCheckout: top, mainIsWorkTree: true };
  if (basename(commonDir) === ".git") main = { mainCheckout: dirname(commonDir), mainIsWorkTree: true };
  else if (linked) main = await mainWorktree(dir, commonDir);
  return { insideGitDir: false, top, ...main, linked, hasCommits };
}

/** The first entry of `git worktree list`: the main worktree, or the bare repo or common git dir when there is none. */
async function mainWorktree(dir: string, commonDir: string): Promise<{ mainCheckout: string; mainIsWorkTree: boolean }> {
  const r = await git(dir, ["worktree", "list", "--porcelain"]);
  const first = r.ok ? r.stdout.split("\n\n")[0]!.split("\n") : [];
  const line = first.find((l) => l.startsWith("worktree "));
  if (!line) return { mainCheckout: commonDir, mainIsWorkTree: false };
  const path = await realpath(line.slice("worktree ".length)).catch(() => line.slice("worktree ".length));
  return { mainCheckout: path, mainIsWorkTree: path !== commonDir && !first.includes("bare") };
}

/**
 * Make `dir` a repo on main with one empty commit, in the user's own git identity: `git init -b main` in a folder
 * that isn't a repo, or HEAD pointed at main in a repo top with no commits. A failed commit leaves the folder as it
 * was: the fresh `.git` is removed, or HEAD goes back to its old ref.
 */
export async function initEmptyRepo(dir: string): Promise<void> {
  const repo = await repoAt(dir);
  if (repo && (repo.insideGitDir || repo.hasCommits || repo.top !== (await realpath(dir)))) {
    throw new GitError(`${dir} is already part of a git repo with commits.`);
  }
  const commit = ["commit", "--allow-empty", "-q", "-m", "Initial commit"];
  if (!repo) {
    const init = await git(dir, ["init", "-q", "-b", "main"]);
    if (!init.ok) throw new GitError(reason(init.stderr));
    const c = await git(dir, commit);
    if (!c.ok) {
      await rm(join(dir, ".git"), { recursive: true, force: true });
      throw new GitError(reason(c.stderr));
    }
    return;
  }
  const head = await git(dir, ["symbolic-ref", "HEAD"]);
  const oldRef = head.ok ? head.stdout.trim() : null;
  const point = await git(dir, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  if (!point.ok) throw new GitError(reason(point.stderr));
  const c = await git(dir, commit);
  if (!c.ok) {
    if (oldRef) await git(dir, ["symbolic-ref", "HEAD", oldRef]);
    throw new GitError(reason(c.stderr));
  }
}

/** True if the repo has a local branch with this name. */
export async function hasBranch(root: string, branch: string): Promise<boolean> {
  const r = await git(root, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
  return r.ok;
}

/** Make sure `.claude/worktrees/` is listed in the repo's exclude file. */
export async function ensureWorktreesExcluded(root: string): Promise<void> {
  const r = await git(root, ["rev-parse", "--git-path", "info/exclude"]);
  if (!r.ok) throw new GitError(reason(r.stderr));
  const p = r.stdout.trim();
  const file = isAbsolute(p) ? p : resolve(root, p);
  let existing = "";
  try {
    existing = await readFile(file, "utf8");
  } catch {
    await mkdir(dirname(file), { recursive: true });
  }
  const has = existing
    .split(/\r?\n/)
    .some((l) => l.trim() === WORKTREES_LINE || l.trim() === "/" + WORKTREES_LINE);
  if (has) return;
  const prefix = existing === "" || existing.endsWith("\n") ? "" : "\n";
  await appendFile(file, `${prefix}${WORKTREES_LINE}\n`);
}

/**
 * `git worktree add <root>/.claude/worktrees/<slug> -b hive/<slug> <base>`, run in `root`. The base is the hive's one
 * base: a fetched `origin/main`, or `main` without a remote (docs/specs/2026-11-27-ship-lane.md).
 */
export async function createCardWorktree(
  root: string,
  slug: string,
  base = "main",
): Promise<{ worktreePath: string; branch: string }> {
  const worktreePath = join(root, ".claude", "worktrees", slug);
  const branch = `hive/${slug}`;
  const r = await git(root, ["worktree", "add", "--no-track", worktreePath, "-b", branch, base]);
  if (!r.ok) throw new GitError(reason(r.stderr));
  return { worktreePath, branch };
}

/**
 * A checkpoint commit of one file on the worktree's branch: `git add -- <path>`, then `git commit -m <message> --
 * <path>`. The add is needed because the file may be new. Returns false when the file has no changes to commit.
 */
export async function commitFile(worktree: string, path: string, message: string): Promise<boolean> {
  const add = await git(worktree, ["add", "--", path]);
  if (!add.ok) throw new GitError(reason(add.stderr));
  const staged = await git(worktree, ["diff", "--cached", "--quiet", "--", path]);
  if (staged.ok) return false; // nothing staged for this file
  const commit = await git(worktree, ["commit", "-q", "-m", message, "--", path]);
  if (!commit.ok) throw new GitError(reason(commit.stderr));
  return true;
}

/**
 * Takes a path's staged changes out of the index, leaving the files as they are: `git reset -q -- <path>`. A
 * `commitFile` that git or a hook refused leaves its path staged, and `.gitignore` doesn't touch what's staged.
 */
export async function unstage(worktree: string, path: string): Promise<void> {
  const r = await git(worktree, ["reset", "-q", "--", path]);
  if (!r.ok) throw new GitError(reason(r.stderr));
}

/**
 * Undoes Keep's commit of a mockup folder (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md, Undoing
 * Keep is undoing its commit). Nothing to do when git tracks nothing under the folder ("none"). When the branch's head
 * is the `Mockup: <title>` commit and touches only the folder, a mixed reset to its parent leaves the pages in the
 * worktree, uncommitted ("reset"). Otherwise the folder's removal from the index is committed as `Mockup taken back:
 * <title>`, with the files left on disk, so the squash nets out to nothing ("removed"). Safe to repeat.
 */
export async function takeBackMockup(worktree: string, folder: string, title: string): Promise<"none" | "reset" | "removed"> {
  const tracked = await git(worktree, ["ls-files", "--", folder]);
  if (!tracked.ok) throw new GitError(reason(tracked.stderr));
  if (!tracked.stdout.trim()) return "none";
  const head = await git(worktree, ["log", "-1", "--format=%s", "HEAD"]);
  if (!head.ok) throw new GitError(reason(head.stderr));
  if (head.stdout.trim() === `Mockup: ${title}`) {
    const touched = await git(worktree, ["show", "--name-only", "--format=", "HEAD"]);
    if (!touched.ok) throw new GitError(reason(touched.stderr));
    const prefix = folder.endsWith("/") ? folder : `${folder}/`;
    const paths = touched.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
    const parent = await git(worktree, ["rev-parse", "--verify", "-q", "HEAD~1"]);
    if (parent.ok && paths.length > 0 && paths.every((p) => p.startsWith(prefix))) {
      const reset = await git(worktree, ["reset", "-q", "--mixed", "HEAD~1"]);
      if (!reset.ok) throw new GitError(reason(reset.stderr));
      return "reset";
    }
  }
  const removed = await git(worktree, ["rm", "-r", "-q", "--cached", "--", folder]);
  if (!removed.ok) throw new GitError(reason(removed.stderr));
  // No pathspec: `commit -- <folder>` would take the folder from the worktree, where the files still are. Only the
  // removal is staged here, as a role's work isn't staged before a checkpoint.
  const commit = await git(worktree, ["commit", "-q", "-m", `Mockup taken back: ${title}`]);
  if (!commit.ok) throw new GitError(reason(commit.stderr));
  return "removed";
}

/**
 * Drops a draft spec (docs/specs/2026-12-26-send-a-card-back-a-lane-before-sign-off.md): the file is deleted from the
 * worktree, and when the branch holds it, its removal is committed as `Spec draft dropped: <title>`. A missing file
 * isn't an error, so it's safe to repeat.
 */
export async function dropSpecFile(worktree: string, path: string, title: string): Promise<void> {
  const tracked = await git(worktree, ["ls-files", "--error-unmatch", "--", path]);
  if (tracked.ok) {
    const removed = await git(worktree, ["rm", "-q", "-f", "--", path]);
    if (!removed.ok) throw new GitError(reason(removed.stderr));
    const commit = await git(worktree, ["commit", "-q", "-m", `Spec draft dropped: ${title}`, "--", path]);
    if (!commit.ok) throw new GitError(reason(commit.stderr));
  }
  await rm(join(worktree, path), { force: true });
}

/** A file's text at a commit: `git show <commit>:<path>`, `path` relative to the repo's root. */
export async function fileAt(root: string, commit: string, path: string): Promise<string> {
  const show = await git(root, ["show", `${commit}:${path}`]);
  if (!show.ok) throw new GitError(reason(show.stderr));
  return show.stdout;
}

/**
 * A file as the branch had it at `before`: the last commit on `branch` that touched `path` and was committed at or
 * before that time, with its time and the file's text at it (docs/specs/2026-12-01-a-card-s-lane-history-with-times.md,
 * The spec of a Spec visit). Null when no commit that old touches the path. `before` is an ISO time; git's bound
 * includes a commit made in the same second. Throws GitError when git fails, as for a missing branch.
 */
export async function fileBefore(
  root: string,
  branch: string,
  path: string,
  before: string,
): Promise<{ commit: string; at: string; text: string } | null> {
  const log = await git(root, ["log", "-1", "--format=%H%x09%cI", `--before=${before}`, branch, "--", path]);
  if (!log.ok) throw new GitError(reason(log.stderr));
  const line = log.stdout.trim();
  if (!line) return null;
  const [commit, at] = line.split("\t") as [string, string];
  return { commit, at, text: await fileAt(root, commit, path) };
}

/** The commit the worktree's branch is at: `git rev-parse HEAD`. */
export async function headCommit(worktree: string): Promise<string> {
  const head = await git(worktree, ["rev-parse", "HEAD"]);
  if (!head.ok) throw new GitError(reason(head.stderr));
  return head.stdout.trim();
}

/**
 * One file's changes since a commit, as it is on disk now: `git diff <commit> -- <path>`. An amendment's spec diff
 * (docs/specs/2026-11-28-try-it-send-back.md); empty when the file hasn't changed.
 */
export async function diffFile(worktree: string, commit: string, path: string): Promise<string> {
  const diff = await git(worktree, ["diff", commit, "--", path]);
  if (!diff.ok) throw new GitError(reason(diff.stderr));
  return diff.stdout;
}

/**
 * The tracked files that differ between a commit and the worktree as it is on disk, committed or not, leaving out one
 * path, matched literally: `git diff --name-only -z <commit> -- . :(exclude,literal)<path>`. An amendment with nothing to build goes straight back
 * to Try it only while this is empty (docs/changelog/2026-12-05-amendment-with-nothing-to-build.md).
 */
export async function changedSince(worktree: string, commit: string, except: string): Promise<string[]> {
  const r = await git(worktree, ["diff", "--name-only", "-z", commit, "--", ".", `:(exclude,literal)${except}`]);
  if (!r.ok) throw new GitError(reason(r.stderr));
  return r.stdout.split("\0").filter(Boolean);
}

/** What bringing in main did (docs/specs/2026-11-26-build-lane-developer.md, Starting the developer). */
export type MergeResult =
  | { kind: "clean"; commits: number }
  | { kind: "conflict"; files: string[] }
  | { kind: "failed"; reason: string };

/** True while a merge in the worktree is unfinished: MERGE_HEAD exists. */
export async function mergeInProgress(worktree: string): Promise<boolean> {
  return (await git(worktree, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).ok;
}

async function conflictedFiles(worktree: string): Promise<string[]> {
  const r = await git(worktree, ["diff", "--name-only", "--diff-filter=U"]);
  return r.stdout.split("\n").filter(Boolean);
}

/**
 * Bring the base (a fetched `origin/main`, or local `main` without a remote) into the worktree's branch with
 * `git merge --no-edit --no-verify <base>`. A merge left unfinished earlier is reported as a conflict without starting
 * a new one. `--no-verify`, because a project's hook mustn't stop a lane's own bookkeeping; Ship runs the project's
 * checks on what lands.
 */
export async function mergeMain(worktree: string, base = "main"): Promise<MergeResult> {
  if (await mergeInProgress(worktree)) return { kind: "conflict", files: await conflictedFiles(worktree) };
  const count = await git(worktree, ["rev-list", "--count", `HEAD..${base}`]);
  if (!count.ok) return { kind: "failed", reason: reason(count.stderr) };
  const commits = Number(count.stdout.trim()) || 0;
  if (commits === 0) return { kind: "clean", commits: 0 };
  const merge = await git(worktree, ["merge", "--no-edit", "--no-verify", base]);
  if (merge.ok) return { kind: "clean", commits };
  if (await mergeInProgress(worktree)) return { kind: "conflict", files: await conflictedFiles(worktree) };
  return { kind: "failed", reason: reason(merge.stderr || merge.stdout) };
}

/**
 * A fingerprint of every CLAUDE.md git tracks in the worktree, by path and staged content; null when git can't list
 * them. Taken as a setup starts and again as Build ends, to tell whether the setup read what's there now. Git keeps
 * only a symlink's target path, so a CLAUDE.md that links to another file, such as AGENTS.md, adds what it reads as.
 */
export async function instructionsHash(worktree: string): Promise<string | null> {
  const r = await git(worktree, ["ls-files", "-s", "-z", "--", ":(glob)**/CLAUDE.md"]);
  if (!r.ok) return null;
  const hash = createHash("sha256").update(r.stdout);
  for (const entry of r.stdout.split("\0").filter((e) => e.startsWith("120000 "))) {
    const path = join(worktree, entry.slice(entry.indexOf("\t") + 1));
    hash.update(await readFile(path).catch(() => "")); // a link to nothing reads as empty
  }
  return hash.digest("hex");
}

/** `git merge --abort`: back to the branch as it was before the unfinished merge. */
export async function abortMerge(worktree: string): Promise<void> {
  const r = await git(worktree, ["merge", "--abort"]);
  if (!r.ok) throw new GitError(reason(r.stderr));
}

/**
 * A lane-exit checkpoint: commit everything left in the worktree (`git add -A`, so .gitignore applies) with
 * `--no-verify`, since a checkpoint is never what lands on main. Returns false when there's nothing to commit.
 */
export async function commitAll(worktree: string, message: string): Promise<boolean> {
  const add = await git(worktree, ["add", "-A"]);
  if (!add.ok) throw new GitError(reason(add.stderr));
  if ((await git(worktree, ["diff", "--cached", "--quiet"])).ok) return false;
  const commit = await git(worktree, ["commit", "-q", "--no-verify", "-m", message]);
  if (!commit.ok) throw new GitError(reason(commit.stderr || commit.stdout));
  return true;
}

/**
 * The files changed on the worktree's branch against main (`git diff --numstat main...HEAD`). `-z` keeps paths
 * unquoted, and `--no-renames` lists a rename as a delete and an add rather than as `old => new`.
 */
export async function changedFiles(worktree: string): Promise<{ path: string; added: number | null; removed: number | null }[]> {
  const r = await git(worktree, ["diff", "--numstat", "-z", "--no-renames", "main...HEAD"]);
  if (!r.ok) throw new GitError(reason(r.stderr));
  return r.stdout
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [added, removed, ...path] = line.split("\t");
      const n = (v: string | undefined) => (v === undefined || v === "-" ? null : Number(v));
      return { path: path.join("\t"), added: n(added), removed: n(removed) };
    });
}

/** Deleting a card: `git worktree remove --force` (docs/specs/2026-11-27-delete-a-card.md). */
export async function removeWorktree(root: string, worktree: string): Promise<void> {
  const r = await git(root, ["worktree", "remove", "--force", worktree]);
  if (!r.ok) throw new GitError(reason(r.stderr));
}

/** Forgets worktrees whose folder is already gone, so their branch can be deleted. */
export async function pruneWorktrees(root: string): Promise<void> {
  const r = await git(root, ["worktree", "prune"]);
  if (!r.ok) throw new GitError(reason(r.stderr));
}

/** `git branch -D`: the card's branch goes, whatever it holds. */
export async function deleteBranch(root: string, branch: string): Promise<void> {
  const r = await git(root, ["branch", "-D", branch]);
  if (!r.ok) throw new GitError(reason(r.stderr));
}

/** The worktree's data folder, where setup points the app's data and the seeder makes its test data. */
export const DATA_FOLDER = ".hive-data";

/**
 * Makes `<worktree>/.hive-data/` with a `.gitignore` of `*`, so the folder is git-ignored in any project without touching
 * a tracked file or `.git/info/exclude` (docs/specs/2026-12-03-test-data-for-try-it.md, The data folder and setup).
 * Anything already there is kept, the `.gitignore` included. Returns the folder's absolute path.
 */
export async function ensureDataFolder(worktree: string): Promise<string> {
  const folder = join(worktree, DATA_FOLDER);
  await mkdir(folder, { recursive: true });
  try {
    await writeFile(join(folder, ".gitignore"), "*\n", { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return folder;
}

/** A folder- and branch-safe slug from the title plus the first 6 chars of the id. */
export function cardSlug(title: string, id: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  const idPart = id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
  return base ? `${base}-${idPart}` : `card-${idPart}`;
}

/** A path git lists. A folder's `path` ends in "/": a submodule (gitlink) or a nested repo git won't enter. */
export interface ListedPath {
  path: string;
  folder: boolean;
}

/** Parse `-z` output of `--format=<kind>%x09%(path)`; `folderKind` is the kind that marks a folder. */
function parseKinds(stdout: string, folderKind: string): ListedPath[] {
  const out: ListedPath[] = [];
  for (const entry of stdout.split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const path = entry.slice(tab + 1);
    if (!path) continue;
    out.push(entry.slice(0, tab) === folderKind ? { path: `${path}/`, folder: true } : { path, folder: false });
  }
  return out;
}

/**
 * The files git doesn't ignore in `dir`: what `git ls-files -z --cached --others --exclude-standard --deduplicate`
 * lists, as two runs started together, since git refuses `--format` with `--others` and `--deduplicate`, and only
 * the mode (160000) shows a gitlink. A folder's path ends in "/". Never throws: a missing folder or a failing git
 * answers [] (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md).
 */
export async function listFiles(dir: string): Promise<ListedPath[]> {
  try {
    const [tracked, others] = await Promise.all([
      git(dir, ["-c", "core.quotepath=off", "ls-files", "-z", "--cached", "--format=%(objectmode)%x09%(path)"]),
      git(dir, ["-c", "core.quotepath=off", "ls-files", "-z", "--others", "--exclude-standard"]),
    ]);
    if (!tracked.ok || !others.ok) return [];
    const seen = new Map<string, ListedPath>();
    for (const item of parseKinds(tracked.stdout, "160000")) seen.set(item.path, item);
    for (const path of others.stdout.split("\0")) {
      if (path && !seen.has(path)) seen.set(path, { path, folder: path.endsWith("/") });
    }
    return [...seen.values()];
  } catch {
    return [];
  }
}

/** Every file committed at `ref` in the repo at `root`, a submodule as a folder. Never throws; [] on any failure. */
export async function listTreeFiles(root: string, ref: string): Promise<ListedPath[]> {
  try {
    const r = await git(root, ["-c", "core.quotepath=off", "ls-tree", "-r", "-z", "--format=%(objecttype)%x09%(path)", ref]);
    return r.ok ? parseKinds(r.stdout, "commit") : [];
  } catch {
    return [];
  }
}

export * from "./localFiles";
export * from "./ship";
export * from "./rulebook";
