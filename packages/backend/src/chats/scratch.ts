// A project chat's scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md): listing it,
// finding what a turn made or changed, and resolving a served path safely. The folder itself is the list of its files.
import { lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { isScratchImage, SCRATCH_WALK_MAX, type ScratchFile } from "@hive/shared";

/** Folders an experiment fills with dependencies: never listed, so `npm install` or a venv doesn't flood Files. */
const SKIPPED_FOLDERS = new Set(["node_modules", ".venv", "venv", "__pycache__", "target"]);

export interface ScratchListing {
  /** Sorted by path. */
  files: ScratchFile[];
  /** The walk stopped at `max` files: there may be more. */
  stopped: boolean;
}

/**
 * The folder's files, skipping symlinks, dotfiles and dot folders, and dependency folders; stopped at `max`. A missing
 * folder lists as empty.
 */
export function listScratch(dir: string, max = SCRATCH_WALK_MAX): ScratchListing {
  const files: ScratchFile[] = [];
  let stopped = false;
  const walk = (folder: string): void => {
    let names: string[];
    try {
      names = readdirSync(folder).sort();
    } catch {
      return;
    }
    for (const name of names) {
      if (stopped) return;
      if (name.startsWith(".") || SKIPPED_FOLDERS.has(name)) continue;
      const full = join(folder, name);
      let stat;
      try {
        stat = lstatSync(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        walk(full);
        continue;
      }
      if (!stat.isFile()) continue;
      if (files.length >= max) {
        stopped = true;
        return;
      }
      const path = relative(dir, full).split(sep).join("/");
      files.push({ path, bytes: stat.size, modifiedAt: stat.mtime.toISOString(), image: isScratchImage(path) });
    }
  };
  walk(dir);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, stopped };
}

/** The paths in `after` that are new, or whose size or mtime changed, sorted. A deleted file is never one. */
export function changedPaths(before: ScratchFile[], after: ScratchFile[]): string[] {
  const was = new Map(before.map((f) => [f.path, f]));
  return after
    .filter((f) => {
      const old = was.get(f.path);
      return !old || old.bytes !== f.bytes || old.modifiedAt !== f.modifiedAt;
    })
    .map((f) => f.path);
}

/** Whether two listings name the same files with the same sizes and times. */
export function sameListing(a: ScratchListing, b: ScratchListing): boolean {
  return a.stopped === b.stopped && a.files.length === b.files.length && changedPaths(a.files, b.files).length === 0;
}

/**
 * A file in the folder to serve or read: the folder's real path, and the file's path within it. Null for an empty,
 * dot, `..` or backslash segment, a missing file or folder, something that isn't a file, or a real path outside the
 * folder (a symlink out of it).
 */
export function resolveScratch(dir: string, path: string): { root: string; file: string } | null {
  const segments = path.split("/");
  if (!path || segments.some((s) => s === "" || s.startsWith(".") || s.includes("\\") || s.includes("\0"))) return null;
  let root: string;
  let real: string;
  try {
    root = realpathSync(dir);
    real = realpathSync(join(root, ...segments));
    if (!statSync(real).isFile()) return null;
  } catch {
    return null;
  }
  if (!real.startsWith(root + sep)) return null;
  return { root, file: relative(root, real) };
}
