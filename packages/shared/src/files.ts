// Files a box's @ list names (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md).
// The backend searches; the page only says which card or project, and for a project which of its two lists.

/**
 * Which list of files a box searches. A card searches its worktree while it has one, else its project's main; a
 * project its checkout (a project chat) or its main as last fetched (an idea).
 */
export type FileSource = { cardId: string } | { projectId: string; from: "checkout" | "base" };

/**
 * One entry the search answers. A folder's `path` ends in "/".
 *
 * `hit` is a half-open `[start, end)` span into the entry's name, its last path segment without a folder's trailing
 * "/", for the matched letters in bold; null when the match wasn't in the name. A name's extension starts at its last
 * `.` that isn't its first character, so `.gitignore` has none.
 */
export interface FileMatch {
  path: string;
  folder: boolean;
  hit: [number, number] | null;
}

/** `GET /api/cards/:id/files?q=` and `GET /api/projects/:id/files?from=&q=`: the best matches, and how many more there are. */
export interface FileMatches {
  entries: FileMatch[];
  more: number;
  /** Which list was searched: the card's worktree, the project's checkout, or the project's main. */
  from: "worktree" | "checkout" | "base";
  projectName: string;
}

/** How many entries one answer holds at most; `more` counts the rest. */
export const FILE_MATCH_LIMIT = 15;
