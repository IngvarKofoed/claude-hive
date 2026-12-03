import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { constants } from "node:fs";
import {
  chmod, copyFile, lstat, mkdir, readFile, readdir, readlink, realpath, rm, symlink, writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, sep } from "node:path";
import { isJunk, listLocalFiles } from "../git/localFiles";

const run = promisify(execFile);

// A card's git-ignored local data (a local SQLite file, uploads) is cloned out of its worktree before a tester runs
// the app in Check, and put back exactly afterwards, so Try it starts on the data the build left
// (docs/specs/2026-12-02-tester-in-check-for-web-apps.md). Reads and writes only the worktree and `folder`.
//
// `<folder>/files/<path>` holds the copies; `<folder>/entries.json` is `{ "entries": ["data/dev.db", "uploads/"] }`
// (the paths as `listLocalFiles` listed them, a folder's ending in "/") and is written last, so a folder without it
// is a set-aside that was cut short.
//
// Junk (node_modules, dist, ...) is never removed or replaced: `listLocalFiles` leaves it out of the candidates, and
// when a listed folder is replaced, a junk-named child that isn't in the copy is kept.

/** A junk name, by localFiles.ts's own rules, so the two never drift apart. */
const isJunkName = (name: string) => isJunk(name);

async function gitOk(cwd: string, args: string[]): Promise<boolean> {
  try {
    await run("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 });
    return true;
  } catch {
    return false;
  }
}

const exists = (p: string) => lstat(p).then(() => true, () => false);

/** realpath of the nearest ancestor of `abs` that exists, so a path that is absent can still be checked. */
async function realNearest(abs: string): Promise<string> {
  let p = abs;
  for (;;) {
    try {
      return await realpath(p);
    } catch {
      const up = dirname(p);
      if (up === p) throw new Error(`no such folder above ${abs}`);
      p = up;
    }
  }
}

/**
 * The guards of `copyOne`, for a path from `listLocalFiles` or entries.json. Returns the path without a trailing slash,
 * or null.
 */
async function guard(worktree: string, realWorktree: string, path: unknown): Promise<string | null> {
  if (typeof path !== "string" || !path || isAbsolute(path)) return null;
  const clean = path.replace(/\/+$/, "");
  if (!clean) return null;
  const segs = clean.split("/");
  if (segs.includes("..") || segs.includes("") || segs.includes(".")) return null;
  if (segs[0] === ".git") return null;
  if (segs[0] === ".claude" && segs[1] === "worktrees") return null;
  const realParent = await realNearest(dirname(join(worktree, clean))).catch(() => null);
  if (realParent === null) return null;
  if (realParent !== realWorktree && !realParent.startsWith(realWorktree + sep)) return null;
  if (await gitOk(worktree, ["ls-files", "--error-unmatch", "--", clean])) return null;
  if (!(await gitOk(worktree, ["check-ignore", "-q", "--", path.endsWith("/") ? clean + "/" : clean]))) return null;
  return clean;
}

async function cloneFile(src: string, dst: string, mode: number): Promise<void> {
  try {
    await copyFile(src, dst, constants.COPYFILE_FICLONE);
  } catch {
    await copyFile(src, dst); // no clones on this filesystem: a plain copy
  }
  await chmod(dst, mode & 0o7777);
}

/** Clones src to dst (which must be absent), recursively; symlinks are recreated, never followed. */
async function cloneEntry(src: string, dst: string): Promise<void> {
  const st = await lstat(src);
  if (st.isSymbolicLink()) {
    await mkdir(dirname(dst), { recursive: true });
    await symlink(await readlink(src), dst);
  } else if (st.isDirectory()) {
    await mkdir(dst, { recursive: true, mode: st.mode & 0o7777 });
    for (const name of await readdir(src)) await cloneEntry(join(src, name), join(dst, name));
    await chmod(dst, st.mode & 0o7777);
  } else if (st.isFile()) {
    await mkdir(dirname(dst), { recursive: true });
    await cloneFile(src, dst, st.mode);
  }
}

/**
 * Git lists a folder that holds only ignored files (`*.db` inside `x/`) as `x/`, though `x/` itself isn't
 * git-ignored. Such a folder is opened up into its children, so those files are still set aside, not skipped by the guard.
 */
async function expandUnignored(worktree: string, paths: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) {
    const clean = p.replace(/\/+$/, "");
    const st = await lstat(join(worktree, clean)).catch(() => null);
    if (!p.endsWith("/") || !st?.isDirectory() || (await gitOk(worktree, ["check-ignore", "-q", "--", p]))) {
      out.push(p);
      continue;
    }
    const kids: string[] = [];
    for (const name of await readdir(join(worktree, clean))) {
      if (isJunkName(name)) continue;
      const isDir = (await lstat(join(worktree, clean, name))).isDirectory();
      kids.push(`${clean}/${name}${isDir ? "/" : ""}`);
    }
    out.push(...(await expandUnignored(worktree, kids)));
  }
  return out;
}

function fail(what: string, err: unknown): Error {
  return new Error(`${what}: ${err instanceof Error ? err.message : String(err)}`);
}

/**
 * Clones the worktree's git-ignored local data, junk left out, into `<folder>/files/`, then writes
 * `<folder>/entries.json` last. Removes any earlier copy in `folder` first. Throws an Error with a readable message on
 * failure, and when `signal` is aborted, checked between entries.
 */
export async function setAside(worktree: string, folder: string, signal?: AbortSignal): Promise<void> {
  const stopped = () => new Error("Setting the local data aside was stopped.");
  try {
    if (signal?.aborted) throw stopped();
    const realWorktree = await realpath(worktree);
    const { candidates } = await listLocalFiles(worktree);
    await rm(folder, { recursive: true, force: true });
    await mkdir(join(folder, "files"), { recursive: true });
    const entries: string[] = [];
    for (const c of await expandUnignored(worktree, candidates.map((x) => x.path))) {
      if (signal?.aborted) throw stopped();
      const clean = await guard(worktree, realWorktree, c);
      if (clean === null) continue;
      try {
        await cloneEntry(join(worktree, clean), join(folder, "files", clean));
      } catch (err) {
        throw fail(`Couldn't set ${c} aside`, err);
      }
      entries.push(c);
    }
    if (signal?.aborted) throw stopped();
    await writeFile(join(folder, "entries.json"), JSON.stringify({ entries }, null, 2));
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Set")) throw err;
    if (err instanceof Error && err.message.startsWith("Couldn't")) throw err;
    throw fail("Couldn't set the local data aside", err);
  }
}

/**
 * Puts the data back as it was when set aside, then deletes `folder`. Without `<folder>/entries.json` (the set-aside
 * was cut short), only deletes the folder. Throws an Error with a readable message on failure.
 */
export async function putBack(worktree: string, folder: string): Promise<void> {
  let raw: string;
  try {
    raw = await readFile(join(folder, "entries.json"), "utf8");
  } catch {
    await rm(folder, { recursive: true, force: true });
    return;
  }
  let current = "the local data";
  try {
    const realWorktree = await realpath(worktree);
    const parsed = JSON.parse(raw) as { entries?: unknown };
    const listed: string[] = []; // clean paths (no trailing slash)
    const folders = new Set<string>();
    for (const e of Array.isArray(parsed.entries) ? parsed.entries : []) {
      const clean = await guard(worktree, realWorktree, e);
      if (clean === null) continue;
      listed.push(clean);
      if ((e as string).endsWith("/")) folders.add(clean);
    }
    const listedSet = new Set(listed);
    const insideListedFolder = (p: string) => {
      for (const f of folders) if (p === f || p.startsWith(f + "/")) return true;
      return listedSet.has(p);
    };
    const holdsListed = (p: string) => listed.some((l) => l.startsWith(p + "/"));

    // Remove what appeared: git-ignored, not junk (the list leaves it out), not listed, not inside a listed folder.
    // A folder that holds a listed entry is walked, so only its unlisted children go.
    const prune = async (rel: string) => {
      if (insideListedFolder(rel)) return;
      if (holdsListed(rel)) {
        let names: string[] = [];
        try {
          names = await readdir(join(worktree, rel));
        } catch {
          return;
        }
        for (const name of names) {
          if (isJunkName(name)) continue;
          const child = `${rel}/${name}`;
          if (insideListedFolder(child)) continue;
          if (!holdsListed(child) && (await guard(worktree, realWorktree, child)) === null) continue;
          current = child;
          await prune(child);
        }
        return;
      }
      const clean = await guard(worktree, realWorktree, rel);
      if (clean === null) return;
      current = rel;
      await rm(join(worktree, clean), { recursive: true, force: true });
    };
    const { candidates } = await listLocalFiles(worktree);
    for (const c of candidates) {
      const rel = c.path.replace(/\/+$/, "");
      if (isJunkName(rel.split("/").pop() ?? "")) continue;
      if (!insideListedFolder(rel) && !holdsListed(rel) && (await guard(worktree, realWorktree, c.path)) === null) continue;
      await prune(rel);
    }

    // Replace each listed entry with its copy.
    for (const clean of listed) {
      current = clean;
      const src = join(folder, "files", clean);
      const dst = join(worktree, clean);
      if (!(await exists(src))) throw new Error("its copy is missing");
      // The parent may be a symlink that leads out, or a file: re-check before writing.
      const realParent = await realNearest(dirname(dst));
      if (realParent !== realWorktree && !realParent.startsWith(realWorktree + sep)) continue;
      if (folders.has(clean)) await replaceFolder(src, dst);
      else {
        await rm(dst, { recursive: true, force: true });
        await cloneEntry(src, dst);
      }
    }
  } catch (err) {
    throw fail(`Couldn't put ${current} back`, err);
  }
  await rm(folder, { recursive: true, force: true });
}

/** Makes `dst` exactly the copy `src`, except that junk-named children that aren't in the copy stay as they are. */
async function replaceFolder(src: string, dst: string): Promise<void> {
  const st = await lstat(src);
  const dstSt = await lstat(dst).catch(() => null);
  if (dstSt && !dstSt.isDirectory()) await rm(dst, { recursive: true, force: true });
  await mkdir(dst, { recursive: true, mode: st.mode & 0o7777 });
  const wanted = new Set(await readdir(src));
  for (const name of await readdir(dst)) {
    if (!wanted.has(name) && !isJunkName(name)) await rm(join(dst, name), { recursive: true, force: true });
  }
  for (const name of wanted) {
    const s = join(src, name);
    const d = join(dst, name);
    if ((await lstat(s)).isDirectory()) await replaceFolder(s, d);
    else {
      await rm(d, { recursive: true, force: true });
      await cloneEntry(s, d);
    }
  }
  await chmod(dst, st.mode & 0o7777);
}
