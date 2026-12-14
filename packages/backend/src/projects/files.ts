// Files for the @ list (docs/specs/2026-12-14-reference-files-with-and-autocomplete.md): the lists git gives, kept for
// 10 s, and the pure search over them.
import { FILE_MATCH_LIMIT, type FileMatch } from "@hive/shared";
import type { GitService } from "../hive";

export { FILE_MATCH_LIMIT };

/** How long a list is kept. */
export const FILES_TTL_MS = 10_000;

interface Entry {
  path: string;
  folder: boolean;
  /** The last segment, without a folder's trailing "/". */
  name: string;
  lname: string;
  lpath: string;
  /** Segments in the path. */
  depth: number;
}

/** A list of files plus the folders derived from them, made once per cached list and searched many times. */
export interface PreparedFiles {
  entries: Entry[];
}

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const ordered = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

function entryOf(path: string, folder: boolean): Entry {
  const bare = folder ? path.slice(0, -1) : path;
  const name = bare.slice(bare.lastIndexOf("/") + 1);
  return { path, folder, name, lname: name.toLowerCase(), lpath: path.toLowerCase(), depth: bare.split("/").length };
}

/**
 * Every listed file and folder, with each folder that holds a listed file added. A raw folder (path ending in "/", a
 * submodule or nested repo) is kept as one, and so are its own parents.
 */
export function prepareFiles(raw: { path: string; folder: boolean }[]): PreparedFiles {
  const files = new Map<string, Entry>();
  const folders = new Set<string>();
  const addParents = (path: string): void => {
    const bare = path.endsWith("/") ? path.slice(0, -1) : path;
    for (let at = bare.indexOf("/"); at >= 0; at = bare.indexOf("/", at + 1)) folders.add(bare.slice(0, at + 1));
  };
  for (const item of raw) {
    if (!item.path || item.path === "/") continue;
    if (item.folder) {
      const path = item.path.endsWith("/") ? item.path : `${item.path}/`;
      folders.add(path);
      addParents(path);
    } else {
      files.set(item.path, entryOf(item.path, false));
      addParents(item.path);
    }
  }
  const entries = [...files.values()];
  for (const path of folders) entries.push(entryOf(path, true));
  return { entries };
}

interface Scored {
  entry: Entry;
  score: number;
  hit: [number, number] | null;
}

function scoreOf(entry: Entry, rest: string, relative: string): Scored | null {
  const dot = entry.lname.lastIndexOf(".");
  const bare = dot > 0 ? entry.lname.slice(0, dot) : entry.lname;
  if (bare === rest) return { entry, score: 0, hit: [0, rest.length] };
  if (entry.lname.startsWith(rest)) return { entry, score: 0.5, hit: [0, rest.length] };
  const at = entry.lname.indexOf(rest);
  if (at >= 0) return { entry, score: 1, hit: [at, at + rest.length] };
  if (relative.includes(rest)) return { entry, score: 2, hit: null };
  let next = 0;
  for (const ch of relative) if (ch === rest[next] && ++next === rest.length) return { entry, score: 3, hit: null };
  return null;
}

/**
 * The best `limit` entries for a query, and how many more match. Case-insensitive, over files and folders. The query
 * up to its last "/" narrows the search to what's under that folder, at any depth; with nothing after it, the folder's
 * direct children are listed, folders first, then by name, and `hit` is null. The query is only matched in memory,
 * never joined to a path, so `../x` or `/etc` match nothing outside the list.
 */
export function searchFiles(list: PreparedFiles, query: string, limit: number): { entries: FileMatch[]; more: number } {
  const lquery = query.toLowerCase();
  const cut = lquery.lastIndexOf("/");
  const dir = lquery.slice(0, cut + 1);
  const rest = lquery.slice(cut + 1);
  const under = list.entries.filter((e) => e.lpath.startsWith(dir) && e.lpath !== dir);
  let matches: { entry: Entry; hit: [number, number] | null }[];
  if (!rest) {
    const direct = under.filter((e) => {
      const tail = e.lpath.slice(dir.length);
      const slash = tail.indexOf("/");
      return slash < 0 || slash === tail.length - 1;
    });
    direct.sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) || ordered.compare(a.name, b.name) || byCode(a.path, b.path),
    );
    matches = direct.map((entry) => ({ entry, hit: null }));
  } else {
    const scored: Scored[] = [];
    for (const entry of under) {
      const s = scoreOf(entry, rest, entry.lpath.slice(dir.length));
      if (s) scored.push(s);
    }
    scored.sort(
      (a, b) =>
        a.score - b.score ||
        a.entry.name.length - b.entry.name.length ||
        a.entry.depth - b.entry.depth ||
        a.entry.path.length - b.entry.path.length ||
        byCode(a.entry.path, b.entry.path),
    );
    matches = scored;
  }
  return {
    entries: matches.slice(0, limit).map(({ entry, hit }) => ({ path: entry.path, folder: entry.folder, hit })),
    more: Math.max(0, matches.length - limit),
  };
}

type Git = Pick<GitService, "listFiles" | "listTreeFiles" | "knownBase">;

/**
 * The prepared lists of a worktree or checkout (per folder) and of a project's main (per repo), each kept for 10 s,
 * with one git run in flight per key shared by concurrent callers. A rejected run isn't kept; an empty answer is.
 */
export class ProjectFiles {
  private kept = new Map<string, { at: number; list: PreparedFiles }>();
  private running = new Map<string, Promise<PreparedFiles>>();

  constructor(
    private git: Git,
    private now: () => number = Date.now,
  ) {}

  /** The files git doesn't ignore in a worktree or checkout. */
  worktree(dir: string): Promise<PreparedFiles> {
    return this.get(`w:${dir}`, async () => prepareFiles(await this.git.listFiles(dir)));
  }

  /** The files on the project's main: `origin/main` as last fetched, or `main`, never fetching. */
  base(root: string): Promise<PreparedFiles> {
    return this.get(`b:${root}`, async () => {
      const ref = await this.git.knownBase(root);
      return prepareFiles(await this.git.listTreeFiles(root, ref));
    });
  }

  private get(key: string, load: () => Promise<PreparedFiles>): Promise<PreparedFiles> {
    const now = this.now();
    // A list past its 10 s is dropped, so a big repo's list isn't held after its box is done with it.
    for (const [k, v] of this.kept) if (now - v.at >= FILES_TTL_MS) this.kept.delete(k);
    const kept = this.kept.get(key);
    if (kept) return Promise.resolve(kept.list);
    const running = this.running.get(key);
    if (running) return running;
    const started = load().then(
      (list) => {
        this.running.delete(key);
        this.kept.set(key, { at: this.now(), list });
        return list;
      },
      (err) => {
        this.running.delete(key);
        throw err;
      },
    );
    this.running.set(key, started);
    return started;
  }
}
