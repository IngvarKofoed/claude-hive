// The project rulebook's git: read a file from the base, and save it as one commit on the base that changes only that
// file, built in a throwaway index so no working folder, HEAD or the repo's own index is touched
// (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, Save).
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { commitTree } from "./ship";

const run = promisify(execFile);

interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

async function git(cwd: string, args: string[], env?: Record<string, string>): Promise<GitResult> {
  try {
    const { stdout, stderr } = await run("git", args, {
      cwd, maxBuffer: 16 * 1024 * 1024, env: env ? { ...process.env, ...env } : process.env,
    });
    return { ok: true, stdout, stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message: string };
    return { ok: false, stdout: e.stdout ?? "", stderr: (e.stderr || e.message).trim() };
  }
}

const reason = (stderr: string) => stderr.replace(/^(fatal|error|hint): /gm, "").trim() || "git failed";

async function resolveCommit(root: string, ref: string): Promise<string> {
  const r = await git(root, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]);
  if (!r.ok || !r.stdout.trim()) throw new Error(r.stderr ? reason(r.stderr) : `${ref} isn't a known commit`);
  return r.stdout.trim();
}

/** The blob id of `path` at `ref`, or null when the file isn't there. Throws when `ref` isn't a commit. */
export async function blobAt(root: string, ref: string, path: string): Promise<string | null> {
  await resolveCommit(root, ref);
  const r = await git(root, ["rev-parse", "-q", "--verify", `${ref}:${path}`]);
  return r.ok && r.stdout.trim() ? r.stdout.trim() : null;
}

/** A blob's content, exactly. */
export async function readBlob(root: string, blob: string): Promise<string> {
  const r = await git(root, ["cat-file", "blob", blob]);
  if (!r.ok) throw new Error(reason(r.stderr));
  return r.stdout;
}

/** The newest commit on `ref` that touched `path` (a deletion counts), with its committer date, or null. */
export async function lastChange(root: string, ref: string, path: string): Promise<{ commit: string; at: string } | null> {
  const r = await git(root, ["log", "-1", "--format=%H%x00%cI", ref, "--", path]);
  if (!r.ok) throw new Error(reason(r.stderr));
  const [commit, at] = r.stdout.trim().split("\0");
  return commit && at ? { commit, at } : null;
}

export type FileCommit = { kind: "commit"; commit: string; base: string; blob: string | null } | { kind: "same"; base: string };

/**
 * One commit on top of `baseRef` that sets `path` to `content` (or removes it for null), made in a temporary index.
 * `same` when the base already has exactly that. Never touches HEAD, refs, the repo's index or any working file.
 */
export async function commitFileOnBase(
  root: string, baseRef: string, path: string, content: string | null, message: string,
): Promise<FileCommit> {
  const base = await resolveCommit(root, baseRef);
  const dir = await mkdtemp(join(tmpdir(), "hive-rulebook-index-"));
  try {
    const env = { GIT_INDEX_FILE: join(dir, "index") };
    const step = async (args: string[]) => {
      const r = await git(root, args, env);
      if (!r.ok) throw new Error(reason(r.stderr));
      return r.stdout.trim();
    };
    await step(["read-tree", base]);
    let blob: string | null = null;
    if (content === null) {
      await step(["update-index", "--force-remove", path]);
    } else {
      const file = join(dir, "content");
      await writeFile(file, content);
      blob = await step(["hash-object", "-w", "--no-filters", file]);
      await step(["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`]);
    }
    const tree = await step(["write-tree"]);
    const baseTree = await step(["rev-parse", `${base}^{tree}`]);
    if (tree === baseTree) return { kind: "same", base };
    const commit = await commitTree(root, tree, base, message);
    return { kind: "commit", commit, base, blob };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The commit a ref points at, or null when it doesn't resolve: `git rev-parse -q --verify <ref>^{commit}`. */
export async function refCommit(root: string, ref: string): Promise<string | null> {
  const r = await git(root, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]);
  return r.ok && r.stdout.trim() ? r.stdout.trim() : null;
}
