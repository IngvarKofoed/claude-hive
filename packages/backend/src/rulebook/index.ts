// Each project's rulebook, `docs/hive/rulebook.md` on the hive's base, held in memory so turn starts stay synchronous,
// and Save: one commit on main that changes only that file, made without touching any working folder
// (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, The cache and Save).
import {
  RULEBOOK_PATH, type Rulebook, type RulebookGroup, type RulebookSaveBody, type RulebookSaveResult,
} from "@hive/shared";
import type { HiveDb } from "../db";
import type { EventHub } from "../events";
import type { FileCommit, MainBase, PushResult } from "../git";
import { HttpError } from "../hive";
import { changedGroupNames, parseRulebook, roleSlug, writeRulebook } from "./format";

/** The git Rulebooks uses: claude-hive.ts passes the `git` module; tests pass it too, on throwaway repos. */
export interface RulebookGit {
  hasOrigin(root: string): Promise<boolean>;
  knownBase(root: string): Promise<"origin/main" | "main">;
  mainBase(root: string): Promise<MainBase>;
  mainCheckout(root: string): Promise<{ path: string; dirty: boolean } | null>;
  pushMain(root: string, commit: string): Promise<PushResult>;
  moveLocalMain(root: string, commit: string): Promise<string>;
  refCommit(root: string, ref: string): Promise<string | null>;
  blobAt(root: string, ref: string, path: string): Promise<string | null>;
  readBlob(root: string, blob: string): Promise<string>;
  lastChange(root: string, ref: string, path: string): Promise<{ commit: string; at: string } | null>;
  commitFileOnBase(root: string, baseRef: string, path: string, content: string | null, message: string): Promise<FileCommit>;
}

export interface RulebooksDeps {
  db: Pick<HiveDb, "getProject" | "listProjects">;
  hub: EventHub;
  git: RulebookGit;
  /** Role prompts' order of role names, which the file's role headings follow. */
  roleOrder: () => string[];
  log?: (message: string) => void;
  /** How often every project's rulebook is read again. A minute unless a test says otherwise. */
  refreshMs?: number;
}

const DIRTY_NO_REMOTE =
  "Your checkout has main checked out with uncommitted changes, and without a remote main can only move there. " +
  "Commit or stash them, then Save again.";
const SAVE_RUNNING = "A Save of this rulebook is already under way.";
const ATTEMPTS = 3;

const emptyRulebook = (): Rulebook => ({ path: RULEBOOK_PATH, blob: null, groups: [], unread: 0, changed: null });

/** A body as the page must send it, or why not. */
function readBody(body: unknown): RulebookSaveBody | string {
  if (typeof body !== "object" || body === null) return "Send { groups, seen }.";
  const { groups, seen, over } = body as Record<string, unknown>;
  if (!Array.isArray(groups)) return "groups must be a list.";
  for (const group of groups) {
    if (typeof group !== "object" || group === null) return "Each group must be { role, rules }.";
    const { role, rules } = group as Record<string, unknown>;
    if (role !== null && (typeof role !== "string" || roleSlug(role) === "")) return "A group's role must be a name or null.";
    if (!Array.isArray(rules) || !rules.every((r) => typeof r === "string")) return "A group's rules must be a list of text.";
  }
  if (seen !== null && typeof seen !== "string") return "seen must be a blob id or null.";
  if (over !== undefined && over !== true) return "over may only be true.";
  return { groups: groups as RulebookGroup[], seen, ...(over ? { over: true } : {}) };
}

export class Rulebooks {
  private cache = new Map<string, Rulebook>();
  /** Bumped by every Save, so a refresh that read git before it can't put the old rulebook back. */
  private generation = new Map<string, number>();
  private refreshing = new Map<string, Promise<void>>();
  private lastError = new Map<string, string>();
  private saving = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private deps: RulebooksDeps) {}

  private log(message: string) {
    (this.deps.log ?? console.error)(message);
  }

  /**
   * The project's rulebook as last read, for turn starts and message builders: null for an unknown project, before its
   * first read, and when its repo has no rulebook.
   */
  get(projectId: string): Rulebook | null {
    const rulebook = this.cache.get(projectId);
    return rulebook && (rulebook.blob !== null || rulebook.groups.length > 0) ? rulebook : null;
  }

  /** `GET /api/projects/:id/rulebook`: read again, then the rulebook, an empty one when there's no file. */
  async read(projectId: string): Promise<Rulebook> {
    if (!this.deps.db.getProject(projectId)) throw new HttpError(404, "No such project.");
    await this.refresh(projectId);
    return this.cache.get(projectId) ?? emptyRulebook();
  }

  /**
   * Read the project's rulebook from its base as last fetched (never fetching): the file and its last change only when
   * its blob differs from the one held. A new blob sends `rulebook.updated`. A git error keeps the last value and logs.
   * Concurrent calls for one project share one read.
   */
  refresh(projectId: string): Promise<void> {
    const running = this.refreshing.get(projectId);
    if (running) return running;
    const read = this.readFromGit(projectId).finally(() => this.refreshing.delete(projectId));
    this.refreshing.set(projectId, read);
    return read;
  }

  private async readFromGit(projectId: string): Promise<void> {
    const project = this.deps.db.getProject(projectId);
    if (!project) return;
    const generation = this.generation.get(projectId) ?? 0;
    const { git } = this.deps;
    try {
      const ref = await git.knownBase(project.path);
      const blob = await git.blobAt(project.path, ref, RULEBOOK_PATH);
      const held = this.cache.get(projectId);
      if (held && held.blob === blob) {
        this.lastError.delete(projectId);
        return;
      }
      const parsed = blob ? parseRulebook(await git.readBlob(project.path, blob)) : { groups: [], unread: 0 };
      const changed = await git.lastChange(project.path, ref, RULEBOOK_PATH);
      // A Save that finished meanwhile holds the newer rulebook; a removed project holds none.
      if ((this.generation.get(projectId) ?? 0) !== generation || !this.deps.db.getProject(projectId)) return;
      this.lastError.delete(projectId);
      this.cache.set(projectId, { path: RULEBOOK_PATH, blob, ...parsed, changed });
      if ((held?.blob ?? null) !== blob) this.deps.hub.emit({ type: "rulebook.updated", projectId });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Logged once per error, not every minute.
      if (this.lastError.get(projectId) !== message) this.log(`Couldn't read the rulebook of ${project.name}: ${message}`);
      this.lastError.set(projectId, message);
    }
  }

  async refreshAll(): Promise<void> {
    await Promise.all(this.deps.db.listProjects().map((project) => this.refresh(project.id)));
  }

  /** Every project read again once a minute, on a timer that doesn't keep the process alive. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.refreshAll(), this.deps.refreshMs ?? 60_000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The project was removed. */
  forget(projectId: string): void {
    this.cache.delete(projectId);
    this.lastError.delete(projectId);
    this.generation.set(projectId, (this.generation.get(projectId) ?? 0) + 1);
  }

  /**
   * Save: one commit on the base that changes only the rulebook, pushed to origin, or moved onto local main without a
   * remote; then your checkout's main follows when that's safe. One Save per project at a time; it doesn't take Ship's
   * landing lock, since a non-forced push, or `update-ref` with the old value, refuses a main that moved.
   */
  async save(projectId: string, input: unknown): Promise<RulebookSaveResult> {
    const project = this.deps.db.getProject(projectId);
    if (!project) throw new HttpError(404, "No such project.");
    const body = readBody(input);
    if (typeof body === "string") throw new HttpError(400, body);
    if (this.saving.has(projectId)) throw new HttpError(409, SAVE_RUNNING);
    this.saving.add(projectId);
    try {
      return await this.saveIn(projectId, project.path, body);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(409, error instanceof Error ? error.message : String(error));
    } finally {
      this.saving.delete(projectId);
    }
  }

  private async saveIn(projectId: string, root: string, body: RulebookSaveBody): Promise<RulebookSaveResult> {
    const { git } = this.deps;
    const origin = await git.hasOrigin(root);
    if (!origin && (await git.mainCheckout(root))?.dirty) throw new HttpError(409, DIRTY_NO_REMOTE);
    const content = writeRulebook(body.groups, this.deps.roleOrder());
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const base = await git.mainBase(root);
      if (origin && base.fetchFailed) {
        throw new HttpError(409, `Couldn't fetch origin: ${base.fetchFailed}`);
      }
      const blob = await git.blobAt(root, base.ref, RULEBOOK_PATH);
      if (blob !== body.seen && !body.over) {
        const change = await git.lastChange(root, base.ref, RULEBOOK_PATH);
        return { kind: "moved", commit: change?.commit ?? null, at: change?.at ?? null };
      }
      const before = blob ? parseRulebook(await git.readBlob(root, blob)).groups : [];
      const names = changedGroupNames(before, body.groups);
      const message = [
        "Update the hive rulebook",
        "",
        names.length ? `Changed on the hive's Projects page: ${names.join(", ")}.` : "Rewritten on the hive's Projects page.",
      ].join("\n");
      const made = await git.commitFileOnBase(root, base.ref, RULEBOOK_PATH, content, message);
      if (made.kind === "same") {
        await this.refresh(projectId);
        return { kind: "same", rulebook: this.cache.get(projectId) ?? emptyRulebook() };
      }
      let checkout: string;
      if (origin) {
        const push = await git.pushMain(root, made.commit);
        if (push.kind === "moved") continue;
        if (push.kind === "failed") throw new HttpError(409, push.reason);
        // A local main ahead of origin isn't refused: Save's commit is built on origin/main, so nothing local is
        // pushed with it, and your main is left as it is, with the reason.
        checkout = (await git.moveLocalMain(root, made.commit)).replace("the landed one", "the saved one");
      } else {
        if ((await git.refCommit(root, "refs/heads/main")) !== made.base) continue;
        const moved = await git.moveLocalMain(root, made.commit);
        if (moved !== "updated") throw new HttpError(409, `Main wasn't moved: ${moved}`);
        checkout = "updated";
      }
      const rulebook: Rulebook = {
        path: RULEBOOK_PATH,
        blob: made.blob,
        groups: content ? parseRulebook(content).groups : [],
        unread: 0,
        changed: { commit: made.commit, at: new Date().toISOString() },
      };
      this.generation.set(projectId, (this.generation.get(projectId) ?? 0) + 1);
      this.cache.set(projectId, rulebook);
      this.deps.hub.emit({ type: "rulebook.updated", projectId });
      return { kind: "saved", commit: made.commit, pushed: origin, checkout, rulebook };
    }
    throw new HttpError(409, `Main kept moving: the ${origin ? "push" : "move"} was refused ${ATTEMPTS} times`);
  }
}
