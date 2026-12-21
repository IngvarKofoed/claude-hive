// A project chat's scratch folder (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md): the shapes and
// limits the backend and the page share.

/** One file in a chat's scratch folder, as the listing found it. `path` is relative to the folder, with `/`. */
export interface ScratchFile {
  path: string;
  bytes: number;
  /** The file's mtime, ISO. */
  modifiedAt: string;
  /** Shown as a picture: its extension is one of SCRATCH_IMAGE_EXTENSIONS. */
  image: boolean;
}

/**
 * GET /api/chats/:id/files: the first SCRATCH_LIST_MAX files by path, and how many more the walk found. `stopped`: the
 * walk stopped at SCRATCH_WALK_MAX, so there may be more than `more` says ("and 4,500+ more").
 */
export interface ScratchFilesResponse {
  files: ScratchFile[];
  more: number;
  stopped: boolean;
}

/** The extensions shown as pictures, lower case. */
export const SCRATCH_IMAGE_EXTENSIONS = [".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp"] as const;
/** The Files list shows at most this many, by path. */
export const SCRATCH_LIST_MAX = 500;
/** The walk, and so the before and after diff, stops at this many files. */
export const SCRATCH_WALK_MAX = 5000;
/** A reply shows at most this many of its files, then "and N more". */
export const FILES_PER_REPLY = 20;

/** Whether a scratch path is shown as a picture, from its extension. */
export function isScratchImage(path: string): boolean {
  const lower = path.toLowerCase();
  return SCRATCH_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** The chat list's Delete question's added line: "Its 1 file is deleted too.", or "" for none. */
export function scratchDeleteLine(files: number): string {
  if (files <= 0) return "";
  return files === 1 ? "Its 1 file is deleted too." : `Its ${files.toLocaleString("en-US")} files are deleted too.`;
}

/** Remove project's added line: "2 of its chats have files, deleted with them.", or "" for none. */
export function scratchRemovalLine(chats: number): string {
  if (chats <= 0) return "";
  return chats === 1 ? "1 of its chats has files, deleted with it." : `${chats} of its chats have files, deleted with them.`;
}

/** A turn's hive message when it changed files but wrote no reply: "Made or changed 2 files." */
export function filesMadeLine(files: number): string {
  return files === 1 ? "Made or changed 1 file." : `Made or changed ${files} files.`;
}
