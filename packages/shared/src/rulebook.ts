// A project's rulebook: `docs/hive/rulebook.md` in its repo, read from main, edited on the Projects page
// (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md).

/** Where a project's rulebook lives, relative to its repo's top. */
export const RULEBOOK_PATH = "docs/hive/rulebook.md";

/** One heading of the rulebook and the rules under it. */
export interface RulebookGroup {
  /** Null for "Every role"; otherwise the role's slug, such as `spec-writer`. */
  role: string | null;
  /** Each rule's text. A rule may hold `\n` for its continuation lines. */
  rules: string[];
}

/** The last commit that changed the rulebook on the base. */
export interface RulebookChange {
  commit: string;
  /** ISO time of the commit. */
  at: string;
}

/** `GET /api/projects/:id/rulebook`, and the rulebook in a saved answer. */
export interface Rulebook {
  /** Always `RULEBOOK_PATH`. */
  path: string;
  /** The file's blob id on the base; null when there's no file. */
  blob: string | null;
  groups: RulebookGroup[];
  /** Lines of the file that aren't headings or rules: sessions ignore them, and Save rewrites the file without them. */
  unread: number;
  /** The last commit that touched the file on the base, a deletion included; null when git knows none. */
  changed: RulebookChange | null;
}

/** `PUT /api/projects/:id/rulebook`. */
export interface RulebookSaveBody {
  groups: RulebookGroup[];
  /** The blob id the page started editing from (null: there was no file). */
  seen: string | null;
  /** Save over it: replace main's version even though it changed since `seen`. */
  over?: true;
}

/** What Save did. Failures are HTTP errors (409 with git's reason, 400 for a malformed body). */
export type RulebookSaveResult =
  | {
    kind: "saved";
    commit: string;
    /** True when the commit was pushed to origin; false without a remote, where local main moved. */
    pushed: boolean;
    /** "updated", or why your checkout's main wasn't moved. */
    checkout: string;
    rulebook: Rulebook;
  }
  /** What was sent is what main already has: no commit. */
  | { kind: "same"; rulebook: Rulebook }
  /** The file changed on main since `seen`: the last commit that touched it there, null only if git knows none. */
  | { kind: "moved"; commit: string | null; at: string | null };

/*
 * The backend's git helpers for the rulebook (packages/backend/src/git/rulebook.ts), pinned here so the chunks agree:
 *
 *   blobAt(root, ref, path): Promise<string | null>
 *     Throws if `ref^{commit}` doesn't resolve; otherwise `git rev-parse -q --verify <ref>:<path>`, null when the file
 *     isn't there.
 *   readBlob(root, blob): Promise<string>
 *     `git cat-file blob <blob>`.
 *   lastChange(root, ref, path): Promise<{ commit: string; at: string } | null>
 *     `git log -1 --format=%H%x00%cI <ref> -- <path>`, a deletion commit included.
 *   commitFileOnBase(root, baseRef, path, content: string | null, message):
 *     Promise<{ kind: "commit"; commit: string; base: string; blob: string | null } | { kind: "same"; base: string }>
 *     One commit on top of the base that changes only `path` (null removes it), built in a temporary GIT_INDEX_FILE:
 *     HEAD, the repo's own index and every working file stay as they are.
 */
