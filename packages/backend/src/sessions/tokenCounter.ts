// What a turn used, counted from the SDK's own message stream
// (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, Counting a turn). Every assistant message, the
// session's and each subagent's, carries its API response's `usage` and `model`; `parent_tool_use_id` says whose it is.
// Claude Code can send one message per content block of a single response, so a response is counted once, by
// `message.id`, at the largest figures seen for it. Those messages carry the figures from the response's start, with
// next to no output: the final ones come with its `message_delta` stream event (`includePartialMessages`), which the
// counter reads too. Measured live on a spec review, the assistant messages alone gave 43 of 6,135 output tokens; with
// `message_delta`, every figure matched the result's `modelUsage`.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ModelTokens, TokenCounts, TokensSubagent } from "@hive/shared";
import type { TurnUsage } from "./types";

/** The tools whose calls start a subagent named by their `description` and `subagent_type`. */
const AGENT_TOOLS = new Set(["Agent", "Task"]);

/** The model Claude Code puts on a message it wrote itself, such as "No response requested.": no API call, no tokens. */
const SYNTHETIC = "<synthetic>";

interface Response {
  /** The tool call that started the subagent; null for the session's own. */
  owner: string | null;
  model: string;
  counts: TokenCounts;
}

interface Call {
  name: string;
  input: Record<string, unknown>;
}

/** The usage fields of an API response, as the SDK passes them on. */
interface Usage {
  input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null;
}

const n = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function countsOf(usage: Usage): TokenCounts {
  return {
    input: n(usage.input_tokens),
    cacheWrite: n(usage.cache_creation_input_tokens),
    cacheWrite1h: n(usage.cache_creation?.ephemeral_1h_input_tokens),
    cacheRead: n(usage.cache_read_input_tokens),
    output: n(usage.output_tokens),
  };
}

function maxCounts(a: TokenCounts, b: TokenCounts): TokenCounts {
  return {
    input: Math.max(a.input, b.input),
    cacheWrite: Math.max(a.cacheWrite, b.cacheWrite),
    cacheWrite1h: Math.max(a.cacheWrite1h, b.cacheWrite1h),
    cacheRead: Math.max(a.cacheRead, b.cacheRead),
    output: Math.max(a.output, b.output),
  };
}

function addTo(models: ModelTokens, model: string, c: TokenCounts): void {
  const before = models[model];
  models[model] = before
    ? {
        input: before.input + c.input,
        cacheWrite: before.cacheWrite + c.cacheWrite,
        cacheWrite1h: before.cacheWrite1h + c.cacheWrite1h,
        cacheRead: before.cacheRead + c.cacheRead,
        output: before.output + c.output,
      }
    : { ...c };
}

/** Fed every SDK message of one turn, the way `ChecklistReader` is; `usage()` adds the responses up by owner and model. */
export class TokenCounter {
  private responses = new Map<string, Response>(); // message.id → the response's largest figures
  private calls = new Map<string, Call>(); // tool_use id → the call, for a subagent's label
  private seen = new Map<string, number>(); // tool_use id or owner → when it was first seen, for the subagents' order
  private streaming = new Map<string, { id: string; model: string }>(); // owner ("" for the session) → the response it streams

  message(m: SDKMessage): void {
    if (m.type === "stream_event") return this.streamEvent(m);
    if (m.type !== "assistant") return;
    const message = m.message as { id?: string; model?: string; usage?: Usage | null; content?: unknown };
    const owner = m.parent_tool_use_id ?? null;
    if (owner !== null) this.see(owner);
    if (Array.isArray(message.content)) {
      for (const block of message.content as { type?: string; id?: string; name?: string; input?: unknown }[]) {
        if (block?.type !== "tool_use" || typeof block.id !== "string" || this.calls.has(block.id)) continue;
        const input = block.input && typeof block.input === "object" ? (block.input as Record<string, unknown>) : {};
        this.calls.set(block.id, { name: String(block.name ?? ""), input });
        this.see(block.id);
      }
    }
    this.record(message.id ?? m.uuid, owner, message.model, message.usage);
  }

  /** A response's `message_start` names it; its `message_delta` carries its final, cumulative figures. */
  private streamEvent(m: Extract<SDKMessage, { type: "stream_event" }>): void {
    const owner = m.parent_tool_use_id ?? null;
    const e = m.event as { type: string; message?: { id?: string; model?: string; usage?: Usage | null }; usage?: Usage | null };
    if (e.type === "message_start" && e.message?.id && e.message.model) {
      this.streaming.set(owner ?? "", { id: e.message.id, model: e.message.model });
      this.record(e.message.id, owner, e.message.model, e.message.usage);
    } else if (e.type === "message_delta") {
      const response = this.streaming.get(owner ?? "");
      if (response) this.record(response.id, owner, response.model, e.usage);
    }
  }

  /** One sighting of a response's figures: the largest of each is kept. */
  private record(key: string, owner: string | null, model: string | undefined, usage: Usage | null | undefined): void {
    if (!usage || !model || model === SYNTHETIC) return;
    const counts = countsOf(usage);
    const before = this.responses.get(key);
    this.responses.set(key, before ? { ...before, counts: maxCounts(before.counts, counts) } : { owner, model, counts });
  }

  usage(): TurnUsage {
    const own: ModelTokens = {};
    const byOwner = new Map<string, ModelTokens>();
    for (const r of this.responses.values()) {
      if (r.owner === null) {
        addTo(own, r.model, r.counts);
      } else {
        const models = byOwner.get(r.owner) ?? {};
        addTo(models, r.model, r.counts);
        byOwner.set(r.owner, models);
      }
    }
    const subagents: TokensSubagent[] = [...byOwner.entries()]
      .sort(([a], [b]) => (this.seen.get(a) ?? 0) - (this.seen.get(b) ?? 0))
      .map(([id, models]) => ({ id, ...this.label(id), models }));
    return { own, subagents };
  }

  private see(id: string): void {
    if (!this.seen.has(id)) this.seen.set(id, this.seen.size);
  }

  /** An Agent or Task call's description and type; another tool's name; "Subagent" when the call never arrived. */
  private label(id: string): { label: string; type: string | null } {
    const call = this.calls.get(id);
    if (!call) return { label: "Subagent", type: null };
    if (AGENT_TOOLS.has(call.name)) {
      return { label: text(call.input.description) ?? "Subagent", type: text(call.input.subagent_type) };
    }
    return { label: call.name || "Subagent", type: null };
  }
}
