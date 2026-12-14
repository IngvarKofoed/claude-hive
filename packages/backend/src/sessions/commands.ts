// A folder's slash commands, read from Claude Code without a turn (docs/specs/2026-12-14-commands-in-all-chats.md, The
// list read). `initializationResult().commands` is the list Claude Code would offer in that folder; no model is called.
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { SlashCommand } from "@anthropic-ai/claude-agent-sdk";
import { hiddenCommand, type ClaudeCommand } from "@hive/shared";
import { InputQueue, SETTING_SOURCES } from "./sdkRunner";

export interface CommandLists {
  list(dir: string): Promise<ClaudeCommand[]>;
}

export const COMMANDS_MAX_AGE_MS = 60_000;
export const COMMANDS_TIMEOUT_MS = 15_000;

/**
 * Claude Code's rows as the page lists them: no `__` name, none that `HIDDEN_COMMANDS` names (by name or alias), one row
 * for a shared name (the builtin, which is the one `/name` runs), and the SDK's order otherwise.
 */
export function toClaudeCommands(raw: SlashCommand[]): ClaudeCommand[] {
  const rows = raw.filter(
    (c) => !c.name.startsWith("__") && !hiddenCommand(c.name) && !(c.aliases ?? []).some((a) => hiddenCommand(a)),
  );
  const out: ClaudeCommand[] = [];
  const at = new Map<string, number>();
  for (const c of rows) {
    const row: ClaudeCommand = {
      name: c.name, description: c.description, argumentHint: c.argumentHint,
      aliases: c.aliases ?? [], builtin: c.builtin === true,
    };
    const seen = at.get(c.name);
    if (seen === undefined) {
      at.set(c.name, out.length);
      out.push(row);
    } else if (row.builtin && !out[seen]!.builtin) {
      out[seen] = row;
    }
  }
  return out;
}

/** The default reader: a one-off query that is never sent a message, ended once Claude Code has said its commands. */
async function readFromClaudeCode(dir: string, signal: AbortSignal): Promise<SlashCommand[]> {
  const input = new InputQueue();
  const abortController = new AbortController();
  const abort = () => abortController.abort();
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  const q = query({
    prompt: input,
    options: {
      cwd: dir,
      settingSources: [...SETTING_SOURCES],
      persistSession: false,
      strictMcpConfig: true,
      tools: [],
      settings: { disableAllHooks: true },
      abortController,
    },
  });
  try {
    // Aborting rejects the pending initialization request, so a timeout ends the wait here too.
    return (await q.initializationResult()).commands;
  } finally {
    input.end();
    signal.removeEventListener("abort", abort);
    try {
      q.close();
    } catch {
      // already closed
    }
  }
}

interface Entry {
  list: ClaudeCommand[];
  readAt: number;
}

export interface SdkCommandListsOptions {
  read?: (dir: string, signal: AbortSignal) => Promise<SlashCommand[]>;
  now?: () => number;
  maxAgeMs?: number;
  timeoutMs?: number;
}

export class SdkCommandLists implements CommandLists {
  private readonly entries = new Map<string, Entry>();
  private readonly reading = new Map<string, Promise<Entry>>();
  private readonly reader: (dir: string, signal: AbortSignal) => Promise<SlashCommand[]>;
  private readonly now: () => number;
  private readonly maxAgeMs: number;
  private readonly timeoutMs: number;

  constructor(options: SdkCommandListsOptions = {}) {
    this.reader = options.read ?? readFromClaudeCode;
    this.now = options.now ?? Date.now;
    this.maxAgeMs = options.maxAgeMs ?? COMMANDS_MAX_AGE_MS;
    this.timeoutMs = options.timeoutMs ?? COMMANDS_TIMEOUT_MS;
  }

  async list(dir: string): Promise<ClaudeCommand[]> {
    const kept = this.entries.get(dir);
    if (kept) {
      if (this.now() - kept.readAt > this.maxAgeMs) void this.read(dir);
      return kept.list;
    }
    return (await this.read(dir)).list;
  }

  /** One read per folder at a time, shared by every request meanwhile. */
  private read(dir: string): Promise<Entry> {
    const running = this.reading.get(dir);
    if (running) return running;
    const p = this.readOnce(dir).finally(() => this.reading.delete(dir));
    this.reading.set(dir, p);
    return p;
  }

  private async readOnce(dir: string): Promise<Entry> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    // A reader that ignores the abort still ends the wait at the deadline.
    const deadline = new Promise<never>((_, reject) =>
      controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true }));
    deadline.catch(() => {});
    try {
      const raw = await Promise.race([this.reader(dir, controller.signal), deadline]);
      const entry = { list: toClaudeCommands(raw), readAt: this.now() };
      this.entries.set(dir, entry);
      return entry;
    } catch {
      // A failure answers what was kept, else []. It isn't kept as fresh: the next request reads again, or, with an
      // older list kept, the list keeps its age and the next request starts another read.
      return this.entries.get(dir) ?? { list: [], readAt: 0 };
    } finally {
      clearTimeout(timer);
    }
  }
}
