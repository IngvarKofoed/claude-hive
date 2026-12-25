// What a hands-off turn's background work is doing, read from the SDK's task messages
// (docs/specs/2026-12-25-hands-off-turns-wait-for-their-backgroun.md, What the runner tracks). Pure: every method takes
// `now`, and the runner owns the timers.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** A live background task, as `background_tasks_changed` lists it. */
export interface LiveTask {
  type: string;
  description: string;
  since: number;
}

/** The tail of a subagent's transcript: when it last changed and its last entries, oldest first. Null when not found. */
export interface TranscriptTail {
  mtimeMs: number;
  entries: unknown[];
}

export type ReadTail = (taskId: string) => TranscriptTail | null;

export type SilentWhy = "interrupted" | "silent for 10 min" | "ended with no notification";

export interface SilentStop {
  taskId: string;
  description: string;
  at: number;
  why: SilentWhy;
  /** Whether it's still in the live set, so the runner stops it. */
  live: boolean;
}

export const SILENT_AFTER_MS = 10 * 60_000;
export const LEFT_GRACE_MS = 60_000;

interface TaskListEntry {
  task_id: string;
  task_type: string;
  description: string;
  ambient?: boolean;
}

export class BackgroundWork {
  readonly live = new Map<string, LiveTask>();
  private readonly named = new Map<string, string>();
  private readonly types = new Map<string, string>();
  private readonly reported = new Set<string>();
  private readonly left = new Map<string, number>();
  private readonly told = new Set<string>();
  /** When the wait last had news; null while nothing is live. */
  lastNewsAt: number | null = null;

  /** A `background_tasks_changed` payload: it replaces the live set whole, leaving out ambient tasks. */
  levelChanged(tasks: readonly TaskListEntry[], now: number): void {
    const next = new Map<string, LiveTask>();
    for (const t of tasks) {
      if (t.ambient) continue;
      next.set(t.task_id, { type: t.task_type, description: t.description, since: this.live.get(t.task_id)?.since ?? now });
      this.types.set(t.task_id, t.task_type);
      if (!this.named.has(t.task_id)) this.named.set(t.task_id, t.description);
      this.left.delete(t.task_id);
    }
    for (const id of this.live.keys()) {
      if (!next.has(id) && !this.reported.has(id)) this.left.set(id, now);
    }
    this.live.clear();
    for (const [id, task] of next) this.live.set(id, task);
    if (this.live.size === 0) this.lastNewsAt = null;
    else if (this.lastNewsAt === null) this.lastNewsAt = now;
  }

  /** A `task_started`: only its words are kept, for the notices. */
  started(m: { task_id: string; description?: string; task_type?: string }): void {
    if (m.description) this.named.set(m.task_id, m.description);
    if (m.task_type) this.types.set(m.task_id, m.task_type);
  }

  /** A `task_notification`: the task reported its end, which is news. */
  notified(m: { task_id: string }, now: number): void {
    this.reported.add(m.task_id);
    this.left.delete(m.task_id);
    this.news(now);
  }

  /** A turn of the session's own started: news. */
  ownTurn(now: number): void {
    this.news(now);
  }

  private news(now: number): void {
    if (this.live.size > 0 || this.lastNewsAt !== null) this.lastNewsAt = now;
  }

  get busy(): boolean {
    return this.live.size > 0;
  }

  /** "Waiting for 2 background tasks · 12 min", counted from when the oldest live task joined. */
  waitingLine(now: number): string {
    const n = this.live.size;
    const oldest = Math.min(...[...this.live.values()].map((t) => t.since));
    const minutes = Math.max(0, Math.floor((now - oldest) / 60_000));
    return `Waiting for ${n} background task${n === 1 ? "" : "s"} · ${minutes} min`;
  }

  /** Whether the live work has gone `capMs` with no news. */
  capReached(now: number, capMs: number): boolean {
    return this.live.size > 0 && this.lastNewsAt !== null && now - this.lastNewsAt >= capMs;
  }

  /** The live tasks' descriptions, for the cap's notice. */
  descriptions(): string[] {
    return [...this.live.entries()].map(([id, t]) => this.named.get(id) ?? t.description);
  }

  /**
   * The tasks that stopped without reporting, each once: one that left the live set and still has no notification a
   * full minute later, and a live subagent whose transcript ends interrupted or hasn't changed for 10 minutes with no
   * tool call open. A transcript that can't be found is never judged.
   */
  silentStops(now: number, readTail: ReadTail): SilentStop[] {
    const found: SilentStop[] = [];
    const tell = (taskId: string, why: SilentWhy, live: boolean) => {
      this.told.add(taskId);
      found.push({ taskId, description: this.named.get(taskId) ?? taskId, at: now, why, live });
    };
    for (const [id, leftAt] of [...this.left]) {
      if (this.reported.has(id) || this.told.has(id)) {
        this.left.delete(id);
        continue;
      }
      if (now - leftAt < LEFT_GRACE_MS) continue;
      this.left.delete(id);
      tell(id, "ended with no notification", false);
    }
    for (const [id, task] of this.live) {
      if (task.type !== "local_agent" || this.reported.has(id) || this.told.has(id)) continue;
      const tail = readTail(id);
      if (!tail || tail.entries.length === 0) continue;
      if (endsInterrupted(tail.entries)) tell(id, "interrupted", true);
      else if (now - tail.mtimeMs >= SILENT_AFTER_MS && !hasOpenToolCall(tail.entries)) tell(id, "silent for 10 min", true);
    }
    return found;
  }
}

type Entry = { type?: string; message?: { role?: string; content?: unknown } };

const blocksOf = (e: Entry): Array<{ type?: string; text?: string; id?: string; tool_use_id?: string }> => {
  const content = e.message?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? content : [];
};

/** The transcript's last message is a user line that starts "[Request interrupted". */
function endsInterrupted(entries: unknown[]): boolean {
  const last = [...entries].reverse().find((e) => (e as Entry).type === "user" || (e as Entry).type === "assistant") as Entry | undefined;
  if (!last || last.type !== "user") return false;
  return blocksOf(last).some((b) => b.type === "text" && (b.text ?? "").trimStart().startsWith("[Request interrupted"));
}

/** The last assistant entry has a tool call with no result after it. */
function hasOpenToolCall(entries: unknown[]): boolean {
  const all = entries as Entry[];
  const lastAssistant = all.map((e) => e.type).lastIndexOf("assistant");
  if (lastAssistant < 0) return false;
  const calls = blocksOf(all[lastAssistant]!).flatMap((b) => (b.type === "tool_use" && b.id ? [b.id] : []));
  if (calls.length === 0) return false;
  const answered = new Set(
    all.slice(lastAssistant + 1).flatMap((e) => blocksOf(e).flatMap((b) => (b.type === "tool_result" && b.tool_use_id ? [b.tool_use_id] : []))),
  );
  return calls.some((id) => !answered.has(id));
}

/** Claude Code's projects folder. */
function projectsDir(): string {
  return join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
}

/**
 * Where Claude Code keeps a session's subagent transcript: `<projects>/<cwd, each non-alphanumeric as ->/<session>/
 * subagents/agent-<task_id>.jsonl`, checked against a real background Agent call. A long cwd is named otherwise, so a
 * miss looks for the session's folder under every project.
 */
export function subagentTranscriptPath(cwd: string, sessionId: string, taskId: string): string | null {
  const file = join(sessionId, "subagents", `agent-${taskId}.jsonl`);
  const direct = join(projectsDir(), cwd.replace(/[^a-zA-Z0-9]/g, "-"), file);
  if (existsSync(direct)) return direct;
  try {
    for (const dir of readdirSync(projectsDir())) {
      const path = join(projectsDir(), dir, file);
      if (existsSync(path)) return path;
    }
  } catch {
    // no projects folder
  }
  return null;
}

const TAIL_BYTES = 64 * 1024;

/** The default tail reader: the file's change time and its last whole lines, parsed; null when it isn't there. */
export function transcriptTailReader(cwd: string, sessionId: string): ReadTail {
  return (taskId) => {
    const path = subagentTranscriptPath(cwd, sessionId, taskId);
    if (!path) return null;
    try {
      const stat = statSync(path);
      const text = readFileSync(path, "utf8");
      const tail = text.length > TAIL_BYTES ? text.slice(text.length - TAIL_BYTES) : text;
      const lines = tail.split("\n").slice(text.length > TAIL_BYTES ? 1 : 0);
      const entries = lines.flatMap((line) => {
        if (!line.trim()) return [];
        try {
          return [JSON.parse(line) as unknown];
        } catch {
          return [];
        }
      });
      return { mtimeMs: stat.mtimeMs, entries };
    } catch {
      return null;
    }
  };
}
