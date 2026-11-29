// The token count, fed scripted SDK messages the way the checklist reader is
// (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md, Counting a turn).
import { describe, expect, it } from "vitest";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { TokenCounter } from "./tokenCounter";

interface UsageIn {
  input?: number;
  write?: number;
  write1h?: number;
  read?: number;
  output?: number;
}

const usage1 = (u: UsageIn) => ({
  input_tokens: u.input ?? 0,
  cache_creation_input_tokens: u.write ?? 0,
  cache_read_input_tokens: u.read ?? 0,
  output_tokens: u.output ?? 0,
  cache_creation: { ephemeral_1h_input_tokens: u.write1h ?? 0, ephemeral_5m_input_tokens: (u.write ?? 0) - (u.write1h ?? 0) },
});

/** One assistant message: a content block of response `id`, with its usage as Claude Code sends it. */
const assistant = (
  id: string,
  model: string,
  u: UsageIn | null,
  { parent = null, content = [{ type: "text", text: "…" }] }: { parent?: string | null; content?: unknown[] } = {},
) =>
  ({
    type: "assistant",
    parent_tool_use_id: parent,
    uuid: `u-${id}-${Math.random()}`,
    session_id: "s",
    message: { id, model, role: "assistant", content, usage: u ? usage1(u) : undefined },
  }) as unknown as SDKMessage;

const call = (id: string, name: string, input: Record<string, unknown>) => ({ type: "tool_use", id, name, input });

const counts = (input: number, cacheWrite: number, cacheRead: number, output: number, cacheWrite1h = 0) => ({
  input,
  cacheWrite,
  cacheWrite1h,
  cacheRead,
  output,
});

function count(...messages: SDKMessage[]) {
  const counter = new TokenCounter();
  for (const m of messages) counter.message(m);
  return counter.usage();
}

describe("TokenCounter", () => {
  it("counts several messages of one response once, at the largest value of each field", () => {
    const usage = count(
      assistant("msg_1", "claude-opus-5-5", { input: 10, write: 500, read: 2000, output: 1 }),
      assistant("msg_1", "claude-opus-5-5", { input: 10, write: 500, read: 2000, output: 42 }),
      assistant("msg_1", "claude-opus-5-5", { input: 10, write: 400, read: 2000, output: 7 }),
      assistant("msg_2", "claude-opus-5-5", { input: 3, write: 0, read: 2500, output: 9 }),
    );
    expect(usage).toEqual({ own: { "claude-opus-5-5": counts(13, 500, 4500, 51) }, subagents: [] });
  });

  it("takes a response's final figures from its message_delta stream event", () => {
    const event = (event: unknown, parent: string | null = null) =>
      ({ type: "stream_event", parent_tool_use_id: parent, uuid: "e", session_id: "s", event }) as unknown as SDKMessage;
    const usage = count(
      event({ type: "message_start", message: { id: "msg_1", model: "claude-fable-5-2", usage: usage1({ input: 12, write: 900, read: 3000, output: 1 }) } }),
      event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "…" } }),
      // Claude Code's assistant message for the block, with the start's figures.
      assistant("msg_1", "claude-fable-5-2", { input: 12, write: 900, read: 3000, output: 1 }),
      event({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 12, cache_creation_input_tokens: 900, cache_read_input_tokens: 3000, output_tokens: 6135 } }),
      event({ type: "message_stop" }),
      // A subagent's stream is kept apart from the session's.
      event({ type: "message_start", message: { id: "sub_1", model: "claude-haiku-5-5", usage: usage1({ input: 5, output: 1 }) } }, "t1"),
      event({ type: "message_delta", usage: { input_tokens: 5, output_tokens: 77 } }, "t1"),
    );
    expect(usage.own).toEqual({ "claude-fable-5-2": counts(12, 900, 3000, 6135) });
    expect(usage.subagents).toEqual([{ id: "t1", label: "Subagent", type: null, models: { "claude-haiku-5-5": counts(5, 0, 0, 77) } }]);
  });

  it("splits the session's own responses from each subagent's, keyed on parent_tool_use_id", () => {
    const usage = count(
      assistant("m1", "claude-opus-5-5", { input: 5, output: 10 }, { content: [call("t1", "Agent", { description: "Chunk 2", subagent_type: "general-purpose", prompt: "…" })] }),
      assistant("s1", "claude-sonnet-5-5", { input: 100, read: 1000, output: 20 }, { parent: "t1" }),
      assistant("s2", "claude-sonnet-5-5", { input: 1, read: 1100, output: 2 }, { parent: "t1" }),
      assistant("m2", "claude-opus-5-5", { input: 1, output: 1 }),
    );
    expect(usage.own).toEqual({ "claude-opus-5-5": counts(6, 0, 0, 11) });
    expect(usage.subagents).toEqual([
      { id: "t1", label: "Chunk 2", type: "general-purpose", models: { "claude-sonnet-5-5": counts(101, 0, 2100, 22) } },
    ]);
  });

  it("labels Agent and Task calls' subagents from their description and subagent_type, in call order", () => {
    const usage = count(
      assistant("m1", "claude-opus-5-5", { input: 1 }, {
        content: [
          call("a", "Agent", { description: "Look at the settings screen", subagent_type: "Explore" }),
          call("b", "Task", { description: "Write the migration", subagent_type: "general-purpose" }),
        ],
      }),
      // The second call's subagent answers first: the rows still follow the calls.
      assistant("sb", "claude-sonnet-5-5", { input: 2 }, { parent: "b" }),
      assistant("sa", "claude-haiku-5-5", { input: 3 }, { parent: "a" }),
    );
    expect(usage.subagents.map(({ id, label, type }) => ({ id, label, type }))).toEqual([
      { id: "a", label: "Look at the settings screen", type: "Explore" },
      { id: "b", label: "Write the migration", type: "general-purpose" },
    ]);
    expect(usage.subagents[0]!.models).toEqual({ "claude-haiku-5-5": counts(3, 0, 0, 0) });
  });

  it("gives a nested subagent its own row", () => {
    const usage = count(
      assistant("m1", "claude-opus-5-5", { input: 1 }, { content: [call("outer", "Agent", { description: "Outer", subagent_type: "general-purpose" })] }),
      assistant("o1", "claude-sonnet-5-5", { input: 10 }, { parent: "outer", content: [call("inner", "Agent", { description: "Inner", subagent_type: "Explore" })] }),
      assistant("i1", "claude-haiku-5-5", { input: 100 }, { parent: "inner" }),
      assistant("o2", "claude-sonnet-5-5", { input: 20 }, { parent: "outer" }),
    );
    expect(usage.own).toEqual({ "claude-opus-5-5": counts(1, 0, 0, 0) });
    expect(usage.subagents).toEqual([
      { id: "outer", label: "Outer", type: "general-purpose", models: { "claude-sonnet-5-5": counts(30, 0, 0, 0) } },
      { id: "inner", label: "Inner", type: "Explore", models: { "claude-haiku-5-5": counts(100, 0, 0, 0) } },
    ]);
  });

  it("names a subagent another tool started after that tool, and one whose call never arrived 'Subagent'", () => {
    const usage = count(
      assistant("m1", "claude-opus-5-5", { input: 1 }, { content: [call("sk", "Skill", { skill: "review" })] }),
      assistant("k1", "claude-sonnet-5-5", { input: 7 }, { parent: "sk" }),
      assistant("x1", "claude-sonnet-5-5", { input: 8 }, { parent: "lost" }),
    );
    expect(usage.subagents.map(({ id, label, type }) => ({ id, label, type }))).toEqual([
      { id: "sk", label: "Skill", type: null },
      { id: "lost", label: "Subagent", type: null },
    ]);
  });

  it("keeps 1-hour cache writes inside cache write, and apart", () => {
    const usage = count(
      assistant("m1", "claude-opus-5-5", { input: 1, write: 3000, write1h: 1000, read: 10, output: 5 }),
      assistant("m2", "claude-opus-5-5", { input: 1, write: 200, write1h: 200, read: 10, output: 5 }),
    );
    expect(usage.own["claude-opus-5-5"]).toEqual(counts(2, 3200, 20, 10, 1200));
  });

  it("skips <synthetic> messages and messages with no usage", () => {
    const usage = count(
      assistant("syn", "<synthetic>", { input: 0, output: 0 }),
      assistant("none", "claude-opus-5-5", null),
      assistant("m1", "claude-opus-5-5", { input: 4, output: 2 }),
    );
    expect(usage).toEqual({ own: { "claude-opus-5-5": counts(4, 0, 0, 2) }, subagents: [] });
  });

  it("ignores every message that isn't an assistant message", () => {
    const counter = new TokenCounter();
    counter.message({ type: "user", parent_tool_use_id: null, message: { role: "user", content: "hi" } } as unknown as SDKMessage);
    counter.message({ type: "result", subtype: "success", usage: { input_tokens: 99 } } as unknown as SDKMessage);
    expect(counter.usage()).toEqual({ own: {}, subagents: [] });
  });
});
